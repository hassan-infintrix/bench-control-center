from __future__ import annotations

import os
import socket
import subprocess
import sys
import time
from pathlib import Path
from typing import Any

from sqlmodel import select

from ..core.security import validate_bench_name, validate_branch, validate_directory_arg, ValidationFailure
from ..database.db import get_setting, session_scope
from ..discovery.bench_discovery import (bench_executable, env_python, inspect_bench, is_bench, scan_directory)
from ..discovery.environment_detection import find_terminal, python_candidates, sanitized_env, which
from ..discovery.site_discovery import mask_config, read_json
from ..models.tables import RegisteredBench, iso, utcnow
from . import credentials
from .capabilities import command_capabilities, require_flags
from .errors import Conflict, NotFound, ServiceError, UnsupportedOperation
from .execution_service import CommandSpec, OperationRequest, get_execution_service

_INSPECT_TTL = 8.0
_inspect_cache: dict[str, tuple[float, dict[str, Any]]] = {}


def invalidate(path: str | None = None) -> None:
    if path is None:
        _inspect_cache.clear()
    else:
        _inspect_cache.pop(path, None)


def get_registered(bench_id: int) -> RegisteredBench:
    with session_scope() as s:
        row = s.get(RegisteredBench, bench_id)
        if not row:
            raise NotFound(f"Bench {bench_id} is not registered.")
        return row


def require_valid_bench(bench_id: int) -> tuple[RegisteredBench, Path]:
    """Registered *and* still structurally a bench — gate for every command against a bench."""
    row = get_registered(bench_id)
    root = Path(row.path)
    ok, missing = is_bench(root) if root.is_dir() else (False, ["directory missing"])
    if not ok:
        raise ServiceError(f"{row.path} is no longer a valid bench ({', '.join(missing)}). Refresh or remove its registration.")
    return row, root


def bench_cli(root: Path) -> str:
    exe = bench_executable(root)
    if not exe:
        raise ServiceError("The `bench` CLI was not found. Install it with `pipx install frappe-bench` and retry.")
    return str(exe)


def info_for(row: RegisteredBench, deep: bool = False, force: bool = False) -> dict[str, Any]:
    now = time.time()
    c = _inspect_cache.get(row.path)
    if c and not deep and not force and now - c[0] < _INSPECT_TTL:
        data = c[1]
    else:
        data = inspect_bench(Path(row.path), deep=deep)
        _inspect_cache[row.path] = (now, data)
    return {"id": row.id, "registered_at": iso(row.added_at), "name": row.name, **data}


def list_benches(force: bool = False) -> list[dict[str, Any]]:
    with session_scope() as s:
        rows = s.exec(select(RegisteredBench).order_by(RegisteredBench.name)).all()
    return [info_for(r, force=force) for r in rows]


def register_bench(path: str) -> dict[str, Any]:
    root = validate_directory_arg(path)
    ok, missing = is_bench(root)
    if not ok:
        raise ServiceError(f"{root} is not a Frappe bench (missing: {', '.join(missing)}).")
    with session_scope() as s:
        if s.exec(select(RegisteredBench).where(RegisteredBench.path == str(root))).first():
            raise Conflict("This bench is already registered.")
        row = RegisteredBench(path=str(root), name=root.name, last_discovered_at=utcnow())
        s.add(row)
        s.commit()
        s.refresh(row)
    invalidate()
    return info_for(row, force=True)


def unregister_bench(bench_id: int) -> None:
    """Remove only the registration row — never touches files."""
    row = get_registered(bench_id)
    ex = get_execution_service()
    if any(o["bench_id"] == bench_id for o in ex.running_ops()):
        raise Conflict("Operations are still running on this bench. Stop them first.")
    with session_scope() as s:
        s.delete(s.get(RegisteredBench, bench_id))
        s.commit()
    credentials.delete(credentials.db_root_key(row.path))
    invalidate(row.path)


def discover(dirs: list[str] | None = None) -> list[dict[str, Any]]:
    bases: list[Path] = []
    for d in (dirs or []):
        bases.append(validate_directory_arg(d))
    if not dirs:
        for d in get_setting("discovery_directories") or []:
            try:
                bases.append(validate_directory_arg(d))
            except ValidationFailure:
                continue
        pref = get_setting("preferred_dev_directory")
        if pref:
            try:
                bases.append(validate_directory_arg(pref))
            except ValidationFailure:
                pass
    with session_scope() as s:
        registered = {r.path for r in s.exec(select(RegisteredBench)).all()}
    seen: set[str] = set()
    out = []
    for b in bases:
        for p in scan_directory(b, 2):
            if str(p) in seen:
                continue
            seen.add(str(p))
            info = inspect_bench(p, with_git=False)
            out.append({"path": str(p), "name": p.name, "frappe_version": info.get("frappe_version"),
                        "python_version": info.get("python_version"), "site_count": info.get("site_count"),
                        "app_count": info.get("app_count"), "health": info.get("health"),
                        "registered": str(p) in registered})
    return out


