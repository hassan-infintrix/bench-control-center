import asyncio
import contextlib

from fastapi import APIRouter, Depends, HTTPException, Query, WebSocket, WebSocketDisconnect

from ...core.security import check_ws_token, require_token
from ...services.errors import ServiceError
from ...services.execution_service import ExecutionError, get_execution_service

router = APIRouter(prefix="/operations", dependencies=[Depends(require_token)])
ws_router = APIRouter()


@router.get("")
def list_ops(status: str | None = None, bench_id: int | None = None, type: str | None = None, limit: int = Query(200, le=1000)):
    return get_execution_service().list_operations(status, bench_id, type, limit)


@router.get("/{op_id}")
def get_op(op_id: str):
    try:
        return get_execution_service().get_operation(op_id)
    except KeyError:
        raise HTTPException(404, "Operation not found")


@router.get("/{op_id}/logs")
def op_logs(op_id: str, after: int = 0):
    return get_execution_service().logs(op_id, after)


@router.post("/{op_id}/cancel")
async def cancel(op_id: str):
    try:
        return await get_execution_service().cancel(op_id)
    except ExecutionError as e:
        raise ServiceError(str(e))


@ws_router.websocket("/ws/operations/{op_id}")
async def ws_operation(ws: WebSocket, op_id: str, token: str | None = None, after: int = 0):
    if not check_ws_token(token):
        await ws.close(code=4401)
        return
    ex = get_execution_service()
    try:
        ex.get_operation(op_id)
    except KeyError:
        await ws.close(code=4404)
        return
    await ws.accept()
    try:
        async for msg in ex.subscribe(op_id, after):
            await ws.send_json(msg)
    except WebSocketDisconnect:
        return
    with contextlib.suppress(Exception):
        await ws.close()


@ws_router.websocket("/ws/events")
async def ws_events(ws: WebSocket, token: str | None = None):
    if not check_ws_token(token):
        await ws.close(code=4401)
        return
    await ws.accept()
    ex = get_execution_service()
    q = ex.event_queue()
    try:
        while True:
            await ws.send_json(await q.get())
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        ex.drop_event_queue(q)
