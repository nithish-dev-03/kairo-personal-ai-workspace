"""API routes for user Context Management settings and conversation compaction."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy.orm import Session

from kairo_api.ai.providers.base import ChatProvider
from kairo_api.ai.providers.fake import FakeChatProvider
from kairo_api.ai.providers.gemini import GeminiChatProvider
from kairo_api.auth import CurrentUser
from kairo_api.config import get_settings
from kairo_api.db import get_db
from kairo_api.errors import AppError
from kairo_api.middleware import rate_limiter
from kairo_api.schemas import (
    CompactionCancelRequest,
    CompactionConfirmRequest,
    CompactionConfirmResponse,
    CompactionDismissRequest,
    CompactionHistoryItemResponse,
    CompactionPreviewRequest,
    CompactionPreviewResponse,
    CompactionSummaryUpdateRequest,
    ContextManagementSettingsResponse,
    ContextManagementSettingsUpdate,
    ConversationContextStatusResponse,
    Page,
)
from kairo_api.services import ProviderService
from kairo_api.services.context_service import (
    ContextCompactionService,
    ContextSettingsService,
)

context_router = APIRouter(prefix="/api/v1", tags=["context"])
DbSession = Annotated[Session, Depends(get_db)]


def _resolve_provider_for_compaction(db: Session, user) -> ChatProvider:
    settings = get_settings()
    provider_service = ProviderService(db, user)
    cred = provider_service.get_credential()
    if cred and cred.encrypted_api_key:
        return GeminiChatProvider(api_key=provider_service.api_key())
    if settings.environment != "production" and settings.ai_provider == "fake":
        return FakeChatProvider()
    raise AppError(
        code="PROVIDER_NOT_CONFIGURED",
        message="Gemini provider is not configured. Add your API key in Settings to summarize conversations.",
        status_code=400,
    )


def get_context_settings_service(
    db: DbSession,
    user: CurrentUser,
) -> ContextSettingsService:
    return ContextSettingsService(db=db, user=user)


def get_compaction_read_service(
    db: DbSession,
    user: CurrentUser,
) -> ContextCompactionService:
    return ContextCompactionService(db=db, user=user, provider=None)


def get_compaction_exec_service(
    db: DbSession,
    user: CurrentUser,
) -> ContextCompactionService:
    provider = _resolve_provider_for_compaction(db, user)
    return ContextCompactionService(db=db, user=user, provider=provider)


SettingsDep = Annotated[ContextSettingsService, Depends(get_context_settings_service)]
CompactionReadDep = Annotated[ContextCompactionService, Depends(get_compaction_read_service)]
CompactionExecDep = Annotated[ContextCompactionService, Depends(get_compaction_exec_service)]


@context_router.get("/settings/context", response_model=ContextManagementSettingsResponse)
def get_context_settings(service: SettingsDep) -> ContextManagementSettingsResponse:
    return service.get_response()


@context_router.patch("/settings/context", response_model=ContextManagementSettingsResponse)
def update_context_settings(
    payload: ContextManagementSettingsUpdate,
    service: SettingsDep,
) -> ContextManagementSettingsResponse:
    return service.update(payload)


@context_router.get(
    "/conversations/{conversation_id}/context",
    response_model=ConversationContextStatusResponse,
)
def get_conversation_context_status(
    conversation_id: str,
    service: CompactionReadDep,
    model: str | None = Query(default=None, max_length=120),
) -> ConversationContextStatusResponse:
    return service.evaluate_status(conversation_id, model_override=model, warm_catalog=True)


@context_router.post(
    "/conversations/{conversation_id}/compactions/preview",
    response_model=CompactionPreviewResponse,
)
def preview_conversation_compaction(
    conversation_id: str,
    payload: CompactionPreviewRequest,
    user: CurrentUser,
    service: CompactionExecDep,
) -> CompactionPreviewResponse:
    settings = get_settings()
    rate_limiter.check(f"compaction:{user.id}", max(10, settings.rate_limit_chat_per_minute))
    return service.preview_compaction(conversation_id, payload)


@context_router.post(
    "/conversations/{conversation_id}/compactions/confirm",
    response_model=CompactionConfirmResponse,
)
def confirm_conversation_compaction(
    conversation_id: str,
    payload: CompactionConfirmRequest,
    service: CompactionReadDep,
) -> CompactionConfirmResponse:
    return service.confirm_compaction(conversation_id, payload)


@context_router.post(
    "/conversations/{conversation_id}/compactions/cancel",
    status_code=status.HTTP_204_NO_CONTENT,
)
def cancel_conversation_compaction_preview(
    conversation_id: str,
    payload: CompactionCancelRequest,
    service: CompactionReadDep,
) -> Response:
    service.cancel_preview(conversation_id, payload.compaction_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@context_router.post(
    "/conversations/{conversation_id}/compactions/dismiss",
    response_model=ConversationContextStatusResponse,
)
def dismiss_smart_compaction_recommendation(
    conversation_id: str,
    service: CompactionReadDep,
    payload: CompactionDismissRequest | None = None,
) -> ConversationContextStatusResponse:
    return service.dismiss_recommendation(
        conversation_id,
        expected_version=payload.expected_conversation_version if payload else None,
    )


@context_router.patch(
    "/conversations/{conversation_id}/compactions/summary",
    response_model=ConversationContextStatusResponse,
)
def update_active_compaction_summary(
    conversation_id: str,
    payload: CompactionSummaryUpdateRequest,
    service: CompactionReadDep,
) -> ConversationContextStatusResponse:
    return service.update_active_summary(
        conversation_id,
        payload.summary_text,
        expected_version=payload.expected_conversation_version,
    )


@context_router.get(
    "/conversations/{conversation_id}/compactions",
    response_model=Page,
)
def list_conversation_compaction_history(
    conversation_id: str,
    service: CompactionReadDep,
    offset: int = Query(0, ge=0),
    limit: int = Query(25, ge=1, le=100),
) -> Page:
    items, total = service.list_history(conversation_id, offset=offset, limit=limit)
    return Page(items=items, total=total)


@context_router.get(
    "/conversations/{conversation_id}/compactions/{compaction_id}",
    response_model=CompactionHistoryItemResponse,
)
def get_conversation_compaction_detail(
    conversation_id: str,
    compaction_id: str,
    service: CompactionReadDep,
) -> CompactionHistoryItemResponse:
    return service.get_history_detail(conversation_id, compaction_id)


@context_router.post(
    "/conversations/{conversation_id}/compactions/{compaction_id}/restore",
    response_model=CompactionConfirmResponse,
)
def restore_conversation_compaction_version(
    conversation_id: str,
    compaction_id: str,
    service: CompactionReadDep,
) -> CompactionConfirmResponse:
    return service.restore_compaction(conversation_id, compaction_id)
