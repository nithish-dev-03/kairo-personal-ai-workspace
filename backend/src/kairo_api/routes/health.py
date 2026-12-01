from fastapi import APIRouter, Response, status

from kairo_api.config import get_settings
from kairo_api.db import check_db_ready
from kairo_api.schemas import HealthResponse

health_router = APIRouter(prefix="/api/v1", tags=["health"])


@health_router.get("/health", response_model=HealthResponse)
def health_check() -> HealthResponse:
    settings = get_settings()
    db_ok = check_db_ready()
    return HealthResponse(
        status="ok" if db_ok else "degraded",
        service="kairo-api",
        version=settings.app_version,
        database="ok" if db_ok else "unavailable",
    )


@health_router.get("/health/live", response_model=HealthResponse)
def liveness_check() -> HealthResponse:
    settings = get_settings()
    return HealthResponse(
        status="ok",
        service="kairo-api",
        version=settings.app_version,
    )


@health_router.get("/health/ready", response_model=HealthResponse)
def readiness_check(response: Response) -> HealthResponse:
    settings = get_settings()
    db_ok = check_db_ready()
    if not db_ok:
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    return HealthResponse(
        status="ready" if db_ok else "not_ready",
        service="kairo-api",
        version=settings.app_version,
        database="ok" if db_ok else "unavailable",
    )
