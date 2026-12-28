from fastapi import APIRouter, Depends

from ...core.config import APP_VERSION
from ...core.security import require_token
from ...discovery.environment_detection import detect_environment

public = APIRouter()
router = APIRouter(dependencies=[Depends(require_token)])


@public.get("/health")
def health():
    return {"status": "ok", "version": APP_VERSION}


@router.get("/environment")
def environment():
    return detect_environment()
