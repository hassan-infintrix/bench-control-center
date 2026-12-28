"""Detect and inspect Frappe benches from filesystem markers (+ optional CLI verification)."""
from __future__ import annotations

import os
import re
import shutil
import sys
from pathlib import Path
from typing import Any

from .app_discovery import discover_apps
from .environment_detection import run_quiet, version_tuple, which
from .git_info import git_available, inspect_repo
from .site_discovery import discover_sites, read_json

_FRAPPE_VERSION_RE = re.compile(r"""^__version__\s*=\s*['"]([^'"]+)['"]""", re.M)
SKIP_DIRS = {"node_modules", ".git", "env", ".venv", "venv", "__pycache__", "archived", "sites", "apps", "logs", "config"}
SUPPORTED_MAJOR = 16


def is_bench(path: Path) -> tuple[bool, list[str]]:
    """Structural check. A name containing 'bench' means nothing."""
    missing = []
    if not (path / "apps" / "frappe" / "frappe" / "__init__.py").is_file():
        missing.append("apps/frappe/frappe/__init__.py")
    if not (path / "sites").is_dir():
        missing.append("sites/")
    if not ((path / "sites" / "apps.txt").is_file() or (path / "sites" / "common_site_config.json").is_file()):
        missing.append("sites/apps.txt or sites/common_site_config.json")
    return (not missing, missing)


def env_python(root: Path) -> Path | None:
    cand = root / "env" / ("Scripts/python.exe" if sys.platform == "win32" else "bin/python")
    return cand if cand.exists() else None


def bench_executable(root: Path) -> Path | None:
    local = root / "env" / ("Scripts/bench.exe" if sys.platform == "win32" else "bin/bench")
    if local.exists() and os.access(local, os.X_OK):
        return local
    g = which("bench")
    return Path(g) if g else None


def read_frappe_version(root: Path) -> str | None:
    try:
        text = (root / "apps" / "frappe" / "frappe" / "__init__.py").read_text(encoding="utf-8", errors="replace")
    except OSError:
        return None
    m = _FRAPPE_VERSION_RE.search(text)
    return m.group(1) if m else None


def env_python_version(root: Path) -> str | None:
    cfg = root / "env" / "pyvenv.cfg"
    try:
        for line in cfg.read_text(encoding="utf-8").splitlines():
            k, _, v = line.partition("=")
            if k.strip() in ("version", "version_info"):
                return v.strip()
    except OSError:
        pass
    return None


def apps_txt(root: Path) -> list[str]:
    try:
        return [l.strip() for l in (root / "sites" / "apps.txt").read_text().splitlines() if l.strip()]
    except OSError:
        return []


def support_level(frappe_version: str | None) -> dict[str, str]:
    major = version_tuple(frappe_version)[:1]
    if not major:
        return {"level": "warning", "message": "Frappe version could not be determined."}
    if major[0] == SUPPORTED_MAJOR:
        return {"level": "ok", "message": f"Frappe v{SUPPORTED_MAJOR} is fully targeted."}
    if major[0] > SUPPORTED_MAJOR:
        return {"level": "warning", "message": f"Frappe v{major[0]} is newer than the targeted v{SUPPORTED_MAJOR}; some operations may differ."}
    return {"level": "warning", "message": f"Frappe v{major[0]} is older than the targeted v{SUPPORTED_MAJOR}. Read-only features work; mutating operations are untested on this version."}


