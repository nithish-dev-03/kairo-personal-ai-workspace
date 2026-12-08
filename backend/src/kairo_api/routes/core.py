from collections.abc import Sequence
from typing import Annotated

from fastapi import APIRouter, Depends, File, Form, Query, Response, UploadFile, status
from sqlalchemy.orm import Session

from kairo_api.ai.embeddings import FakeEmbeddingProvider, GeminiEmbeddingProvider
from kairo_api.ai.embeddings.base import EmbeddingProvider
from kairo_api.auth import CurrentUser
from kairo_api.config import get_settings
from kairo_api.db import get_db
from kairo_api.errors import AppError
from kairo_api.models import Conversation, Document, Message
from kairo_api.schemas import (
    ChatAttachmentPayload,
    ChatCitation,
    ChunkStrategy,
    CollectionCreate,
    CollectionResponse,
    ConversationContextStatusResponse,
    ConversationCreate,
    ConversationResponse,
    ConversationUpdate,
    DocumentCreate,
    DocumentIngestRequest,
    DocumentResponse,
    KnowledgeChunkResponse,
    KnowledgeSearchResult,
    MessageResponse,
    MessageUpdate,
    NotificationReadResponse,
    NotificationResponse,
    Page,
    ToolCallBadgeResponse,
)
from kairo_api.services import (
    CollectionService,
    ContextCompactionService,
    ConversationService,
    NotificationService,
    ProviderService,
)

core_router = APIRouter(prefix="/api/v1", tags=["core"])
DbSession = Annotated[Session, Depends(get_db)]


def _resolve_embedder(db: Session, user) -> EmbeddingProvider | None:
    settings = get_settings()
    if settings.environment == "test" or (
        settings.ai_provider == "fake" and settings.environment != "production"
    ):
        return FakeEmbeddingProvider()

    provider_service = ProviderService(db, user)
    cred = provider_service.get_credential()
    if cred and cred.encrypted_api_key:
        return GeminiEmbeddingProvider(api_key=provider_service.api_key())
    return None


def get_conversation_service(db: DbSession, user: CurrentUser) -> ConversationService:
    return ConversationService(db=db, workspace_id=user.workspace_id, user_id=user.id)


def get_collection_service(db: DbSession, user: CurrentUser) -> CollectionService:
    embedder = _resolve_embedder(db, user)
    return CollectionService(
        db=db,
        workspace_id=user.workspace_id,
        user_id=user.id,
        embedder=embedder,
    )


def get_notification_service(db: DbSession, user: CurrentUser) -> NotificationService:
    return NotificationService(db=db, workspace_id=user.workspace_id, user_id=user.id)


ConversationDependency = Annotated[ConversationService, Depends(get_conversation_service)]
CollectionDependency = Annotated[CollectionService, Depends(get_collection_service)]
NotificationDependency = Annotated[NotificationService, Depends(get_notification_service)]


def _message_response(msg: Message) -> MessageResponse:
    return MessageResponse(
        id=msg.id,
        role=msg.role,  # type: ignore[arg-type]
        content=msg.content,
        input_tokens=msg.input_tokens,
        output_tokens=msg.output_tokens,
        citations=[ChatCitation(**c) for c in (msg.citations or [])],
        tool_calls=[ToolCallBadgeResponse(**tc) for tc in (msg.tool_calls or [])],
        attachments=[ChatAttachmentPayload(**att) for att in (msg.attachments or [])],
        created_at=msg.created_at,
    )


def _conversation_response(
    conversation: Conversation,
    messages: Sequence[Message] | None = None,
    context_status: ConversationContextStatusResponse | None = None,
) -> ConversationResponse:
    message_responses = [_message_response(msg) for msg in (messages or [])]
    preview = message_responses[-1].content[:100] if message_responses else ""

    return ConversationResponse(
        id=conversation.id,
        title=conversation.title,
        preview=preview,
        model=conversation.model,
        pinned=conversation.pinned,
        version=int(getattr(conversation, "version", 1) or 1),
        updated_at=conversation.updated_at,
        messages=message_responses,
        context_status=context_status,
    )