def bench_config(bench_id: int) -> dict[str, Any]:
    _, root = require_valid_bench(bench_id)
    common = read_json(root / "sites" / "common_site_config.json")
    procfile = root / "Procfile"
    return {
        "common_site_config": mask_config(common) if common is not None else None,
        "procfile": procfile.read_text(errors="replace") if procfile.is_file() else None,
        "apps_txt": (root / "sites" / "apps.txt").read_text(errors="replace").splitlines()
        if (root / "sites" / "apps.txt").is_file() else [],
    }


# ---------------------------------------------------------------- creation
def create_capabilities() -> dict[str, Any]:
    exe = which("bench")
    if not exe:
        return {"available": False, "reason": "`bench` CLI not found on PATH.", "flags": [], "pythons": python_candidates()}
    caps = command_capabilities(exe, Path.home(), "init")
    return {"available": caps["ok"], "reason": caps.get("error"), "flags": caps["flags"], "pythons": python_candidates(),
            "default_python": get_setting("default_python") or ""}


async def create_bench(name: str, parent_dir: str, frappe_branch: str, python: str | None,
                       apps: list[dict[str, str]], skip_assets: bool = False, dev_mode: bool = False) -> dict[str, Any]:
    from ..core.security import validate_git_source, app_name_from_source
    name = validate_bench_name(name)
    branch = validate_branch(frappe_branch)
    parent = validate_directory_arg(parent_dir)
    target = parent / name
    if target.exists():
        raise Conflict(f"{target} already exists.")
    if not os.access(parent, os.W_OK):
        raise ServiceError(f"Cannot write to {parent}.")
    exe = which("bench")
    if not exe:
        raise ServiceError("The `bench` CLI was not found on PATH.")
    caps = command_capabilities(exe, parent, "init")
    flag_for_branch = "--frappe-branch" if "--frappe-branch" in caps["flags"] else "--version" if "--version" in caps["flags"] else None
    if not flag_for_branch:
        raise UnsupportedOperation("This Bench CLI supports neither --frappe-branch nor --version for `bench init`.")
    argv = [exe, "init", flag_for_branch, branch]
    py = python or get_setting("default_python") or None
    if py:
        p = Path(py).expanduser()
        if not p.is_file():
            raise ServiceError(f"Python executable not found: {py}")
        require_flags(caps, "init", ["--python"])
        argv += ["--python", str(p)]
    if skip_assets:
        require_flags(caps, "init", ["--skip-assets"])
        argv.append("--skip-assets")
    if dev_mode:
        require_flags(caps, "init", ["--dev"])
        argv.append("--dev")
    if "--verbose" in caps["flags"]:
        argv.append("--verbose")
    argv.append(name)
    steps = [CommandSpec(argv=argv, cwd=parent, label="Initialise bench")]
    for a in apps:
        src = validate_git_source(a["url"])
        br = validate_branch(a["branch"]) if a.get("branch") else None
        argv2 = [exe, "get-app"] + (["--branch", br] if br else []) + [src]
        steps.append(CommandSpec(argv=argv2, cwd=target, label=f"Get app {app_name_from_source(src)}", deferred_cwd=True))
    registered: dict[str, Any] = {}

    def after():
        registered.update(register_bench(str(target)))

    # cwd of later steps does not exist until step 1 finishes, so validate lazily
    req = OperationRequest(type="bench_init", title=f"Create bench {name}", steps=steps,
                           lock_key=f"create:{target}", bench_path=str(target), bench_name=name, on_success=after)
    return await get_execution_service().submit(req)


# ------------------------------------------------------------- dev server
def dev_server_status(bench_id: int) -> dict[str, Any]:
    row = get_registered(bench_id)
    ex = get_execution_service()
    for op in ex.running_ops("dev_server_start"):
        if op["bench_id"] == bench_id:
            return {"running": True, "operation_id": op["id"], "pid": op["pid"], "started_at": op["started_at"],
                    "status": op["status"], "port": webserver_port(Path(row.path))}
    return {"running": False, "operation_id": None, "pid": None, "port": webserver_port(Path(row.path))}


