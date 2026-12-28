from __future__ import annotations

import asyncio
from pathlib import Path
from typing import Any

from ..core.security import (ValidationFailure, app_name_from_source, validate_app_name, validate_branch,
                             validate_git_source)
from ..discovery.app_discovery import discover_apps
from ..discovery.bench_discovery import read_frappe_version
from ..discovery.environment_detection import run_quiet
from ..discovery.git_info import git_exe
from .bench_service import bench_cli, invalidate, require_valid_bench
from .capabilities import command_capabilities, require_flags
from .errors import Conflict, NotFound, ServiceError
from .execution_service import CommandSpec, OperationRequest, get_execution_service
from .site_service import _site_or_404, site_dirs, verify_installed_apps

FRAPPE_SHORT = "https://github.com/frappe/{}"


def list_bench_apps(bench_id: int) -> list[dict[str, Any]]:
    _, root = require_valid_bench(bench_id)
    return discover_apps(root, read_frappe_version(root))


def list_all_apps() -> list[dict[str, Any]]:
    from .bench_service import list_benches
    out = []
    for b in list_benches():
        if not b.get("valid"):
            continue
        for a in b["apps"]:
            out.append({**a, "bench_id": b["id"], "bench_name": b["name"], "bench_path": b["path"]})
    return out


def _resolve_remote(source: str) -> str:
    return FRAPPE_SHORT.format(source) if "/" not in source and ":" not in source else source


async def verify_source(source: str, branch: str | None) -> dict[str, Any]:
    """`git ls-remote` pre-flight: reachable repo? branch/tag exists? (never prompts for credentials)"""
    source = validate_git_source(source)
    branch = validate_branch(branch) if branch else None
    GIT = git_exe()
    if not GIT:
        raise ServiceError("git is not installed.")
    url = _resolve_remote(source)
    loop = asyncio.get_running_loop()
    code, out, err = await loop.run_in_executor(
        None, lambda: run_quiet([GIT, "ls-remote", "--heads", "--tags", "--", url], timeout=30))
    if code != 0:
        from .hints import hint_for
        return {"ok": False, "url": url, "error": (err or out or "git ls-remote failed").splitlines()[-1],
                "hint": hint_for(err), "branches": [], "tags": [], "branch_exists": None}
    heads, tags = [], []
    for line in out.splitlines():
        _, _, ref = line.partition("\t")
        if ref.startswith("refs/heads/"):
            heads.append(ref[11:])
        elif ref.startswith("refs/tags/") and not ref.endswith("^{}"):
            tags.append(ref[10:])
    exists = None if not branch else (branch in heads or branch in tags)
    return {"ok": True, "url": url, "branches": sorted(heads), "tags": sorted(tags)[-30:], "branch_exists": exists,
            "error": None if exists in (None, True) else f"'{branch}' is not a branch or tag of this repository.",
            "hint": None}


async def get_app(bench_id: int, source: str, branch: str | None, overwrite: bool = False, skip_assets: bool = False,
                  soft_link: bool = False, resolve_deps: bool = False):
    row, root = require_valid_bench(bench_id)
    source = validate_git_source(source)
    branch = validate_branch(branch) if branch else None
    name = app_name_from_source(source)
    if name and (root / "apps" / name).exists() and not overwrite:
        raise Conflict(f"apps/{name} already exists in this bench. Enable 'overwrite' only if you intend to replace it.")
    check = await verify_source(source, branch)
    if not check["ok"]:
        raise ServiceError(f"Repository check failed: {check['error']}" + (f" — {check['hint']}" if check.get("hint") else ""))
    if check["branch_exists"] is False:
        raise ServiceError(check["error"])
    exe = bench_cli(root)
    caps = command_capabilities(exe, root, "get-app")
    argv = [exe, "get-app"]
    if branch:
        require_flags(caps, "get-app", ["--branch"])
        argv += ["--branch", branch]
    for flag, on in (("--overwrite", overwrite), ("--skip-assets", skip_assets), ("--soft-link", soft_link),
                     ("--resolve-deps", resolve_deps)):
        if on:
            require_flags(caps, "get-app", [flag])
            argv.append(flag)
    argv.append(check["url"] if "/" not in source and ":" not in source else source)
    req = OperationRequest(type="app_get", title=f"Get app {name or source}", steps=[CommandSpec(argv=argv, cwd=root)],
                           lock_key=str(root), bench_id=bench_id, bench_path=row.path, bench_name=row.name,
                           on_success=lambda: invalidate(row.path))
    return await get_execution_service().submit(req)


async def install_app(bench_id: int, site: str, app: str):
    row, root = require_valid_bench(bench_id)
    _site_or_404(root, site)
    app = validate_app_name(app)
    apps = {a["name"]: a for a in discover_apps(root, read_frappe_version(root), with_git=False)}
    if app not in apps:
        raise NotFound(f"App '{app}' is not downloaded in this bench. Use Get App first.")
    errors = [c["message"] for c in apps[app]["compatibility"] if c["level"] == "error"]
    if errors:
        raise ServiceError("Dependency check failed: " + " ".join(errors))
    state = await verify_installed_apps(bench_id, site, force=True)
    if state["ok"] and any(a["name"] == app for a in state["apps"]):
        raise Conflict(f"'{app}' is already installed on {site}.")
    exe = bench_cli(root)
    req = OperationRequest(type="app_install", title=f"Install {app}", site=site,
                           steps=[CommandSpec(argv=[exe, "--site", site, "install-app", app], cwd=root)],
                           lock_key=str(root), bench_id=bench_id, bench_path=row.path, bench_name=row.name,
                           on_success=lambda: _refresh(root, site))
    return await get_execution_service().submit(req)


async def _refresh(root: Path, site: str) -> None:
    from .site_service import _apps_cache
    _apps_cache.pop((str(root), site), None)


async def uninstall_app(bench_id: int, site: str, app: str, confirm_app_name: str, dry_run: bool = False,
                        no_backup: bool = False):
    row, root = require_valid_bench(bench_id)
    _site_or_404(root, site)
    app = validate_app_name(app)
    if app == "frappe":
        raise ValidationFailure("The frappe app cannot be uninstalled from a site.")
    if not dry_run and confirm_app_name != app:
        raise ValidationFailure("Type the exact app name to confirm uninstallation.")
    state = await verify_installed_apps(bench_id, site, force=True)
    if state["ok"] and not any(a["name"] == app for a in state["apps"]):
        raise Conflict(f"'{app}' is not installed on {site}.")
    exe = bench_cli(root)
    caps = command_capabilities(exe, root, "uninstall-app")
    argv = [exe, "--site", site, "uninstall-app", app]
    if dry_run:
        require_flags(caps, "uninstall-app", ["--dry-run"])
        argv.append("--dry-run")
    else:
        require_flags(caps, "uninstall-app", ["--yes"])
        argv.append("--yes")
        if no_backup:
            require_flags(caps, "uninstall-app", ["--no-backup"])
            argv.append("--no-backup")
    req = OperationRequest(type="app_uninstall", title=("Preview uninstall " if dry_run else "Uninstall ") + app, site=site,
                           steps=[CommandSpec(argv=argv, cwd=root)], lock_key=str(root), bench_id=bench_id,
                           bench_path=row.path, bench_name=row.name, on_success=lambda: _refresh(root, site))
    return await get_execution_service().submit(req)
