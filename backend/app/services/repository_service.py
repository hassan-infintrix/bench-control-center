from __future__ import annotations

from pathlib import Path
from typing import Any

from ..core.security import validate_app_name
from ..discovery.git_info import git_exe, inspect_repo, list_branches, recent_commits
from .app_service import list_all_apps
from .bench_service import get_registered, require_valid_bench
from .errors import NotFound, ServiceError
from .execution_service import CommandSpec, OperationRequest, get_execution_service


def list_repositories() -> list[dict[str, Any]]:
    out = []
    for a in list_all_apps():
        g = a["git"]
        if not g.get("is_git_repo"):
            continue
        out.append({"name": a["name"], "path": a["path"], "bench_id": a["bench_id"], "bench_name": a["bench_name"],
                    "remote_url": g.get("remote_url"), "branch": g.get("branch"), "detached": g.get("detached"),
                    "commit": g.get("commit"), "commit_short": g.get("commit_short"), "dirty": g.get("dirty"),
                    "changed_files": g.get("changed_files"), "ahead": g.get("ahead"), "behind": g.get("behind"),
                    "app_version": a.get("version"), "error": g.get("error")})
    return out


def _repo_path(bench_id: int, app: str) -> Path:
    _, root = require_valid_bench(bench_id)
    app = validate_app_name(app)
    p = root / "apps" / app
    if not p.is_dir() or not (p / ".git").exists():
        raise NotFound(f"apps/{app} is not a Git repository in this bench.")
    return p


def repo_status(bench_id: int, app: str) -> dict[str, Any]:
    return inspect_repo(_repo_path(bench_id, app))


def repo_branches(bench_id: int, app: str) -> dict[str, Any]:
    return list_branches(_repo_path(bench_id, app))


def repo_commits(bench_id: int, app: str, limit: int = 25) -> dict[str, Any]:
    return recent_commits(_repo_path(bench_id, app), limit)


async def fetch(bench_id: int, app: str):
    """`git fetch` only updates remote-tracking refs; it never changes the working tree."""
    GIT = git_exe()
    if not GIT:
        raise ServiceError("git is not installed.")
    p = _repo_path(bench_id, app)
    row = get_registered(bench_id)
    req = OperationRequest(type="repo_fetch", title=f"Fetch {app}", steps=[CommandSpec(argv=[GIT, "fetch", "--prune", "origin"], cwd=p)],
                           lock_key=f"repo:{p}", bench_id=bench_id, bench_path=row.path, bench_name=row.name)
    return await get_execution_service().submit(req)
