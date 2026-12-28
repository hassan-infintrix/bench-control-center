"""Discover Frappe apps downloaded into a bench (`apps/` directory)."""
from __future__ import annotations

import re
import tomllib
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any

from packaging.specifiers import InvalidSpecifier, SpecifierSet
from packaging.version import InvalidVersion, Version

from .git_info import inspect_repo

_VERSION_RE = re.compile(r"""^__version__\s*=\s*['"]([^'"]+)['"]""", re.M)
_HOOK_VERSION_RE = re.compile(r"""^app_version\s*=\s*['"]([^'"]+)['"]""", re.M)
_REQUIRED_APPS_RE = re.compile(r"required_apps\s*=\s*\[([^\]]*)\]", re.S)


def read_app_version(app_dir: Path, name: str) -> str | None:
    for candidate, rx in (
        (app_dir / name / "__init__.py", _VERSION_RE),
        (app_dir / name / "hooks.py", _HOOK_VERSION_RE),
    ):
        try:
            m = rx.search(candidate.read_text(encoding="utf-8", errors="replace"))
            if m:
                return m.group(1)
        except OSError:
            continue
    return None


def read_required_apps(app_dir: Path, name: str) -> list[str]:
    try:
        text = (app_dir / name / "hooks.py").read_text(encoding="utf-8", errors="replace")
    except OSError:
        return []
    m = _REQUIRED_APPS_RE.search(text)
    if not m:
        return []
    return re.findall(r"""['"]([^'"]+)['"]""", m.group(1))


def read_pyproject(app_dir: Path) -> dict[str, Any]:
    p = app_dir / "pyproject.toml"
    if not p.is_file():
        return {}
    try:
        return tomllib.loads(p.read_text(encoding="utf-8"))
    except (OSError, tomllib.TOMLDecodeError):
        return {}


def frappe_dependency_spec(app_dir: Path) -> str | None:
    data = read_pyproject(app_dir)
    return (
        data.get("tool", {}).get("bench", {}).get("frappe-dependencies", {}).get("frappe")
    )


def check_compatibility(app_name: str, app_dir: Path, frappe_version: str | None, bench_apps: set[str]) -> list[dict[str, str]]:
    """Real checks only: declared frappe range and required_apps presence."""
    issues: list[dict[str, str]] = []
    spec = frappe_dependency_spec(app_dir)
    if spec and frappe_version and app_name != "frappe":
        try:
            ok = SpecifierSet(spec).contains(Version(frappe_version), prereleases=True)
            if not ok:
                issues.append({
                    "level": "error",
                    "message": f"{app_name} declares frappe {spec} but this bench has frappe {frappe_version}.",
                })
        except (InvalidSpecifier, InvalidVersion):
            issues.append({"level": "warning", "message": f"Could not parse declared frappe dependency '{spec}'."})
    for req in read_required_apps(app_dir, app_name):
        if req not in bench_apps:
            issues.append({"level": "error", "message": f"Required app '{req}' is not downloaded in this bench."})
    return issues


def is_frappe_app(app_dir: Path) -> bool:
    n = app_dir.name
    return app_dir.is_dir() and (app_dir / n / "hooks.py").is_file()


def discover_apps(bench_root: Path, frappe_version: str | None = None, with_git: bool = True) -> list[dict[str, Any]]:
    apps_dir = bench_root / "apps"
    if not apps_dir.is_dir():
        return []
    dirs = sorted(d for d in apps_dir.iterdir() if not d.name.startswith(".") and is_frappe_app(d))
    names = {d.name for d in dirs}

    def build(d: Path) -> dict[str, Any]:
        git = inspect_repo(d) if with_git else {"is_git_repo": (d / ".git").exists()}
        version = read_app_version(d, d.name)
        fv = version if d.name == "frappe" else frappe_version
        return {
            "name": d.name,
            "path": str(d),
            "version": version,
            "git": git,
            "frappe_dependency": frappe_dependency_spec(d),
            "required_apps": read_required_apps(d, d.name),
            "compatibility": check_compatibility(d.name, d, fv, names),
        }

    with ThreadPoolExecutor(max_workers=6) as ex:
        return list(ex.map(build, dirs))