def _document_response(
    doc: Document,
    chunks: Sequence | None = None,
) -> DocumentResponse:
    return DocumentResponse(
        id=doc.id,
        collection_id=doc.collection_id,
        filename=doc.filename,
        file_type=doc.file_type,
        size_bytes=doc.size_bytes,
        status=doc.status,  # type: ignore[arg-type]
        progress=doc.progress,
        error_message=doc.error_message,
        preview_excerpt=doc.preview_excerpt,
        chunk_size=doc.chunk_size,
        chunk_overlap=doc.chunk_overlap,
        chunk_strategy=doc.chunk_strategy,  # type: ignore[arg-type]
        char_count=len(doc.source_content or ""),
        created_at=doc.created_at,
        updated_at=doc.updated_at,
        chunks=[
            KnowledgeChunkResponse(
                id=chunk.id,
                chunk_index=chunk.chunk_index,
                content=chunk.content,
                token_count=chunk.token_count,
                page_or_section=chunk.page_or_section,
            )
            for chunk in (chunks or [])
        ],
    )


# --- Conversations ---


@core_router.get("/conversations", response_model=Page)
def list_conversations(
    service: ConversationDependency,
    offset: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=100),
) -> Page:
    items, total = service.list(offset, limit)
    return Page(
        items=[_conversation_response(item) for item in items],
        total=total,
    )


