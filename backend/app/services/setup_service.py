"""First-run system check and one-click installation of what can be installed without root.

Only a fixed whitelist of install recipes exists (no user input reaches the commands). Things that need
administrator rights (system packages) are shown as exact commands for the user's package manager instead.
"""
from __future__ import annotations

import os
import sys
from pathlib import Path
from typing import Any

from ..core.config import data_dir
from ..discovery.environment_detection import (find_terminal, python_candidates, run_quiet, version_tuple, which)
from .errors import Conflict, NotFound, ServiceError
from .execution_service import CommandSpec, OperationRequest, get_execution_service

PM_COMMANDS = {
    "apt": {"git": "sudo apt install -y git", "node": "sudo snap install node --classic --channel=22", "redis": "sudo apt install -y redis-server",
            "mariadb": "sudo apt install -y mariadb-server && sudo systemctl enable --now mariadb", "python": "sudo apt install -y python3 python3-venv python3-pip",
            "build": "sudo apt install -y build-essential python3-dev pkg-config libmariadb-dev libffi-dev libssl-dev"},
    "dnf": {"git": "sudo dnf install -y git", "node": "sudo dnf install -y nodejs npm", "redis": "sudo dnf install -y redis && sudo systemctl enable --now redis",
            "mariadb": "sudo dnf install -y mariadb-server && sudo systemctl enable --now mariadb", "python": "sudo dnf install -y python3 python3-pip"},
    "pacman": {"git": "sudo pacman -S --needed git", "node": "sudo pacman -S --needed nodejs npm", "redis": "sudo pacman -S --needed redis && sudo systemctl enable --now redis",
               "mariadb": "sudo pacman -S --needed mariadb && sudo mariadb-install-db --user=mysql --basedir=/usr --datadir=/var/lib/mysql && sudo systemctl enable --now mariadb", "python": "sudo pacman -S --needed python python-pip"},
    "zypper": {"git": "sudo zypper install -y git", "node": "sudo zypper install -y nodejs npm", "redis": "sudo zypper install -y redis",
               "mariadb": "sudo zypper install -y mariadb && sudo systemctl enable --now mariadb", "python": "sudo zypper install -y python3 python3-pip"},
    "brew": {"git": "brew install git", "node": "brew install node", "redis": "brew install redis && brew services start redis",
             "mariadb": "brew install mariadb && brew services start mariadb", "python": "brew install python"},
    "winget": {"git": "winget install Git.Git", "node": "winget install OpenJS.NodeJS.LTS", "redis": "Use WSL: sudo apt install -y redis-server",
               "mariadb": "winget install MariaDB.Server", "python": "winget install Python.Python.3.12"},
}


def package_manager() -> str | None:
    if sys.platform == "win32":
        return "winget"
    for pm in ("apt", "dnf", "pacman", "zypper", "brew"):
        if which({"apt": "apt-get"}.get(pm, pm)):
            return pm
    return None


PM_COMMANDS["dnf"]["build"] = "sudo dnf install -y gcc gcc-c++ make python3-devel pkgconf-pkg-config mariadb-connector-c-devel libffi-devel openssl-devel"
PM_COMMANDS["pacman"]["build"] = "sudo pacman -S --needed base-devel pkgconf mariadb-libs libffi openssl"
PM_COMMANDS["zypper"]["build"] = "sudo zypper install -y gcc gcc-c++ make python3-devel pkg-config libmariadb-devel libffi-devel libopenssl-devel"
PM_COMMANDS["brew"]["build"] = "brew install pkg-config mariadb-connector-c openssl"
PM_COMMANDS["winget"]["build"] = "Use WSL: sudo apt install -y build-essential python3-dev pkg-config libmariadb-dev"

# After installing MariaDB on Ubuntu/Debian the root account uses socket auth; Frappe needs a root password + utf8mb4.
MARIADB_SETUP_APT = [
    "sudo tee /etc/mysql/mariadb.conf.d/99-frappe.cnf >/dev/null <<'EOF'\n[mysqld]\ncharacter-set-client-handshake = FALSE\ncharacter-set-server = utf8mb4\ncollation-server = utf8mb4_unicode_ci\n\n[mysql]\ndefault-character-set = utf8mb4\nEOF",
    "sudo systemctl restart mariadb",
    "sudo mariadb -e \"ALTER USER 'root'@'localhost' IDENTIFIED BY 'CHOOSE_A_PASSWORD'; FLUSH PRIVILEGES;\"",
]


