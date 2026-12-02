from typing import Annotated

from fastapi import APIRouter, Depends, Request
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from kairo_api.ai.embeddings import FakeEmbeddingProvider, GeminiEmbeddingProvider
from kairo_api.ai.embeddings.base import EmbeddingProvider
from kairo_api.ai.providers.base import ChatProvider
from kairo_api.ai.providers.fake import FakeChatProvider
from kairo_api.ai.providers.gemini import GeminiChatProvider
from kairo_api.auth import CurrentUser
from kairo_api.config import get_settings
from kairo_api.db import get_db
from kairo_api.errors import AppError
from kairo_api.middleware import rate_limiter
from kairo_api.routes.tools import extract_client_ip
from kairo_api.schemas import ChatRequest, ChatResponse, RegenerateRequest
from kairo_api.services import ProviderService
from kairo_api.services.chat_service import ChatService

chat_router = APIRouter(
    prefix="/api/v1/chat",
    tags=["chat"],
)
DbSession = Annotated[Session, Depends(get_db)]


def _build_chat_dependencies(
    db: Session,
    user,
) -> tuple[ChatProvider, EmbeddingProvider | None, ProviderService]:
    settings = get_settings()
    provider_service = ProviderService(db, user)
    cred = provider_service.get_credential()

    if cred and cred.encrypted_api_key:
        api_key = provider_service.api_key()
        return (
            GeminiChatProvider(api_key=api_key),
            GeminiEmbeddingProvider(api_key=api_key),
            provider_service,
        )

    # Fake provider is strictly forbidden in production and only allowed when configured for tests/dev
    if settings.environment != "production" and settings.ai_provider == "fake":
        return FakeChatProvider(), FakeEmbeddingProvider(), provider_service

    raise AppError(
        code="PROVIDER_NOT_CONFIGURED",
        message="Gemini provider is not configured. Add your API key in Settings.",
        status_code=400,
    )


def get_chat_service(
    db: DbSession,
    user: CurrentUser,
) -> ChatService:
    provider, embedder, provider_service = _build_chat_dependencies(db, user)
    cred = provider_service.get_credential()
    model_resolver = (
        provider_service.resolve_model
        if cred and cred.encrypted_api_key
        else None
    )

    return ChatService(
        db=db,
        workspace_id=user.workspace_id,
        user_id=user.id,
        provider=provider,
        embedder=embedder,
        model_resolver=model_resolver,
    )


ChatServiceDependency = Annotated[ChatService, Depends(get_chat_service)]


def _enforce_chat_rate_limit(request: Request, user: CurrentUser) -> None:
    _ = request
    settings = get_settings()
    rate_limiter.check(f"chat:{user.id}", settings.rate_limit_chat_per_minute)


@chat_router.post("", response_model=ChatResponse)
def create_chat_response(
    payload: ChatRequest,
    request: Request,
    user: CurrentUser,
    service: ChatServiceDependency,
) -> ChatResponse:
    _enforce_chat_rate_limit(request, user)
    return service.respond(payload, client_ip=extract_client_ip(request))


@chat_router.post("/stream")
def stream_chat_response(
    payload: ChatRequest,
    request: Request,
    user: CurrentUser,
    service: ChatServiceDependency,
) -> StreamingResponse:
    _enforce_chat_rate_limit(request, user)
    return StreamingResponse(
        service.stream_respond(payload, client_ip=extract_client_ip(request)),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )


@chat_router.post("/regenerate", response_model=ChatResponse)
def regenerate_chat_response(
    payload: RegenerateRequest,
    request: Request,
    user: CurrentUser,
    service: ChatServiceDependency,
) -> ChatResponse:
    _enforce_chat_rate_limit(request, user)
    return service.regenerate(payload, client_ip=extract_client_ip(request))


@chat_router.post("/regenerate/stream")
def stream_regenerate_chat_response(
    payload: RegenerateRequest,
    request: Request,
    user: CurrentUser,
    service: ChatServiceDependency,
) -> StreamingResponse:
    _enforce_chat_rate_limit(request, user)
    return StreamingResponse(
        service.stream_regenerate(payload, client_ip=extract_client_ip(request)),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )
