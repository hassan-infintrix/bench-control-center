"""Detect the host platform and the developer tooling available on it."""
from __future__ import annotations

import os
import platform
import re
import shutil
import socket
import subprocess
import sys
from pathlib import Path
from typing import Any

from ..core.config import APP_VERSION


def extra_path_dirs() -> list[str]:
    """Where developer tools usually live but a GUI-launched app's minimal PATH does not include."""
    home = Path.home()
    cands = [home / ".local" / "bin", home / ".cargo" / "bin", home / ".local" / "share" / "pnpm", home / ".yarn" / "bin",
             home / ".config" / "yarn" / "global" / "node_modules" / ".bin", Path("/usr/local/bin"), Path("/opt/homebrew/bin"),
             Path("/usr/local/sbin"), Path("/usr/sbin"), Path("/snap/bin")]
    nvm = home / ".nvm" / "versions" / "node"
    if nvm.is_dir():
        vers = sorted(nvm.iterdir(), key=lambda d: version_tuple(d.name), reverse=True)
        cands += [v / "bin" for v in vers]
    fnm = home / ".local" / "share" / "fnm" / "node-versions"
    if fnm.is_dir():
        cands += [v / "installation" / "bin" for v in sorted(fnm.iterdir(), reverse=True)]
    return [str(c) for c in cands if c.is_dir()]


def full_path() -> str:
    cur = os.environ.get("PATH", "").split(os.pathsep)
    return os.pathsep.join(cur + [d for d in extra_path_dirs() if d not in cur])


def which(name: str) -> str | None:
    """shutil.which over the augmented PATH (evaluated on every call so newly installed tools are seen)."""
    return shutil.which(name, path=full_path())


def sanitized_env(extra: dict[str, str] | None = None) -> dict[str, str]:
    """Environment for child processes.

    A PyInstaller-frozen sidecar rewrites LD_LIBRARY_PATH; restore the original
    so that bench/git/python children don't load bundled libraries.
    """
    env = dict(os.environ)
    for var in ("LD_LIBRARY_PATH", "DYLD_LIBRARY_PATH"):
        orig = env.pop(var + "_ORIG", None)
        if orig is not None:
            env[var] = orig
        elif getattr(sys, "frozen", False):
            env.pop(var, None)
    for var in ("PYTHONHOME", "PYTHONPATH", "VIRTUAL_ENV", "__PYVENV_LAUNCHER__"):
        env.pop(var, None)
    env["PATH"] = full_path()
    env.update({"PYTHONUNBUFFERED": "1", "NO_COLOR": "1", "GIT_TERMINAL_PROMPT": "0", "BENCH_DISABLE_UPDATE_CHECK": "1"})
    if extra:
        env.update(extra)
    return env


def run_quiet(argv: list[str], timeout: float = 10, cwd: str | Path | None = None) -> tuple[int, str, str]:
    """Run a short, fixed read-only command; never raises."""
    try:
        p = subprocess.run(
            argv, capture_output=True, text=True, timeout=timeout, cwd=str(cwd) if cwd else None,
            env=sanitized_env(), stdin=subprocess.DEVNULL,
        )
        return p.returncode, p.stdout.strip(), p.stderr.strip()
    except FileNotFoundError:
        return 127, "", f"{argv[0]}: not found"
    except subprocess.TimeoutExpired:
        return 124, "", f"{argv[0]}: timed out after {timeout}s"
    except OSError as e:
        return 126, "", str(e)


def _tool_version(path: str | None, args: list[str]) -> str | None:
    if not path:
        return None
    code, out, err = run_quiet([path, *args], timeout=8)
    text = out or err
    return text.splitlines()[0] if code == 0 and text else None


def _port_open(host: str, port: int) -> bool:
    try:
        with socket.create_connection((host, port), timeout=0.4):
            return True
    except OSError:
        return False


def python_candidates() -> list[dict[str, str]]:
    seen: dict[str, dict[str, str]] = {}
    names = [f"python3.{m}" for m in range(14, 8, -1)] + ["python3", "python"]
    found = [which(n) for n in names]
    uvpy = Path.home() / ".local" / "share" / "uv" / "python"
    if uvpy.is_dir():  # interpreters installed by `uv python install` (no root needed)
        found += [str(p) for p in sorted(uvpy.glob("cpython-*/bin/python3.*"), reverse=True) if re.fullmatch(r"python3\.\d+", p.name)]
    for p in found:
        if not p:
            continue
        real = str(Path(p).resolve())
        if real in seen:
            continue
        v = _tool_version(p, ["--version"])
        if v:
            seen[real] = {"path": p, "version": v.replace("Python ", "")}
    return list(seen.values())


def detect_environment() -> dict[str, Any]:
    bench = which("bench")
    git = which("git")
    node = which("node")
    yarn = which("yarn")
    mariadb = which("mariadb") or which("mysql")
    psql = which("psql")
    redis = which("redis-server")
    terminal = find_terminal()
    return {
        "app_version": APP_VERSION,
        "os": platform.system(),
        "os_release": platform.release(),
        "arch": platform.machine(),
        "frozen": bool(getattr(sys, "frozen", False)),
        "backend_python": platform.python_version(),
        "pythons": python_candidates(),
        "tools": {
            "bench": {"path": bench, "version": _tool_version(bench, ["--version"]) if bench else None},
            "git": {"path": git, "version": _tool_version(git, ["--version"])},
            "node": {"path": node, "version": _tool_version(node, ["--version"])},
            "yarn": {"path": yarn, "version": _tool_version(yarn, ["--version"])},
            "mariadb": {"path": mariadb, "version": _tool_version(mariadb, ["--version"])},
            "postgres": {"path": psql, "version": _tool_version(psql, ["--version"])},
            "redis": {"path": redis, "version": _tool_version(redis, ["--version"])},
        },
        "database_servers": {
            "mariadb_3306": _port_open("127.0.0.1", 3306),
            "postgres_5432": _port_open("127.0.0.1", 5432),
        },
        "terminal_launcher": terminal[0] if terminal else None,
        "limitations": platform_limitations(),
    }


def platform_limitations() -> list[str]:
    out: list[str] = []
    if sys.platform == "win32":
        out.append(
            "Frappe Bench is not supported natively on Windows. Benches must live inside WSL; "
            "Bench Control Center cannot manage them from a native Windows process."
        )
    return out


def find_terminal() -> tuple[str, list[str]] | None:
    """Return (name, argv-prefix) of a terminal emulator that can open in a cwd."""
    if sys.platform == "darwin":
        return ("Terminal", ["open", "-a", "Terminal"])
    if sys.platform == "win32":
        wt = which("wt")
        if wt:
            return ("Windows Terminal", [wt, "-d"])
        return ("cmd", ["cmd.exe", "/c", "start", "cmd.exe", "/K", "cd", "/d"])
    candidates = [
        ("gnome-terminal", "--working-directory="),
        ("konsole", "--workdir"),
        ("xfce4-terminal", "--working-directory="),
        ("alacritty", "--working-directory"),
        ("kitty", "--directory"),
        ("x-terminal-emulator", None),
        ("xterm", None),
    ]
    for exe, flag in candidates:
        p = which(exe)
        if p:
            return (exe, [p, flag or ""])
    return None


def version_tuple(v: str | None) -> tuple[int, ...]:
    if not v:
        return ()
    return tuple(int(x) for x in re.findall(r"\d+", v)[:3])
