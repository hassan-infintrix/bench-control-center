from fastapi import APIRouter, Depends

from ...core.security import require_token
from ...services import setup_service as ss

router = APIRouter(prefix="/setup", dependencies=[Depends(require_token)])


@router.get("/check")
def check():
    return ss.check()


@router.post("/install/{item_id}")
async def install(item_id: str):
    return await ss.install(item_id)


@router.post("/open-terminal")
def open_terminal():
    return {"terminal": ss.open_terminal()}
