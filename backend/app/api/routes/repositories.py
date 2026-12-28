from fastapi import APIRouter, Depends

from ...core.security import require_token
from ...services import bench_service as bs, repository_service as rs

router = APIRouter(dependencies=[Depends(require_token)])


@router.get("/repositories")
def list_repos():
    return rs.list_repositories()


@router.get("/benches/{bench_id}/repositories/{app}")
def status(bench_id: int, app: str):
    return rs.repo_status(bench_id, app)


@router.get("/benches/{bench_id}/repositories/{app}/branches")
def branches(bench_id: int, app: str):
    return rs.repo_branches(bench_id, app)


@router.get("/benches/{bench_id}/repositories/{app}/commits")
def commits(bench_id: int, app: str, limit: int = 25):
    return rs.repo_commits(bench_id, app, limit)


@router.post("/benches/{bench_id}/repositories/{app}/fetch")
async def fetch(bench_id: int, app: str):
    return await rs.fetch(bench_id, app)


@router.post("/benches/{bench_id}/repositories/{app}/open-directory")
def open_dir(bench_id: int, app: str):
    p = rs._repo_path(bench_id, app)
    bs.open_directory(p)
    return {"opened": str(p)}
