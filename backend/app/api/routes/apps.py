from fastapi import APIRouter, Depends

from ...core.security import require_token
from ...schemas.requests import GetAppBody, InstallAppBody, UninstallAppBody, VerifySourceBody
from ...services import app_service as aps

router = APIRouter(dependencies=[Depends(require_token)])


@router.get("/apps")
def all_apps():
    return aps.list_all_apps()


@router.get("/benches/{bench_id}/apps")
def bench_apps(bench_id: int):
    return aps.list_bench_apps(bench_id)


@router.post("/apps/verify-source")
async def verify_source(body: VerifySourceBody):
    return await aps.verify_source(body.source, body.branch)


@router.post("/benches/{bench_id}/apps/get")
async def get_app(bench_id: int, body: GetAppBody):
    return await aps.get_app(bench_id, body.source, body.branch, body.overwrite, body.skip_assets, body.soft_link,
                             body.resolve_deps)


@router.post("/benches/{bench_id}/apps/install")
async def install(bench_id: int, body: InstallAppBody):
    return await aps.install_app(bench_id, body.site, body.app)


@router.post("/benches/{bench_id}/apps/uninstall")
async def uninstall(bench_id: int, body: UninstallAppBody):
    return await aps.uninstall_app(bench_id, body.site, body.app, body.confirm_app_name, body.dry_run, body.no_backup)
