import logging
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from kairo_api.ai.embeddings.base import EmbeddingProvider
from kairo_api.errors import AppError
from kairo_api.models import Memory
from kairo_api.repositories import MemoryRepository, VectorRepository
from kairo_api.schemas import MemoryCreate, MemoryUpdate

logger = logging.getLogger("kairo_api.memories")


class MemoryService:
    def __init__(
        self,
        db: Session,
        workspace_id: str,
        user_id: str,
        embedder: EmbeddingProvider | None = None,
    ):
        self.db = db
        self.workspace_id = workspace_id
        self.user_id = user_id
        self.embedder = embedder
        self.repository = MemoryRepository(
            db=db,
            workspace_id=workspace_id,
            user_id=user_id,
        )
        self.vector_repository = VectorRepository(
            db=db,
            workspace_id=workspace_id,
            user_id=user_id,
        )

    def list(self, offset: int, limit: int):
        return self.repository.list(offset=offset, limit=limit)

    def get(self, memory_id: str) -> Memory:
        return self.repository.get_or_forbid(memory_id, resource_name="Memory")

    def _try_embed(self, text: str) -> tuple[list[float] | None, str | None]:
        if self.embedder is None:
            return None, None
        try:
            vector = self.embedder.embed_text(text)
            return vector, self.embedder.model_name
        except (AppError, OSError, RuntimeError, ValueError):
            logger.warning("Failed to embed memory content; storing without vector")
            return None, None

    def create(self, payload: MemoryCreate) -> Memory:
        embedding, embedding_model = self._try_embed(payload.content)
        memory = Memory(
            **payload.model_dump(),
            embedding=embedding,
            embedding_model=embedding_model,
        )
        return self.repository.add(memory)

    def update(self, memory_id: str, payload: MemoryUpdate) -> Memory:
        memory = self.get(memory_id)
        changes = payload.model_dump(exclude_unset=True)

        for field, value in changes.items():
            setattr(memory, field, value)

        if "content" in changes:
            embedding, embedding_model = self._try_embed(memory.content)
            if embedding is not None:
                memory.embedding = embedding
                memory.embedding_model = embedding_model

        memory.updated_at = datetime.now(UTC)
        self.db.commit()
        self.db.refresh(memory)
        return memory

    def delete(self, memory_id: str) -> None:
        memory = self.get(memory_id)
        self.repository.delete(memory)

    def search(self, query: str, limit: int = 10) -> list[tuple[Memory, float]]:
        if self.embedder is not None and query.strip():
            try:
                query_vec = self.embedder.embed_text(query)
                scored = self.vector_repository.search_memories(
                    query_embedding=query_vec,
                    limit=limit,
                    min_score=0.0,
                )
                if scored:
                    return [(item.memory, round(item.score, 4)) for item in scored]
            except (AppError, OSError, RuntimeError, SQLAlchemyError, ValueError):
                logger.warning("Vector search failed; falling back to keyword search")

        q = query.strip().lower()
        candidates = self.db.scalars(
            select(Memory)
            .where(
                Memory.workspace_id == self.workspace_id,
                Memory.user_id == self.user_id,
            )
            .order_by(Memory.updated_at.desc())
        ).all()
        if not q:
            return [(m, 1.0) for m in candidates[:limit]]

        matched = [
            (m, 0.75)
            for m in candidates
            if q in m.content.lower() or q in m.source.lower()
        ]
        return matched[:limit]
