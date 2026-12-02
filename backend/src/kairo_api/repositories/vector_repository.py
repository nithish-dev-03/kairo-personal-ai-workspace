import math
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session

from kairo_api.models import Document, KnowledgeChunk, Memory


def cosine_similarity(a: list[float], b: list[float]) -> float:
    if not a or not b or len(a) != len(b):
        return 0.0
    dot = sum(x * y for x, y in zip(a, b, strict=False))
    norm_a = math.sqrt(sum(x * x for x in a))
    norm_b = math.sqrt(sum(y * y for y in b))
    if norm_a == 0.0 or norm_b == 0.0:
        return 0.0
    return max(0.0, min(1.0, dot / (norm_a * norm_b)))


@dataclass(slots=True)
class ScoredMemory:
    memory: Memory
    score: float


@dataclass(slots=True)
class ScoredChunk:
    chunk: KnowledgeChunk
    filename: str
    score: float


class VectorRepository:
    """User- and workspace-scoped vector similarity queries (pgvector + SQLite fallback)."""

    def __init__(self, db: Session, workspace_id: str, user_id: str):
        self.db = db
        self.workspace_id = workspace_id
        self.user_id = user_id

    def _is_postgres(self) -> bool:
        bind = self.db.get_bind()
        return bind.dialect.name == "postgresql"

    def search_memories(
        self,
        *,
        query_embedding: list[float],
        limit: int = 5,
        min_score: float = 0.0,
    ) -> list[ScoredMemory]:
        if not query_embedding:
            return []

        if self._is_postgres():
            distance_expr = Memory.embedding.cosine_distance(query_embedding)
            stmt = (
                select(Memory, (1.0 - distance_expr).label("score"))
                .where(
                    Memory.workspace_id == self.workspace_id,
                    Memory.user_id == self.user_id,
                    Memory.embedding.is_not(None),
                )
                .order_by(distance_expr.asc())
                .limit(limit)
            )
            rows = self.db.execute(stmt).all()
            return [
                ScoredMemory(memory=row[0], score=float(row[1]))
                for row in rows
                if float(row[1]) >= min_score
            ]

        candidates = self.db.scalars(
            select(Memory).where(
                Memory.workspace_id == self.workspace_id,
                Memory.user_id == self.user_id,
                Memory.embedding.is_not(None),
            )
        ).all()
        scored = [
            ScoredMemory(
                memory=mem,
                score=cosine_similarity(query_embedding, list(mem.embedding or [])),
            )
            for mem in candidates
        ]
        scored = [item for item in scored if item.score >= min_score]
        scored.sort(key=lambda item: item.score, reverse=True)
        return scored[:limit]

    def search_chunks(
        self,
        *,
        query_embedding: list[float],
        collection_id: str | None = None,
        limit: int = 5,
        min_score: float = 0.0,
    ) -> list[ScoredChunk]:
        if not query_embedding:
            return []

        if self._is_postgres():
            distance_expr = KnowledgeChunk.embedding.cosine_distance(query_embedding)
            stmt = (
                select(KnowledgeChunk, Document.filename, (1.0 - distance_expr).label("score"))
                .join(Document, Document.id == KnowledgeChunk.document_id)
                .where(
                    KnowledgeChunk.workspace_id == self.workspace_id,
                    KnowledgeChunk.user_id == self.user_id,
                    KnowledgeChunk.embedding.is_not(None),
                    Document.status == "indexed",
                )
            )
            if collection_id:
                stmt = stmt.where(KnowledgeChunk.collection_id == collection_id)
            stmt = stmt.order_by(distance_expr.asc()).limit(limit)
            rows = self.db.execute(stmt).all()
            return [
                ScoredChunk(chunk=row[0], filename=row[1], score=float(row[2]))
                for row in rows
                if float(row[2]) >= min_score
            ]

        stmt = (
            select(KnowledgeChunk, Document.filename)
            .join(Document, Document.id == KnowledgeChunk.document_id)
            .where(
                KnowledgeChunk.workspace_id == self.workspace_id,
                KnowledgeChunk.user_id == self.user_id,
                KnowledgeChunk.embedding.is_not(None),
                Document.status == "indexed",
            )
        )
        if collection_id:
            stmt = stmt.where(KnowledgeChunk.collection_id == collection_id)
        rows = self.db.execute(stmt).all()
        scored = [
            ScoredChunk(
                chunk=row[0],
                filename=row[1],
                score=cosine_similarity(query_embedding, list(row[0].embedding or [])),
            )
            for row in rows
        ]
        scored = [item for item in scored if item.score >= min_score]
        scored.sort(key=lambda item: item.score, reverse=True)
        return scored[:limit]
