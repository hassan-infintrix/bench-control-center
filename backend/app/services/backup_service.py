"""Backup listing and safe restore."""
from __future__ import annotations

import gzip
from pathlib import Path
from typing import Any

from ..core.security import ValidationFailure, ensure_within
from ..discovery.site_discovery import list_backups, read_json
from . import credentials
from .bench_service import bench_cli, require_valid_bench
from .capabilities import command_capabilities
from .errors import NotFound, ServiceError
from .execution_service import CommandSpec, OperationRequest, get_execution_service
from .site_service import _site_or_404


def backups_for(bench_id: int, site: str) -> list[dict[str, Any]]:
    _, root = require_valid_bench(bench_id)
    d = _site_or_404(root, site)
    return list_backups(d)


def validate_backup(root: Path, site_dir: Path, backup_id: str) -> dict[str, Any]:
    """Check a backup group belongs to this site and looks like a usable SQL dump."""
    group = next((g for g in list_backups(site_dir) if g["id"] == backup_id), None)
    if not group:
        raise NotFound(f"Backup '{backup_id}' not found for this site.")
    db = ensure_within(site_dir / "private" / "backups", Path(group["database"]))
    problems: list[str] = []
    warnings: list[str] = []
    try:
        opener = gzip.open if db.name.endswith(".gz") else open
        with opener(db, "rt", encoding="utf-8", errors="replace") as f:  # type: ignore[arg-type]
            head = f.read(4096)
        if "CREATE TABLE" not in head and "INSERT INTO" not in head and "-- " not in head and "PostgreSQL" not in head:
            warnings.append("The file header does not look like a SQL dump.")
        dump_type = "postgres" if "PostgreSQL database dump" in head else "mariadb" if ("MariaDB" in head or "MySQL" in head) else "unknown"
    except (OSError, EOFError, gzip.BadGzipFile) as e:
        problems.append(f"Backup database file is unreadable or corrupt: {e}")
        dump_type = "unknown"
    site_cfg = read_json(site_dir / "site_config.json") or {}
    site_type = site_cfg.get("db_type", "mariadb")
    if dump_type not in ("unknown", site_type):
        problems.append(f"Backup was made from a {dump_type} database but the site uses {site_type}.")
    saved_cfg = group.get("config") and read_json(Path(group["config"]))
    if saved_cfg and saved_cfg.get("db_type") and saved_cfg["db_type"] != site_type:
        problems.append(f"Backup site config says db_type={saved_cfg['db_type']}, site uses {site_type}.")
    if saved_cfg and saved_cfg.get("installed_apps") and site_cfg.get("installed_apps"):
        missing = set(saved_cfg["installed_apps"]) - set(site_cfg["installed_apps"])
        if missing:
            warnings.append("Backup contains apps not installed on the site: " + ", ".join(sorted(missing)))
    return {"group": group, "database_file": str(db), "problems": problems, "warnings": warnings, "dump_type": dump_type}


def preview_restore(bench_id: int, site: str, backup_id: str) -> dict[str, Any]:
    _, root = require_valid_bench(bench_id)
    d = _site_or_404(root, site)
    return validate_backup(root, d, backup_id)


async def restore(bench_id: int, site: str, backup_id: str, confirm_site_name: str, confirm_overwrite: bool,
                  backup_first: bool, db_root_password: str | None, db_root_username: str | None = None,
                  with_files: bool = False, force: bool = False):
    row, root = require_valid_bench(bench_id)
    d = _site_or_404(root, site)
    if confirm_site_name != site:
        raise ValidationFailure("Type the exact site name to confirm the restore.")
    if not confirm_overwrite:
        raise ValidationFailure("You must acknowledge that existing site data will be overwritten.")
    check = validate_backup(root, d, backup_id)
    if check["problems"] and not force:
        raise ServiceError("Backup validation failed: " + " ".join(check["problems"]))
    exe = bench_cli(root)
    caps = command_capabilities(exe, root, "restore")
    argv = [exe, "--site", site, "restore", check["database_file"]]
    secrets: list[str] = []
    pw = db_root_password or credentials.load(credentials.db_root_key(str(root))) or ""
    if pw and "--db-root-password" in caps["flags"]:
        argv += ["--db-root-password", pw]
        secrets.append(pw)
        if db_root_username:
            argv += ["--db-root-username", db_root_username]
    if with_files:
        g = check["group"]
        if g.get("public_files"):
            argv += ["--with-public-files", str(ensure_within(d / "private" / "backups", Path(g["public_files"])))]
        if g.get("private_files"):
            argv += ["--with-private-files", str(ensure_within(d / "private" / "backups", Path(g["private_files"])))]
    if force and "--force" in caps["flags"]:
        argv.append("--force")
    steps = []
    if backup_first:
        steps.append(CommandSpec(argv=[exe, "--site", site, "backup"], cwd=root, label="Safety backup of current data"))
    steps.append(CommandSpec(argv=argv, cwd=root, secrets=secrets, label=f"Restore backup {backup_id}"))
    req = OperationRequest(type="site_restore", title=f"Restore {site} from {backup_id}", site=site, steps=steps,
                           lock_key=str(root), bench_id=bench_id, bench_path=row.path, bench_name=row.name)
    return await get_execution_service().submit(req)