@core_router.post(
    "/conversations",
    response_model=ConversationResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_conversation(
    payload: ConversationCreate,
    service: ConversationDependency,
) -> ConversationResponse:
    return _conversation_response(service.create(payload))


@core_router.get("/conversations/{conversation_id}", response_model=ConversationResponse)
def get_conversation(
    conversation_id: str,
    user: CurrentUser,
    db: DbSession,
    service: ConversationDependency,
) -> ConversationResponse:
    conversation = service.get(conversation_id)
    messages = service.get_messages(conversation_id)
    ctx_status = ContextCompactionService(db=db, user=user).evaluate_status(
        conversation.id,
        warm_catalog=False,
    )
    return _conversation_response(conversation, messages, context_status=ctx_status)


@core_router.patch("/conversations/{conversation_id}", response_model=ConversationResponse)
def update_conversation(
    conversation_id: str,
    payload: ConversationUpdate,
    service: ConversationDependency,
) -> ConversationResponse:
    return _conversation_response(service.update(conversation_id, payload))


@core_router.delete("/conversations/{conversation_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_conversation(
    conversation_id: str,
    service: ConversationDependency,
) -> Response:
    service.delete(conversation_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@core_router.patch(
    "/conversations/{conversation_id}/messages/{message_id}",
    response_model=MessageResponse,
)
def update_conversation_message(
    conversation_id: str,
    message_id: str,
    payload: MessageUpdate,
    service: ConversationDependency,
) -> MessageResponse:
    return _message_response(service.update_message(conversation_id, message_id, payload))


@core_router.delete(
    "/conversations/{conversation_id}/messages/{message_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_conversation_message(
    conversation_id: str,
    message_id: str,
    service: ConversationDependency,
) -> Response:
    service.delete_message(conversation_id, message_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- Knowledge Base ---


@core_router.get("/knowledge/collections", response_model=Page)
def list_collections(
    service: CollectionDependency,
    offset: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=100),
) -> Page:
    items, total = service.list(offset, limit)
    return Page(
        items=[CollectionResponse.model_validate(item) for item in items],
        total=total,
    )


@core_router.post(
    "/knowledge/collections",
    response_model=CollectionResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_collection(
    payload: CollectionCreate,
    service: CollectionDependency,
) -> CollectionResponse:
    return CollectionResponse.model_validate(service.create(payload))


@core_router.delete(
    "/knowledge/collections/{collection_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_collection(
    collection_id: str,
    service: CollectionDependency,
) -> Response:
    service.delete_collection(collection_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@core_router.get("/knowledge/documents", response_model=Page)
def list_documents(
    service: CollectionDependency,
    collection_id: str | None = Query(default=None),
    offset: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=100),
) -> Page:
    items, total = service.list_documents(
        collection_id=collection_id,
        offset=offset,
        limit=limit,
    )
    return Page(
        items=[
            _document_response(doc, service.get_document_chunks(doc.id))
            for doc in items
        ],
        total=total,
    )


@core_router.post(
    "/knowledge/documents",
    response_model=DocumentResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_document(
    payload: DocumentCreate,
    service: CollectionDependency,
) -> DocumentResponse:
    doc = service.create_document(payload)
    chunks = service.get_document_chunks(doc.id)
    return _document_response(doc, chunks)


MAX_UPLOAD_BYTES = 10 * 1024 * 1024


@core_router.post(
    "/knowledge/documents/upload",
    response_model=DocumentResponse,
    status_code=status.HTTP_201_CREATED,
)
async def upload_document(
    collection_id: Annotated[str, Form()],
    file: Annotated[UploadFile, File()],
    service: CollectionDependency,
    auto_ingest: Annotated[bool, Form()] = True,
    chunk_size: Annotated[int, Form(ge=150, le=4000)] = 600,
    chunk_overlap: Annotated[int, Form(ge=0, le=1000)] = 80,
    chunk_strategy: Annotated[ChunkStrategy, Form()] = "sliding",
) -> DocumentResponse:
    if chunk_overlap >= chunk_size:
        raise AppError(
            code="INVALID_CHUNK_CONFIG",
            message="Chunk overlap must be smaller than chunk size",
            status_code=422,
        )
    raw_bytes = await file.read()
    if len(raw_bytes) > MAX_UPLOAD_BYTES:
        raise AppError(
            code="FILE_TOO_LARGE",
            message="Uploaded document exceeds the 10 MB size limit",
            status_code=413,
        )
    doc = service.upload_document_bytes(
        collection_id=collection_id,
        filename=file.filename or "document.txt",
        raw_bytes=raw_bytes,
        auto_ingest=auto_ingest,
        chunk_size=chunk_size,
        chunk_overlap=chunk_overlap,
        chunk_strategy=chunk_strategy,
    )
    chunks = service.get_document_chunks(doc.id)
    return _document_response(doc, chunks)


@core_router.post(
    "/knowledge/documents/{document_id}/ingest",
    response_model=DocumentResponse,
)
def ingest_document(
    document_id: str,
    payload: DocumentIngestRequest,
    service: CollectionDependency,
) -> DocumentResponse:
    doc = service.ingest_document(document_id, payload)
    chunks = service.get_document_chunks(doc.id)
    return _document_response(doc, chunks)


@core_router.get("/knowledge/documents/{document_id}", response_model=DocumentResponse)
def get_document(
    document_id: str,
    service: CollectionDependency,
) -> DocumentResponse:
    doc = service.get_document(document_id)
    chunks = service.get_document_chunks(doc.id)
    return _document_response(doc, chunks)


@core_router.delete(
    "/knowledge/documents/{document_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_document(
    document_id: str,
    service: CollectionDependency,
) -> Response:
    service.delete_document(document_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@core_router.get("/knowledge/search", response_model=list[KnowledgeSearchResult])
def search_knowledge(
    service: CollectionDependency,
    q: str = Query(default="", max_length=500),
    collection_id: str | None = Query(default=None),
    limit: int = Query(default=8, ge=1, le=30),
) -> list[KnowledgeSearchResult]:
    hits = service.search(query=q, collection_id=collection_id, limit=limit)
    return [KnowledgeSearchResult(**hit) for hit in hits]


# --- Notifications ---


@core_router.get("/notifications", response_model=Page)
def list_notifications(
    service: NotificationDependency,
    offset: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=100),
) -> Page:
    items, total = service.list(offset, limit)
    return Page(
        items=[NotificationResponse.model_validate(item) for item in items],
        total=total,
    )


@core_router.patch(
    "/notifications/{notification_id}/read",
    response_model=NotificationReadResponse,
)
def mark_notification_read(
    notification_id: str,
    service: NotificationDependency,
) -> NotificationReadResponse:
    item = service.mark_read(notification_id)
    return NotificationReadResponse(id=item.id, read=item.read)


@core_router.post(
    "/notifications/read-all",
    status_code=status.HTTP_204_NO_CONTENT,
)
def mark_all_notifications_read(
    service: NotificationDependency,
) -> Response:
    service.mark_all_read()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@core_router.delete("/notifications", status_code=status.HTTP_204_NO_CONTENT)
def clear_notifications(service: NotificationDependency) -> Response:
    service.clear_all()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