def health_checks(root: Path, deep: bool = False) -> list[dict[str, str]]:
    checks: list[dict[str, str]] = []

    def add(id_: str, label: str, level: str, detail: str):
        checks.append({"id": id_, "label": label, "level": level, "detail": detail})

    valid, missing = is_bench(root)
    add("bench", "Bench detected", "ok" if valid else "error",
        str(root) if valid else "Missing: " + ", ".join(missing))
    py = env_python(root)
    if py:
        add("python", "Python environment available", "ok", f"{py} (Python {env_python_version(root) or '?'})")
    else:
        add("python", "Python environment available", "error", "env/bin/python not found. Recreate with `bench setup env`.")
    exe = bench_executable(root)
    if exe:
        add("cli", "Bench CLI available", "ok", str(exe))
    else:
        add("cli", "Bench CLI available", "error", "`bench` executable not found in PATH or bench env.")
    fv = read_frappe_version(root)
    if fv:
        sl = support_level(fv)
        add("frappe", "Frappe app available", "ok" if sl["level"] == "ok" else "warning", f"frappe {fv} — {sl['message']}")
    else:
        add("frappe", "Frappe app available", "error", "Could not read frappe version from apps/frappe.")
    sites = root / "sites"
    if sites.is_dir() and os.access(sites, os.R_OK | os.X_OK):
        add("sites", "Sites directory accessible", "ok" if os.access(sites, os.W_OK) else "warning",
            str(sites) + ("" if os.access(sites, os.W_OK) else " (read-only)"))
    else:
        add("sites", "Sites directory accessible", "error", f"Cannot read {sites}")
    cfg = root / "sites" / "common_site_config.json"
    if not cfg.exists():
        add("config", "Configuration readable", "warning", "sites/common_site_config.json not found.")
    elif read_json(cfg) is None:
        add("config", "Configuration readable", "error", "sites/common_site_config.json is not valid JSON.")
    else:
        add("config", "Configuration readable", "ok", "sites/common_site_config.json")
    if not git_available():
        add("git", "Git status", "warning", "git is not installed; repository features are unavailable.")
    else:
        g = inspect_repo(root / "apps" / "frappe")
        if not g["is_git_repo"]:
            add("git", "Git status", "warning", "apps/frappe is not a Git repository.")
        elif g["error"]:
            add("git", "Git status", "warning", g["error"])
        else:
            add("git", "Git status", "ok", f"frappe on {g['branch'] or 'detached HEAD'} @ {g['commit_short']}" + (" (uncommitted changes)" if g["dirty"] else ""))
    listed = set(apps_txt(root))
    present = {d.name for d in (root / "apps").iterdir() if d.is_dir() and (d / d.name / "hooks.py").exists()} if (root / "apps").is_dir() else set()
    if listed and (listed - present):
        add("apps_txt", "apps.txt consistent", "warning", "Listed in apps.txt but missing in apps/: " + ", ".join(sorted(listed - present)))
    if deep:
        if exe:
            code, out, err = run_quiet([str(exe), "--version"], timeout=15, cwd=root)
            add("cli_verify", "Bench CLI responds", "ok" if code == 0 else "error", out or err)
        if py:
            code, out, err = run_quiet([str(py), "-c", "import frappe;print(frappe.__version__)"], timeout=60, cwd=root / "sites")
            add("frappe_import", "Frappe importable in bench env", "ok" if code == 0 else "error",
                f"frappe {out}" if code == 0 else (err.splitlines()[-1] if err else "import failed"))
    return checks


def overall_health(checks: list[dict[str, str]]) -> str:
    levels = {c["level"] for c in checks}
    return "error" if "error" in levels else "warning" if "warning" in levels else "ok"


def inspect_bench(root: Path, deep: bool = False, with_git: bool = True) -> dict[str, Any]:
    root = root.resolve()
    exists = root.is_dir()
    valid, missing = is_bench(root) if exists else (False, ["directory does not exist"])
    info: dict[str, Any] = {"path": str(root), "name": root.name, "exists": exists, "valid": valid, "missing": missing}
    if not valid:
        info["health"] = "error"
        info["checks"] = [{"id": "bench", "label": "Bench detected", "level": "error",
                           "detail": "Directory does not exist" if not exists else "Missing: " + ", ".join(missing)}]
        return info
    fv = read_frappe_version(root)
    apps = discover_apps(root, fv, with_git=with_git)
    sites = discover_sites(root, with_db_probe=False)
    checks = health_checks(root, deep=deep)
    common = read_json(root / "sites" / "common_site_config.json") or {}
    py = env_python(root)
    exe = bench_executable(root)
    info.update({
        "directories": {k: str(root / k) for k in ("apps", "sites", "config", "logs", "env") if (root / k).exists()},
        "bench_executable": str(exe) if exe else None,
        "python_executable": str(py) if py else None,
        "python_version": env_python_version(root),
        "frappe_version": fv,
        "support": support_level(fv),
        "apps": apps,
        "app_count": len(apps),
        "sites": [{"name": s["name"]} for s in sites],
        "site_count": len(sites),
        "webserver_port": common.get("webserver_port", 8000),
        "default_site": common.get("default_site"),
        "checks": checks,
        "health": overall_health(checks),
    })
    frappe_app = next((a for a in apps if a["name"] == "frappe"), None)
    info["frappe_branch"] = frappe_app["git"].get("branch") if frappe_app else None
    return info


def scan_directory(base: Path, max_depth: int = 2) -> list[Path]:
    """Look for benches under `base` (a directory the user chose), bounded depth, no deep crawling."""
    found: list[Path] = []
    base = base.resolve()
    if not base.is_dir():
        return found

    def walk(d: Path, depth: int):
        if is_bench(d)[0]:
            found.append(d)
            return
        if depth >= max_depth:
            return
        try:
            children = sorted(c for c in d.iterdir() if c.is_dir() and not c.is_symlink())
        except OSError:
            return
        for c in children:
            if c.name.startswith(".") or c.name in SKIP_DIRS:
                continue
            walk(c, depth + 1)

    walk(base, 0)
    return found
