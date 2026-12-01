import logging
from dataclasses import dataclass, field

from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from kairo_api.ai.embeddings.base import EmbeddingProvider
from kairo_api.errors import AppError
from kairo_api.models import Document, KnowledgeChunk, Memory
from kairo_api.repositories.vector_repository import VectorRepository

logger = logging.getLogger("kairo_api.retrieval")


@dataclass(slots=True)
class RetrievedItem:
    id: str
    source_type: str
    label: str
    content: str
    location: str | None
    score: float


@dataclass(slots=True)
class RetrievedContext:
    memories: list[RetrievedItem] = field(default_factory=list)
    chunks: list[RetrievedItem] = field(default_factory=list)

    def to_citations(self) -> list[dict]:
        citations: list[dict] = []
        for item in self.memories:
            citations.append(
                {
                    "id": item.id,
                    "label": item.label,
                    "source_type": "memory",
                    "location": item.location,
                    "confidence": round(item.score, 3),
                }
            )
        for item in self.chunks:
            citations.append(
                {
                    "id": item.id,
                    "label": item.label,
                    "source_type": "document",
                    "location": item.location,
                    "confidence": round(item.score, 3),
                }
            )
        return citations


class PgVectorRetriever:
    """Retrieves deduplicated, score-filtered memories and knowledge chunks for a user."""

    def __init__(
        self,
        *,
        db: Session,
        workspace_id: str,
        user_id: str,
        embedder: EmbeddingProvider | None = None,
        min_score: float = 0.15,
    ):
        self.db = db
        self.workspace_id = workspace_id
        self.user_id = user_id
        self.vector_repo = VectorRepository(
            db=db,
            workspace_id=workspace_id,
            user_id=user_id,
        )
        self.embedder = embedder
        self.min_score = min_score

    def retrieve(
        self,
        *,
        query: str,
        memory_limit: int = 4,
        chunk_limit: int = 4,
    ) -> RetrievedContext:
        if not query.strip():
            return RetrievedContext()

        seen_texts: set[str] = set()
        memories: list[RetrievedItem] = []
        chunks: list[RetrievedItem] = []

        if self.embedder is not None:
            try:
                query_vector = self.embedder.embed_text(query)
                for scored in self.vector_repo.search_memories(
                    query_embedding=query_vector,
                    limit=memory_limit,
                    min_score=self.min_score,
                ):
                    normalized = scored.memory.content.strip().lower()
                    if normalized in seen_texts:
                        continue
                    seen_texts.add(normalized)
                    memories.append(
                        RetrievedItem(
                            id=scored.memory.id,
                            source_type="memory",
                            label=f"Memory ({scored.memory.category})",
                            content=scored.memory.content,
                            location=scored.memory.source,
                            score=scored.score,
                        )
                    )

                for scored_chunk in self.vector_repo.search_chunks(
                    query_embedding=query_vector,
                    limit=chunk_limit,
                    min_score=self.min_score,
                ):
                    normalized = scored_chunk.chunk.content.strip().lower()
                    if normalized in seen_texts:
                        continue
                    seen_texts.add(normalized)
                    chunks.append(
                        RetrievedItem(
                            id=scored_chunk.chunk.id,
                            source_type="document",
                            label=f"{scored_chunk.filename} · {scored_chunk.chunk.page_or_section}",
                            content=scored_chunk.chunk.content,
                            location=scored_chunk.chunk.page_or_section,
                            score=scored_chunk.score,
                        )
                    )
            except (AppError, OSError, RuntimeError, SQLAlchemyError, ValueError):
                logger.warning("Vector retrieval failed; falling back to keyword search")

        if not chunks:
            # Fallback to keyword / recent workspace chunks when vector similarity is below threshold
            terms = [t for t in query.lower().split() if len(t) > 2]
            rows = self.db.execute(
                select(KnowledgeChunk, Document.filename)
                .join(Document, Document.id == KnowledgeChunk.document_id)
                .where(
                    KnowledgeChunk.workspace_id == self.workspace_id,
                    KnowledgeChunk.user_id == self.user_id,
                )
                .order_by(KnowledgeChunk.chunk_index.asc())
                .limit(20)
            ).all()
            matched_rows = [
                (chunk, filename)
                for chunk, filename in rows
                if any(term in chunk.content.lower() for term in terms)
            ]
            fallback_rows = matched_rows[:chunk_limit] if matched_rows else list(rows[:chunk_limit])
            for chunk, filename in fallback_rows:
                normalized = chunk.content.strip().lower()
                if normalized in seen_texts:
                    continue
                seen_texts.add(normalized)
                chunks.append(
                    RetrievedItem(
                        id=chunk.id,
                        source_type="document",
                        label=f"{filename} · {chunk.page_or_section}",
                        content=chunk.content,
                        location=chunk.page_or_section,
                        score=0.5 if matched_rows else 0.35,
                    )
                )

        if not memories:
            terms = [t for t in query.lower().split() if len(t) > 2]
            if terms:
                mem_rows = self.db.scalars(
                    select(Memory)
                    .where(
                        Memory.workspace_id == self.workspace_id,
                        Memory.user_id == self.user_id,
                    )
                    .limit(20)
                ).all()
                for mem in mem_rows:
                    if len(memories) >= memory_limit:
                        break
                    if any(term in mem.content.lower() for term in terms):
                        normalized = mem.content.strip().lower()
                        if normalized in seen_texts:
                            continue
                        seen_texts.add(normalized)
                        memories.append(
                            RetrievedItem(
                                id=mem.id,
                                source_type="memory",
                                label=f"Memory ({mem.category})",
                                content=mem.content,
                                location=mem.source,
                                score=0.5,
                            )
                        )

        return RetrievedContext(memories=memories, chunks=chunks)
