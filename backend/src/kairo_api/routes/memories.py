from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy.orm import Session

from kairo_api.ai.embeddings import FakeEmbeddingProvider, GeminiEmbeddingProvider
from kairo_api.ai.embeddings.base import EmbeddingProvider
from kairo_api.ai.providers.base import ChatProvider
from kairo_api.ai.providers.fake import FakeChatProvider
from kairo_api.ai.providers.gemini import GeminiChatProvider
from kairo_api.auth import CurrentUser
from kairo_api.config import get_settings
from kairo_api.db import get_db
from kairo_api.models import Memory
from kairo_api.schemas import (
    MemoryConsolidateRequest,
    MemoryConsolidateResponse,
    MemoryCreate,
    MemoryExtractRequest,
    MemoryExtractResponse,
    MemoryReindexResponse,
    MemoryResponse,
    MemorySearchResult,
    MemoryUpdate,
    Page,
)
from kairo_api.services import MemoryService, ProviderService

memories_router = APIRouter(prefix="/api/v1/memories", tags=["memories"])
DbSession = Annotated[Session, Depends(get_db)]


def _build_memory_dependencies(
    db: Session,
    user,
) -> tuple[EmbeddingProvider | None, ChatProvider | None, ProviderService]:
    settings = get_settings()
    provider_service = ProviderService(db, user)
    if settings.environment == "test" or (
        settings.ai_provider == "fake" and settings.environment != "production"
    ):
        return FakeEmbeddingProvider(), FakeChatProvider(), provider_service

    cred = provider_service.get_credential()
    if cred and cred.encrypted_api_key:
        api_key = provider_service.api_key()
        return (
            GeminiEmbeddingProvider(api_key=api_key),
            GeminiChatProvider(api_key=api_key),
            provider_service,
        )
    return None, None, provider_service


def get_memory_service(db: DbSession, user: CurrentUser) -> MemoryService:
    embedder, chat_provider, provider_service = _build_memory_dependencies(db, user)
    cred = provider_service.get_credential()
    model_resolver = (
        provider_service.resolve_model
        if cred and cred.encrypted_api_key
        else None
    )
    return MemoryService(
        db=db,
        workspace_id=user.workspace_id,
        user_id=user.id,
        embedder=embedder,
        chat_provider=chat_provider,
        model_resolver=model_resolver,
    )


MemoryServiceDependency = Annotated[MemoryService, Depends(get_memory_service)]


def _to_memory_response(item: Memory) -> MemoryResponse:
    return MemoryResponse(
        id=item.id,
        category=item.category,  # type: ignore[arg-type]
        content=item.content,
        source=item.source,
        source_snippet=item.source_snippet,
        confidence=item.confidence,
        importance=item.importance,
        decay_curve=item.decay_curve,  # type: ignore[arg-type]
        related_entities=list(item.related_entities or []),
        embedding_model=item.embedding_model,
        has_embedding=item.embedding is not None,
        created_at=item.created_at,
        updated_at=item.updated_at,
    )


@memories_router.get("", response_model=Page)
def list_memories(
    service: MemoryServiceDependency,
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=100),
    category: Literal["semantic", "episodic", "procedural", "preferences", "working"] | None = Query(
        default=None
    ),
    q: str | None = Query(default=None),
) -> Page:
    items, total = service.list(offset, limit, category=category, q=q)
    return Page(items=[_to_memory_response(item) for item in items], total=total)


@memories_router.get("/search", response_model=list[MemorySearchResult])
def search_memories(
    service: MemoryServiceDependency,
    q: str = Query(default="", max_length=500),
    limit: int = Query(default=10, ge=1, le=50),
) -> list[MemorySearchResult]:
    results = service.search(query=q, limit=limit)
    return [
        MemorySearchResult(memory=_to_memory_response(mem), score=score)
        for mem, score in results
    ]


@memories_router.post("/extract", response_model=MemoryExtractResponse, status_code=status.HTTP_201_CREATED)
def extract_memories(
    payload: MemoryExtractRequest,
    service: MemoryServiceDependency,
) -> MemoryExtractResponse:
    created, skipped_duplicates, model = service.extract_with_ai(payload)
    return MemoryExtractResponse(
        created=[_to_memory_response(item) for item in created],
        skipped_duplicates=skipped_duplicates,
        model=model,
    )


@memories_router.post("/reindex", response_model=MemoryReindexResponse)
def reindex_memories(
    service: MemoryServiceDependency,
    force: bool = Query(default=False),
) -> MemoryReindexResponse:
    reindexed, total = service.reindex(force=force)
    return MemoryReindexResponse(reindexed=reindexed, total=total)


@memories_router.post("/consolidate", response_model=MemoryConsolidateResponse)
def consolidate_memories(
    payload: MemoryConsolidateRequest,
    service: MemoryServiceDependency,
) -> MemoryConsolidateResponse:
    result = service.consolidate(payload)
    return MemoryConsolidateResponse(
        dry_run=result["dry_run"],
        merged_groups=result["merged_groups"],
        promoted=result["promoted"],
        pruned_ids=result["pruned_ids"],
        created_memories=[
            _to_memory_response(item) for item in result["created_memories"]
        ],
        removed_count=result["removed_count"],
        total_before=result["total_before"],
        total_after=result["total_after"],
        model=result["model"],
    )


@memories_router.post("", response_model=MemoryResponse, status_code=status.HTTP_201_CREATED)
def create_memory(
    payload: MemoryCreate,
    service: MemoryServiceDependency,
) -> MemoryResponse:
    return _to_memory_response(service.create(payload))


@memories_router.get("/{memory_id}", response_model=MemoryResponse)
def get_memory(memory_id: str, service: MemoryServiceDependency) -> MemoryResponse:
    return _to_memory_response(service.get(memory_id))


@memories_router.get("/{memory_id}/related", response_model=list[MemorySearchResult])
def get_related_memories(
    memory_id: str,
    service: MemoryServiceDependency,
    limit: int = Query(default=5, ge=1, le=20),
) -> list[MemorySearchResult]:
    results = service.related(memory_id, limit=limit)
    return [
        MemorySearchResult(memory=_to_memory_response(mem), score=score)
        for mem, score in results
    ]


@memories_router.patch("/{memory_id}", response_model=MemoryResponse)
def update_memory(
    memory_id: str,
    payload: MemoryUpdate,
    service: MemoryServiceDependency,
) -> MemoryResponse:
    return _to_memory_response(service.update(memory_id, payload))


@memories_router.delete("/{memory_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_memory(memory_id: str, service: MemoryServiceDependency) -> Response:
    service.delete(memory_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