def _manual(pm: str | None, key: str, fallback: str) -> dict[str, Any]:
    cmd = PM_COMMANDS.get(pm or "", {}).get(key)
    return {"kind": "manual", "commands": [cmd] if cmd else [], "note": None if cmd else fallback}


def _ver(path: str | None, args: list[str]) -> str | None:
    if not path:
        return None
    code, out, err = run_quiet([path, *args], timeout=8)
    t = (out or err).splitlines()
    return t[0] if code == 0 and t else None


def _tools_dir() -> Path:
    return data_dir() / "tools"


def _port_open(port: int) -> bool:
    import socket
    try:
        with socket.create_connection(("127.0.0.1", port), timeout=0.4):
            return True
    except OSError:
        return False


def _mariadb_fix(pm: str | None) -> dict[str, Any]:
    fix = _manual(pm, "mariadb", "Install MariaDB 10.6+.")
    if pm == "apt":
        fix["commands"] += MARIADB_SETUP_APT
        fix["note"] = "Run these in order. Replace CHOOSE_A_PASSWORD with a password you will remember — the app asks for it when creating sites."
    return fix


def check() -> dict[str, Any]:
    pm = package_manager()
    items: list[dict[str, Any]] = []

    def add(id_: str, label: str, level: str, detail: str, required: bool, fix: dict[str, Any] | None = None, version: str | None = None):
        items.append({"id": id_, "label": label, "status": level, "required": required, "detail": detail, "version": version, "fix": fix})

    if sys.platform == "win32":
        add("platform", "Native Windows", "error", "Frappe Bench does not run natively on Windows. Install WSL and run Bench Control Center's benches there.", True)

    g = which("git")
    add("git", "Git", "ok" if g else "missing", g or "Needed to download apps and inspect repositories.", True,
        None if g else _manual(pm, "git", "Install Git from https://git-scm.com/downloads"), _ver(g, ["--version"]))

    pys = python_candidates()
    best = max((version_tuple(p["version"]) for p in pys), default=())
    has314 = best >= (3, 14)
    uv = which("uv")
    py_fix = {"kind": "auto", "label": "Install Python 3.14 (via uv, no admin rights)", "commands": ["uv python install 3.14"]}
    add("python", "Python 3.14 (Frappe v16)", "ok" if has314 else "warning" if pys else "missing",
        (f"{best[0]}.{best[1]} found; Frappe v16 needs 3.14" if pys and not has314 else "Python interpreters: " + ", ".join(p["version"] for p in pys)) if pys else "No Python found.",
        False, None if has314 else (py_fix if (pys or uv) else _manual(pm, "python", "Install Python 3.")), None)

    pipx = which("pipx")
    b = which("bench")
    can_auto = bool(pipx or which("python3") or which("python"))
    add("bench", "Bench CLI (frappe-bench)", "ok" if b else "missing", b or "The tool that creates and manages Frappe benches.", True,
        None if b else ({"kind": "auto", "label": "Install frappe-bench", "commands": ["pipx install frappe-bench" if pipx else "python3 -m venv … && pip install frappe-bench"]} if can_auto
                        else _manual(pm, "python", "Install Python first.")), _ver(b, ["--version"]))

    n = which("node")
    nv = _ver(n, ["--version"])
    node_ok = bool(n) and version_tuple(nv) >= (18,)
    add("node", "Node.js (18+)", "ok" if node_ok else "warning" if n else "missing", (n or "Needed to build Frappe's assets.") + ("" if node_ok or not n else " — version too old"), True,
        None if node_ok else _manual(pm, "node", "Install Node.js 18+ from https://nodejs.org"), nv)

    y = which("yarn")
    npm = which("npm")
    add("yarn", "Yarn", "ok" if y else "missing", y or "Needed to install Frappe's JavaScript dependencies.", True,
        None if y else ({"kind": "auto", "label": "Install Yarn", "commands": ["npm install -g yarn --prefix ~/.local"]} if npm else _manual(pm, "node", "Install Node.js first, then `npm i -g yarn`.")), _ver(y, ["--version"]))

    mdb = which("mariadb") or which("mysql") or which("mariadbd")
    up = _port_open(3306) or any(Path(p).exists() for p in ("/var/run/mysqld/mysqld.sock", "/run/mysqld/mysqld.sock", "/tmp/mysql.sock"))
    add("mariadb", "MariaDB server", "ok" if (mdb and up) else "warning" if mdb else "missing",
        "Running" if up else ("Installed but not running — start it (e.g. `sudo systemctl start mariadb`)." if mdb else "Needed for MariaDB sites (SQLite/PostgreSQL sites don't need it)."),
        False, None if (mdb and up) else _mariadb_fix(pm), _ver(mdb, ["--version"]))

    r = which("redis-server")
    add("redis", "Redis", "ok" if r else "missing", r or "Needed by bench start, migrate and cache operations.", False,
        None if r else _manual(pm, "redis", "Install Redis."), _ver(r, ["--version"]))

    gcc, pkgc = which("gcc") or which("cc"), which("pkg-config") or which("pkgconf")
    hdr = any(Path(p).exists() for p in ("/usr/include/mariadb/mysql.h", "/usr/include/mysql/mysql.h", "/opt/homebrew/include/mariadb/mysql.h"))
    build_ok = bool(gcc and pkgc and hdr)
    miss = [n for n, ok in (("C compiler", gcc), ("pkg-config", pkgc), ("MariaDB client headers", hdr)) if not ok]
    add("build", "Build tools (to create new benches)", "ok" if build_ok else "warning",
        "Compiler, pkg-config and MariaDB headers found." if build_ok else "Missing: " + ", ".join(miss) + ". Only needed when creating a new bench.",
        False, None if build_ok else _manual(pm, "build", "Install a C compiler, pkg-config and the MariaDB client development headers."))

    ready = all(i["status"] == "ok" for i in items if i["required"])
    return {"items": items, "ready": ready, "package_manager": pm, "home": str(Path.home()), "os": sys.platform,
            "terminal_available": find_terminal() is not None}


