from fastapi import APIRouter, Depends

from ...core.security import require_token
from ...schemas.requests import (BackupBody, CreateSiteBody, DeleteSiteBody, MigrateBody, RestoreBody)
from ...services import backup_service, bench_service as bs, site_service as ss

router = APIRouter(dependencies=[Depends(require_token)])


@router.get("/sites")
def all_sites():
    out = []
    for b in bs.list_benches():
        if not b.get("valid"):
            continue
        for s in ss.list_sites(b["id"]):
            out.append({**s, "bench_id": b["id"], "bench_name": b["name"], "bench_path": b["path"],
                        "frappe_version": b.get("frappe_version"), "webserver_port": b.get("webserver_port")})
    return out


@router.get("/benches/{bench_id}/sites")
def bench_sites(bench_id: int):
    return ss.list_sites(bench_id)


@router.get("/benches/{bench_id}/site-capabilities")
def capabilities(bench_id: int):
    return ss.site_capabilities(bench_id)


@router.post("/benches/{bench_id}/sites")
async def create(bench_id: int, body: CreateSiteBody):
    return await ss.create_site(bench_id, body.model_dump())


@router.get("/benches/{bench_id}/sites/{site}")
def detail(bench_id: int, site: str):
    return ss.site_detail(bench_id, site)


@router.get("/benches/{bench_id}/sites/{site}/config")
def config(bench_id: int, site: str):
    return ss.show_config(bench_id, site)


@router.get("/benches/{bench_id}/sites/{site}/installed-apps")
async def installed_apps(bench_id: int, site: str, refresh: bool = False):
    return await ss.verify_installed_apps(bench_id, site, force=refresh)


@router.post("/benches/{bench_id}/sites/{site}/migrate")
async def migrate(bench_id: int, site: str, body: MigrateBody):
    return await ss.migrate(bench_id, site, body.skip_failing)


@router.post("/benches/{bench_id}/sites/{site}/clear-cache")
async def clear_cache(bench_id: int, site: str):
    return await ss.clear_cache(bench_id, site)


@router.post("/benches/{bench_id}/sites/{site}/backup")
async def backup(bench_id: int, site: str, body: BackupBody):
    return await ss.backup(bench_id, site, body.with_files)


@router.get("/benches/{bench_id}/sites/{site}/backups")
def backups(bench_id: int, site: str):
    return backup_service.backups_for(bench_id, site)


@router.get("/benches/{bench_id}/sites/{site}/backups/{backup_id}/preview")
def restore_preview(bench_id: int, site: str, backup_id: str):
    return backup_service.preview_restore(bench_id, site, backup_id)


@router.post("/benches/{bench_id}/sites/{site}/restore")
async def restore(bench_id: int, site: str, body: RestoreBody):
    return await backup_service.restore(bench_id, site, body.backup_id, body.confirm_site_name, body.confirm_overwrite,
                                        body.backup_first, body.db_root_password, body.db_root_username,
                                        body.with_files, body.force)


@router.post("/benches/{bench_id}/sites/{site}/delete")
async def delete(bench_id: int, site: str, body: DeleteSiteBody):
    return await ss.delete_site(bench_id, site, body.confirm_site_name, body.db_root_password, body.db_root_username,
                                body.no_backup)
