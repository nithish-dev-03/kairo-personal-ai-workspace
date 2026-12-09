import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware

from kairo_api.config import get_settings
from kairo_api.db import init_db_dev_only
from kairo_api.errors import (
    AppError,
    app_error_handler,
    http_exception_handler,
    unhandled_exception_handler,
    validation_exception_handler,
)
from kairo_api.logging_config import configure_logging
from kairo_api.middleware import RequestContextMiddleware
from kairo_api.routes.admin import admin_router
from kairo_api.routes.auth import auth_router
from kairo_api.routes.chat import chat_router
from kairo_api.routes.context import context_router
from kairo_api.routes.core import core_router
from kairo_api.routes.health import health_router
from kairo_api.routes.integrations import integrations_router
from kairo_api.routes.memories import memories_router
from kairo_api.routes.providers import provider_router
from kairo_api.routes.tasks import tasks_router
from kairo_api.routes.tools import tools_router
from kairo_api.routes.users import user_router
from kairo_api.routes.voice import voice_router
from kairo_api.routes.workflows import workflows_router

settings = get_settings()
configure_logging(settings.log_level)
logger = logging.getLogger("kairo_api.main")


@asynccontextmanager
async def lifespan(_: FastAPI):
    # Validate startup configuration strictly before accepting traffic
    startup_settings = get_settings()
    init_db_dev_only()
    logger.info(
        "Kairo API started",
        extra={"code": f"ENV_{startup_settings.environment.upper()}"},
    )
    yield
    logger.info("Kairo API shutting down")


app = FastAPI(
    title=settings.app_name,
    version=settings.app_version,
    description="Production backend API for the Kairo personal AI workspace.",
    lifespan=lifespan,
)

app.add_middleware(RequestContextMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Request-ID"],
)

app.add_exception_handler(AppError, app_error_handler)  # type: ignore[arg-type]
app.add_exception_handler(HTTPException, http_exception_handler)  # type: ignore[arg-type]
app.add_exception_handler(RequestValidationError, validation_exception_handler)  # type: ignore[arg-type]
app.add_exception_handler(Exception, unhandled_exception_handler)

app.include_router(health_router)
app.include_router(auth_router)
app.include_router(admin_router)
app.include_router(user_router)
app.include_router(provider_router)
app.include_router(tasks_router)
app.include_router(memories_router)
app.include_router(tools_router)
app.include_router(integrations_router)
app.include_router(workflows_router)
app.include_router(core_router)
app.include_router(context_router)
app.include_router(chat_router)
app.include_router(voice_router)
