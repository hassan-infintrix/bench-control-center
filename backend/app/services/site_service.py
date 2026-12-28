from __future__ import annotations

import asyncio
import time
from pathlib import Path
from typing import Any

from ..core.security import (validate_app_name, validate_db_host, validate_db_identifier, validate_db_user,
                             validate_site_name, ValidationFailure)
from ..discovery.app_discovery import discover_apps
from ..discovery.bench_discovery import read_frappe_version
from ..discovery.environment_detection import run_quiet
from ..discovery.site_discovery import discover_sites, mask_config, read_json, site_dirs
from . import credentials
from .bench_service import bench_cli, invalidate, require_valid_bench
from .capabilities import command_capabilities, require_flags
from .errors import Conflict, NotFound, ServiceError, UnsupportedOperation
from .execution_service import CommandSpec, OperationRequest, get_execution_service

_apps_cache: dict[tuple[str, str], tuple[float, dict[str, Any]]] = {}
_APPS_TTL = 120.0


def _site_or_404(root: Path, site: str) -> Path:
    site = validate_site_name(site)
    for d in site_dirs(root):
        if d.name == site:
            return d
    raise NotFound(f"Site '{site}' does not exist in this bench.")


def list_sites(bench_id: int) -> list[dict[str, Any]]:
    _, root = require_valid_bench(bench_id)
    out = discover_sites(root, with_db_probe=True)
    now = time.time()
    for s in out:
        c = _apps_cache.get((str(root), s["name"]))
        if c and now - c[0] < _APPS_TTL and c[1].get("apps"):
            s["installed_apps"] = [a["name"] for a in c[1]["apps"]]
            s["installed_apps_detail"] = c[1]["apps"]
            s["installed_apps_source"] = "bench list-apps"
    return out


def site_detail(bench_id: int, site: str) -> dict[str, Any]:
    _, root = require_valid_bench(bench_id)
    d = _site_or_404(root, site)
    s = next(x for x in list_sites(bench_id) if x["name"] == site)
    cfg = read_json(d / "site_config.json") or {}
    s["config"] = mask_config(cfg)
    return s


async def verify_installed_apps(bench_id: int, site: str, force: bool = False) -> dict[str, Any]:
    """Ask Frappe itself (`bench --site X list-apps -f json`) which apps are installed on the site."""
    _, root = require_valid_bench(bench_id)
    _site_or_404(root, site)
    key = (str(root), site)
    c = _apps_cache.get(key)
    if c and not force and time.time() - c[0] < _APPS_TTL:
        return c[1]
    exe = bench_cli(root)
    loop = asyncio.get_running_loop()
    code, out, err = await loop.run_in_executor(
        None, lambda: run_quiet([exe, "--site", site, "list-apps"], timeout=90, cwd=root))
    if code != 0:
        res = {"ok": False, "apps": [], "error": (err or out or f"exit code {code}")[-600:]}
    else:
        apps = []
        for line in out.splitlines():
            parts = line.split()
            if parts and not line.startswith(("WARN", "INFO")):
                apps.append({"name": parts[0], "version": parts[1] if len(parts) > 1 else None,
                             "branch": parts[2] if len(parts) > 2 else None})
        res = {"ok": True, "apps": apps, "error": None}
    if res["ok"]:
        _apps_cache[key] = (time.time(), res)
    return res


def site_capabilities(bench_id: int) -> dict[str, Any]:
    _, root = require_valid_bench(bench_id)
    exe = bench_cli(root)
    caps = command_capabilities(exe, root, "new-site")
    return {"ok": caps["ok"], "error": caps.get("error"), "flags": caps["flags"], "db_types": caps["db_types"],
            "keyring_available": credentials.available(),
            "stored_db_root_password": credentials.load(credentials.db_root_key(str(root))) is not None}