# ------------------------------------------------------------ installers
def _bin_dir() -> Path:
    return Path.home() / ".local" / "bin"


def _venv_tool_steps(pkg: str, binary: str) -> list[CommandSpec]:
    py = which("python3") or which("python")
    if not py:
        raise ServiceError("Python 3 was not found. Install it first (see the Python row).")
    t = _tools_dir()
    home = Path.home()
    return [
        CommandSpec(argv=[py, "-m", "venv", str(t)], cwd=home, label="Create a private tools environment"),
        CommandSpec(argv=[str(t / "bin" / "python"), "-m", "pip", "install", "--upgrade", "pip", pkg], cwd=home, label=f"Install {pkg}", deferred_cwd=True),
        CommandSpec(argv=["ln", "-sf", str(t / "bin" / binary), str(_bin_dir() / binary)], cwd=home, label=f"Link {binary} into ~/.local/bin", deferred_cwd=True),
    ]


def recipe(item_id: str) -> list[CommandSpec]:
    home = Path.home()
    if sys.platform == "win32":
        raise ServiceError("Automatic installation is only available on Linux and macOS.")
    if item_id == "bench":
        pipx = which("pipx")
        if pipx:
            return [CommandSpec(argv=[pipx, "install", "frappe-bench"], cwd=home, label="pipx install frappe-bench")]
        return _venv_tool_steps("frappe-bench", "bench")
    if item_id == "yarn":
        npm = which("npm")
        if not npm:
            raise ServiceError("npm was not found; install Node.js first.")
        return [CommandSpec(argv=[npm, "install", "-g", "yarn", "--prefix", str(home / ".local")], cwd=home, label="npm install -g yarn")]
    if item_id == "python":
        uv = which("uv")
        steps: list[CommandSpec] = []
        if not uv:
            steps += _venv_tool_steps("uv", "uv")
            uv = str(_tools_dir() / "bin" / "uv")
        steps.append(CommandSpec(argv=[uv, "python", "install", "3.14"], cwd=home, label="uv python install 3.14", deferred_cwd=bool(steps)))
        return steps
    raise NotFound(f"'{item_id}' cannot be installed automatically; use the commands shown for it.")


async def install(item_id: str):
    cur = {i["id"]: i for i in check()["items"]}
    if item_id in cur and cur[item_id]["status"] == "ok":
        raise Conflict(f"{cur[item_id]['label']} is already installed.")
    steps = recipe(item_id)
    _bin_dir().mkdir(parents=True, exist_ok=True)
    req = OperationRequest(type="setup_install", title=f"Install {cur.get(item_id, {}).get('label', item_id)}", steps=steps, lock_key="setup")
    return await get_execution_service().submit(req)


def open_terminal() -> str:
    from .bench_service import open_terminal as ot
    return ot(Path.home())
