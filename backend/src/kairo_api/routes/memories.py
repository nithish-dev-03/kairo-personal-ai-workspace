from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy.orm import Session

from kairo_api.ai.embeddings import FakeEmbeddingProvider, GeminiEmbeddingProvider
from kairo_api.ai.embeddings.base import EmbeddingProvider
from kairo_api.auth import CurrentUser
from kairo_api.config import get_settings
from kairo_api.db import get_db
from kairo_api.models import Memory
from kairo_api.schemas import (
    MemoryCreate,
    MemoryResponse,
    MemorySearchResult,
    MemoryUpdate,
    Page,
)
from kairo_api.services import MemoryService, ProviderService

memories_router = APIRouter(prefix="/api/v1/memories", tags=["memories"])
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


def get_memory_service(db: DbSession, user: CurrentUser) -> MemoryService:
    embedder = _resolve_embedder(db, user)
    return MemoryService(
        db=db,
        workspace_id=user.workspace_id,
        user_id=user.id,
        embedder=embedder,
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
) -> Page:
    items, total = service.list(offset, limit)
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


@memories_router.post("", response_model=MemoryResponse, status_code=status.HTTP_201_CREATED)
def create_memory(
    payload: MemoryCreate,
    service: MemoryServiceDependency,
) -> MemoryResponse:
    return _to_memory_response(service.create(payload))


@memories_router.get("/{memory_id}", response_model=MemoryResponse)
def get_memory(memory_id: str, service: MemoryServiceDependency) -> MemoryResponse:
    return _to_memory_response(service.get(memory_id))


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
