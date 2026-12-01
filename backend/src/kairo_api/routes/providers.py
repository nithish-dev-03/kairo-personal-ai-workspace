from typing import Annotated

from fastapi import APIRouter, Depends, Response, status
from sqlalchemy.orm import Session

from kairo_api.auth import CurrentUser
from kairo_api.db import get_db
from kairo_api.errors import AppError
from kairo_api.models import ProviderCredential
from kairo_api.schemas import (
    GoogleModelsResponse,
    ProviderSettingsResponse,
    ProviderSettingsUpdate,
    ProviderTestResponse,
)
from kairo_api.services.provider_service import ProviderService

provider_router = APIRouter(
    prefix="/api/v1/settings/providers",
    tags=["providers"],
)
DbSession = Annotated[Session, Depends(get_db)]


def get_provider_service(db: DbSession, user: CurrentUser) -> ProviderService:
    return ProviderService(db, user)


ProviderServiceDependency = Annotated[ProviderService, Depends(get_provider_service)]


def _to_settings_response(credential: ProviderCredential | None) -> ProviderSettingsResponse:
    configured = bool(credential and credential.encrypted_api_key)
    status_value: str
    if credential and credential.last_error:
        status_value = "error"
    elif configured and credential and credential.last_validated_at:
        status_value = "connected"
    else:
        status_value = "disconnected"

    return ProviderSettingsResponse(
        provider="gemini",
        configured=configured,
        masked_api_key=credential.masked_api_key if credential else None,
        selected_model=credential.selected_model or None if credential else None,
        status=status_value,  # type: ignore[arg-type]
        last_validated_at=credential.last_validated_at if credential else None,
        error_message=credential.last_error if credential else None,
    )


@provider_router.get("/gemini", response_model=ProviderSettingsResponse)
def get_gemini_settings(service: ProviderServiceDependency) -> ProviderSettingsResponse:
    return _to_settings_response(service.get_credential())


@provider_router.put("/gemini", response_model=ProviderSettingsResponse)
def save_gemini_settings(
    payload: ProviderSettingsUpdate,
    service: ProviderServiceDependency,
) -> ProviderSettingsResponse:
    return _to_settings_response(service.save_gemini(payload))


@provider_router.post("/gemini/test", response_model=ProviderTestResponse)
def test_gemini_settings(service: ProviderServiceDependency) -> ProviderTestResponse:
    try:
        credential = service.validate_gemini()
    except AppError as exc:
        if exc.code == "PROVIDER_NOT_CONFIGURED":
            raise
        return ProviderTestResponse(
            provider="gemini",
            status="error",
            message=exc.message,
            last_validated_at=None,
        )

    return ProviderTestResponse(
        provider="gemini",
        status="connected",
        message="Gemini API key validated successfully.",
        last_validated_at=credential.last_validated_at,
    )


@provider_router.get("/gemini/models", response_model=GoogleModelsResponse)
def list_gemini_models(service: ProviderServiceDependency) -> GoogleModelsResponse:
    return GoogleModelsResponse(models=service.list_models())


@provider_router.delete("/gemini", status_code=status.HTTP_204_NO_CONTENT)
def remove_gemini_settings(service: ProviderServiceDependency) -> Response:
    service.remove_gemini()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
