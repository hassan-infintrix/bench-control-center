from fastapi import APIRouter, Depends

from ...core.security import require_token
from ...schemas.requests import BuildBody, CreateBenchBody, DiscoverBody, PathBody
from ...services import bench_service as bs
from ...services.errors import Conflict

router = APIRouter(prefix="/benches", dependencies=[Depends(require_token)])


@router.get("")
def list_benches(refresh: bool = False):
    return bs.list_benches(force=refresh)


@router.post("/register")
def register(body: PathBody):
    return bs.register_bench(body.path)


@router.post("/discover")
def discover(body: DiscoverBody):
    return bs.discover(body.directories)


@router.get("/create-capabilities")
def create_capabilities():
    return bs.create_capabilities()


@router.post("/create")
async def create(body: CreateBenchBody):
    return await bs.create_bench(body.name, body.parent_dir, body.frappe_branch, body.python,
                                 [a.model_dump() for a in body.apps], body.skip_assets, body.dev_mode)


@router.get("/{bench_id}")
def get_bench(bench_id: int, deep: bool = False):
    return bs.info_for(bs.get_registered(bench_id), deep=deep, force=deep)


@router.post("/{bench_id}/refresh")
def refresh(bench_id: int):
    row = bs.get_registered(bench_id)
    bs.invalidate(row.path)
    return bs.info_for(row, deep=True, force=True)


@router.delete("/{bench_id}")
def unregister(bench_id: int):
    bs.unregister_bench(bench_id)
    return {"removed": True, "note": "Only the registration was removed; no files were touched."}


@router.get("/{bench_id}/config")
def config(bench_id: int):
    return bs.bench_config(bench_id)


@router.get("/{bench_id}/dev-server")
def dev_status(bench_id: int):
    return bs.dev_server_status(bench_id)


@router.post("/{bench_id}/dev-server/start")
async def dev_start(bench_id: int):
    return await bs.start_dev_server(bench_id)


@router.post("/{bench_id}/dev-server/stop")
async def dev_stop(bench_id: int):
    return await bs.stop_dev_server(bench_id)


@router.post("/{bench_id}/open-directory")
def open_dir(bench_id: int):
    _, root = bs.require_valid_bench(bench_id)
    bs.open_directory(root)
    return {"opened": str(root)}


@router.post("/{bench_id}/open-terminal")
def open_term(bench_id: int):
    _, root = bs.require_valid_bench(bench_id)
    return {"opened": str(root), "terminal": bs.open_terminal(root)}


@router.post("/{bench_id}/build-assets")
async def build(bench_id: int, body: BuildBody):
    return await bs.build_assets(bench_id, body.app)
