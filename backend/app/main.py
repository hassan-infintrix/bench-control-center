from __future__ import annotations

import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.middleware.trustedhost import TrustedHostMiddleware

from .api.routes import apps, benches, health, operations, repositories, settings, setup, sites
from .core.config import APP_VERSION, RuntimeConfig
from .core.logging import setup_logging
from .core.security import ValidationFailure, configure_token
from .database.db import get_setting, init_engine
from .services.errors import ServiceError
from .services.execution_service import ExecutionError, get_execution_service, reset_execution_service

log = logging.getLogger(__name__)


def create_app(config: RuntimeConfig, db_url: str | None = None) -> FastAPI:
    setup_logging()
    configure_token(config.token)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        init_engine(db_url)
        reset_execution_service()
        ex = get_execution_service()
        await ex.start()
        log.info("backend ready")
        try:
            yield
        finally:
            await ex.shutdown()

    app = FastAPI(title="Bench Control Center backend", version=APP_VERSION, lifespan=lifespan,
                  docs_url=None, redoc_url=None, openapi_url=None)
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost", "[::1]", "testserver"])
    app.add_middleware(CORSMiddleware, allow_origins=config.allowed_origins, allow_methods=["*"],
                       allow_headers=["Authorization", "Content-Type"])

    @app.exception_handler(ServiceError)
    async def _service_error(_: Request, e: ServiceError):
        return JSONResponse({"detail": str(e)}, status_code=e.status)

    @app.exception_handler(ValidationFailure)
    async def _validation(_: Request, e: ValidationFailure):
        return JSONResponse({"detail": str(e)}, status_code=422)

    @app.exception_handler(ExecutionError)
    async def _exec(_: Request, e: ExecutionError):
        return JSONResponse({"detail": str(e)}, status_code=400)

    app.include_router(health.public)
    app.include_router(health.router, prefix="/api")
    for r in (benches, sites, apps, repositories, operations, settings, setup):
        app.include_router(r.router, prefix="/api")
    app.include_router(operations.ws_router)
    return app
