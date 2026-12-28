"""Discover sites inside a bench's `sites/` directory (filesystem-based, read-only)."""
from __future__ import annotations

import json
import socket
from pathlib import Path
from typing import Any

SECRET_KEYS = ("password", "secret", "key", "token", "encryption")


def read_json(path: Path) -> dict[str, Any] | None:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else None
    except (OSError, ValueError):
        return None


def is_secret_key(k: str) -> bool:
    kl = k.lower()
    return any(s in kl for s in SECRET_KEYS)


def mask_config(cfg: dict[str, Any]) -> dict[str, Any]:
    """Return a copy of a config mapping with secret-looking values masked."""
    out: dict[str, Any] = {}
    for k, v in cfg.items():
        if is_secret_key(k) and v not in (None, "", False):
            out[k] = "••••••"
        elif isinstance(v, dict):
            out[k] = mask_config(v)
        else:
            out[k] = v
    return out


def site_dirs(bench_root: Path) -> list[Path]:
    sites = bench_root / "sites"
    if not sites.is_dir():
        return []
    return sorted(
        d for d in sites.iterdir()
        if d.is_dir() and d.name != "assets" and not d.name.startswith(".") and (d / "site_config.json").is_file()
    )


def list_backups(site_dir: Path) -> list[dict[str, Any]]:
    """Group files in private/backups by timestamp prefix."""
    bdir = site_dir / "private" / "backups"
    if not bdir.is_dir():
        return []
    groups: dict[str, dict[str, Any]] = {}
    for f in bdir.iterdir():
        if not f.is_file():
            continue
        name = f.name
        prefix = name[:15]  # YYYYMMDD_HHMMSS
        if len(prefix) < 15 or prefix[8] != "_" or not prefix.replace("_", "").isdigit():
            continue
        g = groups.setdefault(prefix, {"id": prefix, "database": None, "config": None, "public_files": None,
                                       "private_files": None, "size": 0, "modified": 0.0})
        st = f.stat()
        g["size"] += st.st_size
        g["modified"] = max(g["modified"], st.st_mtime)
        rel = str(f)
        if name.endswith(("-database.sql.gz", "-database.sql")):
            g["database"] = rel
        elif name.endswith("site_config_backup.json"):
            g["config"] = rel
        elif name.endswith("-private-files.tar") or name.endswith("-private-files.tar.gz"):
            g["private_files"] = rel
        elif name.endswith("-files.tar") or name.endswith("-files.tar.gz"):
            g["public_files"] = rel
    out = [g for g in groups.values() if g["database"]]
    out.sort(key=lambda g: g["id"], reverse=True)
    return out


def db_reachability(cfg: dict[str, Any], common: dict[str, Any]) -> dict[str, Any]:
    """Cheap, credential-free check: is the DB *server* accepting connections?

    This does not log in, so it cannot say whether the site's own database/user exists.
    """
    db_type = cfg.get("db_type") or common.get("db_type") or "mariadb"
    if db_type == "sqlite":
        return {"type": "sqlite", "state": "unknown", "detail": "SQLite file database; no server to probe."}
    host = cfg.get("db_host") or common.get("db_host") or "127.0.0.1"
    port = int(cfg.get("db_port") or common.get("db_port") or (5432 if db_type == "postgres" else 3306))
    probe_host = "127.0.0.1" if host in ("localhost", "") else host
    try:
        with socket.create_connection((probe_host, port), timeout=0.6):
            return {"type": db_type, "state": "reachable", "detail": f"Server accepting connections on {probe_host}:{port}"}
    except OSError as e:
        if host in ("localhost", "127.0.0.1") and db_type == "mariadb":
            for sock in ("/var/run/mysqld/mysqld.sock", "/run/mysqld/mysqld.sock", "/tmp/mysql.sock", "/opt/homebrew/var/mysql/mysql.sock"):
                if Path(sock).exists():
                    return {"type": db_type, "state": "reachable", "detail": f"Unix socket present at {sock}"}
        return {"type": db_type, "state": "unreachable", "detail": f"Cannot connect to {probe_host}:{port} ({e.strerror or e})"}


def discover_sites(bench_root: Path, with_db_probe: bool = True) -> list[dict[str, Any]]:
    common = read_json(bench_root / "sites" / "common_site_config.json") or {}
    default_site = common.get("default_site")
    port = common.get("webserver_port", 8000)
    probe_cache: dict[tuple, dict[str, Any]] = {}
    sites = []
    for d in site_dirs(bench_root):
        cfg = read_json(d / "site_config.json")
        backups = list_backups(d)
        entry: dict[str, Any] = {
            "name": d.name,
            "path": str(d),
            "config_status": "ok" if cfg is not None else "unreadable",
            "installed_apps": cfg.get("installed_apps") if cfg else None,
            "installed_apps_source": "site_config" if cfg and cfg.get("installed_apps") else None,
            "db_type": (cfg or {}).get("db_type") or common.get("db_type") or "mariadb",
            "db_name": (cfg or {}).get("db_name"),
            "maintenance_mode": bool((cfg or {}).get("maintenance_mode")),
            "is_default": d.name == default_site,
            "developer_mode": bool((cfg or {}).get("developer_mode", common.get("developer_mode"))),
            "backup_count": len(backups),
            "latest_backup": backups[0] if backups else None,
            "url": site_url(d.name, port, d.name == default_site),
        }
        if with_db_probe and cfg is not None:
            key = (entry["db_type"], cfg.get("db_host"), cfg.get("db_port"))
            if key not in probe_cache:
                probe_cache[key] = db_reachability(cfg, common)
            entry["database"] = probe_cache[key]
        sites.append(entry)
    return sites


def site_url(site: str, port: int, is_default: bool) -> dict[str, Any]:
    """URL to open the site in a browser, plus whether the hostname resolves on its own."""
    if site.endswith(".localhost") or site == "localhost":
        return {"href": f"http://{site}:{port}", "note": None}
    if is_default:
        return {"href": f"http://localhost:{port}", "note": "Default site served on localhost."}
    return {
        "href": f"http://{site}:{port}",
        "note": f"'{site}' must resolve to this machine (e.g. an /etc/hosts entry) for the browser to reach it.",
    }