# ----------------------------------------------------------------- create
async def create_site(bench_id: int, p: dict[str, Any]):
    row, root = require_valid_bench(bench_id)
    name = validate_site_name(p["site_name"])
    if (root / "sites" / name).exists():
        raise Conflict(f"A site named '{name}' already exists in this bench.")
    exe = bench_cli(root)
    caps = command_capabilities(exe, root, "new-site")
    db_type = p.get("db_type") or "mariadb"
    if caps["db_types"] and db_type not in caps["db_types"]:
        raise UnsupportedOperation(f"Database type '{db_type}' is not supported by this Bench CLI (supported: {', '.join(caps['db_types'])}).")
    admin_pw = p.get("admin_password") or ""
    if len(admin_pw) < 1:
        raise ValidationFailure("Administrator password is required.")
    argv = [exe, "new-site", name]
    secrets = [admin_pw]
    if caps["db_types"]:
        argv += ["--db-type", db_type]
    elif db_type != "mariadb":
        raise UnsupportedOperation("Cannot select a database type: this Bench CLI has no --db-type option.")
    for field, flag, validator in (("db_name", "--db-name", lambda v: validate_db_identifier(v)),
                                   ("db_host", "--db-host", validate_db_host),
                                   ("db_root_username", "--db-root-username", validate_db_user)):
        val = (p.get(field) or "").strip()
        if val:
            require_flags(caps, "new-site", [flag])
            argv += [flag, validator(val)]
    if p.get("db_port"):
        require_flags(caps, "new-site", ["--db-port"])
        argv += ["--db-port", str(int(p["db_port"]))]
    root_pw = p.get("db_root_password") or ""
    if not root_pw and db_type != "sqlite":
        root_pw = credentials.load(credentials.db_root_key(str(root))) or ""
    if root_pw and db_type != "sqlite":
        argv += ["--db-root-password", root_pw]
        secrets.append(root_pw)
        if p.get("remember_db_root_password") and p.get("db_root_password"):
            if not credentials.store(credentials.db_root_key(str(root)), root_pw):
                pass  # reported below via response flag
    argv += ["--admin-password", admin_pw]
    apps = [validate_app_name(a) for a in p.get("install_apps") or []]
    present = {a["name"] for a in discover_apps(root, read_frappe_version(root), with_git=False)}
    for a in apps:
        if a not in present:
            raise ValidationFailure(f"App '{a}' is not downloaded in this bench.")
        if a == "frappe":
            continue
        require_flags(caps, "new-site", ["--install-app"])
        argv += ["--install-app", a]
    if p.get("set_default"):
        require_flags(caps, "new-site", ["--set-default"])
        argv.append("--set-default")
    req = OperationRequest(type="site_create", title=f"Create site {name}", site=name,
                           steps=[CommandSpec(argv=argv, cwd=root, secrets=secrets)], lock_key=str(root),
                           bench_id=bench_id, bench_path=row.path, bench_name=row.name,
                           on_success=lambda: invalidate(row.path))
    return await get_execution_service().submit(req)


# ----------------------------------------------------------- simple actions
def _site_op(bench_id: int, site: str, type_: str, title: str, args: list[str], secrets: list[str] | None = None,
             extra_steps: list[CommandSpec] | None = None) -> OperationRequest:
    row, root = require_valid_bench(bench_id)
    _site_or_404(root, site)
    exe = bench_cli(root)
    steps = [CommandSpec(argv=[exe, "--site", site, *args], cwd=root, secrets=secrets or [])]
    if extra_steps:
        steps = extra_steps + steps
    return OperationRequest(type=type_, title=f"{title} · {site}", site=site, steps=steps, lock_key=str(root),
                            bench_id=bench_id, bench_path=row.path, bench_name=row.name)


async def migrate(bench_id: int, site: str, skip_failing: bool = False):
    args = ["migrate"] + (["--skip-failing"] if skip_failing else [])
    return await get_execution_service().submit(_site_op(bench_id, site, "site_migrate", "Migrate", args))


async def clear_cache(bench_id: int, site: str):
    return await get_execution_service().submit(_site_op(bench_id, site, "cache_clear", "Clear cache", ["clear-cache"]))


async def backup(bench_id: int, site: str, with_files: bool = False):
    args = ["backup"] + (["--with-files"] if with_files else [])
    return await get_execution_service().submit(_site_op(bench_id, site, "site_backup", "Backup", args))


async def delete_site(bench_id: int, site: str, confirm_site_name: str, db_root_password: str | None,
                      db_root_username: str | None, no_backup: bool = False):
    row, root = require_valid_bench(bench_id)
    d = _site_or_404(root, site)
    if confirm_site_name != site:
        raise ValidationFailure("Type the exact site name to confirm deletion.")
    exe = bench_cli(root)
    caps = command_capabilities(exe, root, "drop-site")
    argv = [exe, "drop-site", site]
    secrets: list[str] = []
    cfg = read_json(d / "site_config.json") or {}
    pw = db_root_password or credentials.load(credentials.db_root_key(str(root))) or ""
    if cfg.get("db_type", "mariadb") != "sqlite":
        if not pw:
            raise ValidationFailure("The database root password is required to drop the site's database.")
        flag = "--db-root-password" if "--db-root-password" in caps["flags"] else "--root-password"
        argv += [flag, pw]
        secrets.append(pw)
        if db_root_username:
            argv += ["--db-root-username" if "--db-root-username" in caps["flags"] else "--root-login", validate_db_user(db_root_username)]
    if no_backup:
        require_flags(caps, "drop-site", ["--no-backup"])
        argv.append("--no-backup")
    req = OperationRequest(type="site_delete", title=f"Delete site {site}", site=site,
                           steps=[CommandSpec(argv=argv, cwd=root, secrets=secrets)], lock_key=str(root),
                           bench_id=bench_id, bench_path=row.path, bench_name=row.name)
    return await get_execution_service().submit(req)


def show_config(bench_id: int, site: str) -> dict[str, Any]:
    _, root = require_valid_bench(bench_id)
    d = _site_or_404(root, site)
    cfg = read_json(d / "site_config.json")
    if cfg is None:
        raise ServiceError("site_config.json is unreadable or invalid JSON.")
    return {"site": site, "path": str(d / "site_config.json"), "config": mask_config(cfg)}