def webserver_port(root: Path) -> int:
    cfg = read_json(root / "sites" / "common_site_config.json") or {}
    try:
        return int(cfg.get("webserver_port", 8000))
    except (TypeError, ValueError):
        return 8000


def port_in_use(port: int) -> bool:
    for host in ("127.0.0.1", "::1"):
        try:
            with socket.create_connection((host, port), timeout=0.4):
                return True
        except OSError:
            continue
    return False


async def start_dev_server(bench_id: int) -> dict[str, Any]:
    row, root = require_valid_bench(bench_id)
    st = dev_server_status(bench_id)
    if st["running"]:
        raise Conflict("A development server started by this app is already running for this bench.")
    port = webserver_port(root)
    if port_in_use(port):
        raise Conflict(f"Port {port} is already in use (by another bench or process not managed by this app). "
                       "Stop that process or change webserver_port in the bench configuration.")
    exe = bench_cli(root)
    req = OperationRequest(type="dev_server_start", title=f"Dev server · {row.name}",
                           steps=[CommandSpec(argv=[exe, "start"], cwd=root)], lock_key=f"dev:{root}",
                           bench_id=bench_id, bench_path=row.path, bench_name=row.name, long_running=True)
    return await get_execution_service().submit(req)


async def stop_dev_server(bench_id: int) -> dict[str, Any]:
    row = get_registered(bench_id)
    st = dev_server_status(bench_id)
    if not st["running"]:
        raise Conflict("No development server managed by this app is running for this bench.")
    ex = get_execution_service()
    await ex.cancel(st["operation_id"], graceful_stop=True)
    # record the shutdown as its own short operation for history
    from .execution_service import COMPLETED
    from ..database.db import session_scope as ss
    from ..models.tables import Operation
    import uuid
    oid = uuid.uuid4().hex[:12]
    with ss() as s:
        s.add(Operation(id=oid, type="dev_server_stop", title=f"Stop dev server · {row.name}", status=COMPLETED,
                        bench_id=bench_id, bench_path=row.path, bench_name=row.name, started_at=utcnow(), ended_at=utcnow(),
                        exit_code=0, description=f"SIGTERM process group of operation {st['operation_id']}", steps_done=1))
        s.commit()
    return {"stopped": True, "operation_id": st["operation_id"], "stop_record_id": oid}


# --------------------------------------------------------- open dir/terminal
def open_directory(path: Path) -> None:
    if sys.platform == "darwin":
        argv = ["open", str(path)]
    elif sys.platform == "win32":
        argv = ["explorer", str(path)]
    else:
        argv = ["xdg-open", str(path)]
    try:
        subprocess.Popen(argv, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                         env=sanitized_env(), start_new_session=(sys.platform != "win32"))
    except OSError as e:
        raise ServiceError(f"Could not open the file manager: {e}") from e


def open_terminal(path: Path) -> str:
    term = find_terminal()
    if not term:
        raise ServiceError("No supported terminal emulator found on this system.")
    name, prefix = term
    if sys.platform == "darwin":
        argv = ["open", "-a", "Terminal", str(path)]
    elif sys.platform == "win32":
        argv = prefix + [str(path)]
    elif name in ("gnome-terminal", "xfce4-terminal"):
        argv = [prefix[0], f"--working-directory={path}"]
    elif name == "konsole":
        argv = [prefix[0], "--workdir", str(path)]
    elif name in ("alacritty",):
        argv = [prefix[0], "--working-directory", str(path)]
    elif name == "kitty":
        argv = [prefix[0], "--directory", str(path)]
    else:
        argv = [prefix[0]]  # x-terminal-emulator / xterm: use cwd
    try:
        subprocess.Popen(argv, cwd=str(path), stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                         stderr=subprocess.DEVNULL, env=sanitized_env(), start_new_session=(sys.platform != "win32"))
    except OSError as e:
        raise ServiceError(f"Could not launch {name}: {e}") from e
    return name


async def build_assets(bench_id: int, app: str | None = None):
    from ..core.security import validate_app_name
    row, root = require_valid_bench(bench_id)
    argv = [bench_cli(root), "build"]
    if app:
        argv += ["--app", validate_app_name(app)]
    req = OperationRequest(type="asset_build", title=f"Build assets · {row.name}" + (f" ({app})" if app else ""),
                           steps=[CommandSpec(argv=argv, cwd=root)], lock_key=str(root), bench_id=bench_id,
                           bench_path=row.path, bench_name=row.name)
    return await get_execution_service().submit(req)
