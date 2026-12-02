import logging
import re
from dataclasses import dataclass, field

from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from kairo_api.ai.embeddings.base import EmbeddingProvider, FakeEmbeddingProvider
from kairo_api.errors import AppError
from kairo_api.models import Document, KnowledgeChunk, Memory
from kairo_api.repositories.vector_repository import VectorRepository, cosine_similarity

logger = logging.getLogger("kairo_api.retrieval")

_CANDIDATE_FLOOR = 0.42
_LEXICAL_CORROBORATION_FLOOR = 0.45
_DEFAULT_SEMANTIC_THRESHOLD = 0.58
_RELATIVE_SCORE_DROP_LIMIT = 0.10

_STOPWORDS = frozenset(
    {
        "a",
        "about",
        "an",
        "and",
        "any",
        "anyone",
        "anything",
        "are",
        "as",
        "ask",
        "asked",
        "at",
        "be",
        "been",
        "being",
        "but",
        "by",
        "can",
        "could",
        "describe",
        "detail",
        "details",
        "did",
        "do",
        "does",
        "doing",
        "done",
        "everyone",
        "explain",
        "feel",
        "find",
        "for",
        "from",
        "get",
        "give",
        "go",
        "got",
        "had",
        "has",
        "have",
        "he",
        "hello",
        "help",
        "hey",
        "hi",
        "how",
        "if",
        "in",
        "info",
        "information",
        "into",
        "intro",
        "introduction",
        "is",
        "it",
        "its",
        "keep",
        "know",
        "let",
        "like",
        "look",
        "made",
        "make",
        "me",
        "might",
        "mine",
        "must",
        "my",
        "need",
        "needed",
        "needs",
        "no",
        "not",
        "nothing",
        "of",
        "oh",
        "ok",
        "on",
        "or",
        "our",
        "ours",
        "please",
        "said",
        "say",
        "self",
        "shall",
        "she",
        "should",
        "show",
        "so",
        "someone",
        "something",
        "take",
        "tell",
        "thank",
        "thanks",
        "that",
        "the",
        "their",
        "theirs",
        "them",
        "there",
        "these",
        "they",
        "thing",
        "things",
        "think",
        "this",
        "those",
        "to",
        "up",
        "us",
        "use",
        "used",
        "using",
        "want",
        "wanted",
        "wants",
        "was",
        "we",
        "were",
        "what",
        "when",
        "where",
        "which",
        "who",
        "whom",
        "whose",
        "why",
        "will",
        "with",
        "would",
        "you",
        "your",
        "yours",
    }
)

_PERSONAL_RECALL_PATTERNS = (
    re.compile(
        r"\b(my\s*self|myself|who\s+am\s+i|about\s+me|know\s+about\s+me|"
        r"introduce\s+me|self[\s-]+intro(?:duction)?)\b"
    ),
    re.compile(
        r"\bmy\s+(name|profile|background|bio|role|job|title|skills?|experience|"
        r"expertise|work|career|preferences?|memory|memories|notes?|details?|info)\b"
    ),
    re.compile(r"\b(do\s+you\s+remember|what\s+do\s+you\s+know\s+about\s+me|recall)\b"),
    re.compile(r"\b(need|want|give|about|is)\s+mine\b|\bnot\s+yours\b"),
)


def _is_personal_recall_query(
    query: str,
    history: list[dict[str, str]] | None = None,
) -> bool:
    low = query.lower()
    if any(pattern.search(low) for pattern in _PERSONAL_RECALL_PATTERNS):
        return True

    # Follow-up turns such as "mine", "tell me more", or "what about me?"
    if history and len(low.split()) <= 8 and re.search(r"\b(me|my|mine|myself)\b", low):
        recent_user = [m.get("content", "") for m in history if m.get("role") == "user"][-3:]
        for prev in recent_user:
            prev_low = prev.lower()
            if any(pattern.search(prev_low) for pattern in _PERSONAL_RECALL_PATTERNS):
                return True
    return False


def _extract_terms(query: str) -> list[str]:
    terms: list[str] = []
    for token in re.findall(r"[a-z0-9]+", query.lower()):
        if len(token) >= 2 and token not in _STOPWORDS and token not in terms:
            terms.append(token)
    return terms


def _count_term_hits(text: str, terms: list[str]) -> int:
    if not terms:
        return 0
    low = text.lower()
    hits = 0
    for term in terms:
        if len(term) >= 5:
            # Allow simple morphological suffixes like prefer -> prefers/preferred
            pattern = rf"\b{re.escape(term)}[a-z0-9]*"
        else:
            pattern = rf"\b{re.escape(term)}\b"
        if re.search(pattern, low):
            hits += 1
    return hits


@dataclass(slots=True)
class RetrievedItem:
    id: str
    source_type: str
    label: str
    content: str
    location: str | None
    score: float


@dataclass(slots=True)
class _ScoredCandidate:
    item: RetrievedItem
    rank_score: float
    lexical_hits: int


@dataclass(slots=True)
class RetrievedContext:
    memories: list[RetrievedItem] = field(default_factory=list)
    chunks: list[RetrievedItem] = field(default_factory=list)

    def to_citations(self) -> list[dict]:
        combined = [*self.memories, *self.chunks]
        combined.sort(key=lambda item: item.score, reverse=True)
        return [
            {
                "id": item.id,
                "label": item.label,
                "source_type": "memory" if item.source_type == "memory" else "document",
                "location": item.location,
                "confidence": round(item.score, 3),
            }
            for item in combined
        ]


class PgVectorRetriever:
    """Retrieves deduplicated, relevance-gated memories and knowledge chunks for a user."""

    def __init__(
        self,
        *,
        db: Session,
        workspace_id: str,
        user_id: str,
        embedder: EmbeddingProvider | None = None,
        min_score: float = _DEFAULT_SEMANTIC_THRESHOLD,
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

    def _is_relevant(
        self,
        *,
        semantic_score: float,
        has_embedding: bool,
        lexical_hits: int,
        total_terms: int,
        use_semantic: bool,
        filename_matched: bool = False,
    ) -> bool:
        if not use_semantic:
            return lexical_hits >= 1 or (has_embedding and semantic_score >= 0.90)

        if has_embedding and semantic_score >= self.min_score:
            return True

        if lexical_hits == 0 or total_terms == 0:
            return False

        if not has_embedding:
            # When live semantic vectors are active, unembedded chunks must show multi-term
            # or explicit document-name lexical evidence rather than single generic word overlap.
            return (
                lexical_hits >= 2
                or (total_terms == 1 and filename_matched)
            )

        if semantic_score < _LEXICAL_CORROBORATION_FLOOR:
            return False

        if total_terms == 1:
            return lexical_hits == 1

        lexical_ratio = lexical_hits / total_terms
        return (
            lexical_hits >= 2
            or lexical_ratio >= 0.5
            or semantic_score >= 0.54
        )

    def _finalize_candidates(
        self,
        candidates: list[_ScoredCandidate],
        *,
        limit: int,
        use_semantic: bool,
    ) -> list[RetrievedItem]:
        if not candidates:
            return []

        candidates.sort(key=lambda entry: entry.rank_score, reverse=True)
        top_semantic = max(entry.item.score for entry in candidates)

        deduped: list[RetrievedItem] = []
        seen_texts: set[str] = set()
        for entry in candidates:
            if (
                use_semantic
                and entry.lexical_hits == 0
                and (top_semantic - entry.item.score) > _RELATIVE_SCORE_DROP_LIMIT
            ):
                continue

            normalized = entry.item.content.strip().lower()
            if normalized in seen_texts:
                continue
            seen_texts.add(normalized)
            deduped.append(entry.item)
            if len(deduped) >= limit:
                break

        return deduped

    def _retrieve_memories(
        self,
        *,
        query_vector: list[float] | None,
        query_terms: list[str],
        use_semantic: bool,
        personal_recall: bool,
        limit: int,
    ) -> list[RetrievedItem]:
        vector_scores: dict[str, float] = {}
        if use_semantic and query_vector:
            for scored in self.vector_repo.search_memories(
                query_embedding=query_vector,
                limit=max(limit * 3, 12),
                min_score=_CANDIDATE_FLOOR,
            ):
                vector_scores[scored.memory.id] = scored.score

        mem_rows = self.db.scalars(
            select(Memory)
            .where(
                Memory.workspace_id == self.workspace_id,
                Memory.user_id == self.user_id,
            )
            .order_by(Memory.importance.desc(), Memory.confidence.desc(), Memory.updated_at.desc())
            .limit(200)
        ).all()

        candidates: list[_ScoredCandidate] = []
        total_terms = len(query_terms)
        for mem in mem_rows:
            has_embedding = bool(mem.embedding)
            sem_score = vector_scores.get(mem.id, 0.0)
            if use_semantic and query_vector and has_embedding and mem.id not in vector_scores:
                sem_score = cosine_similarity(query_vector, list(mem.embedding or []))

            lexical_hits = _count_term_hits(f"{mem.category} {mem.content}", query_terms)
            matched = personal_recall or self._is_relevant(
                semantic_score=sem_score,
                has_embedding=has_embedding,
                lexical_hits=lexical_hits,
                total_terms=total_terms,
                use_semantic=use_semantic,
                filename_matched=True,
            )
            if not matched:
                continue

            lexical_ratio = (lexical_hits / total_terms) if total_terms else 0.0
            importance_boost = ((mem.importance or 50) / 100.0) * 0.1
            if personal_recall:
                display_score = sem_score if sem_score >= 0.45 else max(sem_score, 0.72)
                rank_score = display_score + importance_boost + (0.15 * lexical_ratio)
            else:
                display_score = sem_score if sem_score > 0.0 else min(0.95, 0.55 + (0.25 * lexical_ratio))
                rank_score = display_score + (0.15 * lexical_ratio)
            candidates.append(
                _ScoredCandidate(
                    item=RetrievedItem(
                        id=mem.id,
                        source_type="memory",
                        label=f"Memory ({mem.category})",
                        content=mem.content,
                        location=mem.source,
                        score=display_score,
                    ),
                    rank_score=rank_score,
                    lexical_hits=lexical_hits + (1 if personal_recall else 0),
                )
            )

        return self._finalize_candidates(candidates, limit=limit, use_semantic=use_semantic)

    def _retrieve_chunks(
        self,
        *,
        query_vector: list[float] | None,
        query_terms: list[str],
        use_semantic: bool,
        limit: int,
    ) -> list[RetrievedItem]:
        vector_scores: dict[str, float] = {}
        if use_semantic and query_vector:
            for scored in self.vector_repo.search_chunks(
                query_embedding=query_vector,
                limit=max(limit * 3, 12),
                min_score=_CANDIDATE_FLOOR,
            ):
                vector_scores[scored.chunk.id] = scored.score

        rows = self.db.execute(
            select(KnowledgeChunk, Document.filename)
            .join(Document, Document.id == KnowledgeChunk.document_id)
            .where(
                KnowledgeChunk.workspace_id == self.workspace_id,
                KnowledgeChunk.user_id == self.user_id,
                Document.status == "indexed",
            )
            .order_by(KnowledgeChunk.chunk_index.asc())
            .limit(400)
        ).all()

        candidates: list[_ScoredCandidate] = []
        total_terms = len(query_terms)
        for chunk, filename in rows:
            has_embedding = bool(chunk.embedding)
            sem_score = vector_scores.get(chunk.id, 0.0)
            if use_semantic and query_vector and has_embedding and chunk.id not in vector_scores:
                sem_score = cosine_similarity(query_vector, list(chunk.embedding or []))

            lexical_hits = _count_term_hits(f"{filename} {chunk.content}", query_terms)
            filename_matched = _count_term_hits(filename, query_terms) > 0
            if not self._is_relevant(
                semantic_score=sem_score,
                has_embedding=has_embedding,
                lexical_hits=lexical_hits,
                total_terms=total_terms,
                use_semantic=use_semantic,
                filename_matched=filename_matched,
            ):
                continue

            lexical_ratio = (lexical_hits / total_terms) if total_terms else 0.0
            fallback_score = 0.48 + (0.12 * lexical_ratio) if use_semantic else 0.55 + (0.25 * lexical_ratio)
            display_score = sem_score if sem_score > 0.0 else min(0.95, fallback_score)
            rank_score = display_score + (0.15 * lexical_ratio)
            candidates.append(
                _ScoredCandidate(
                    item=RetrievedItem(
                        id=chunk.id,
                        source_type="document",
                        label=f"{filename} · {chunk.page_or_section}",
                        content=chunk.content,
                        location=chunk.page_or_section,
                        score=display_score,
                    ),
                    rank_score=rank_score,
                    lexical_hits=lexical_hits,
                )
            )

        return self._finalize_candidates(candidates, limit=limit, use_semantic=use_semantic)

    def retrieve(
        self,
        *,
        query: str,
        history: list[dict[str, str]] | None = None,
        memory_limit: int = 4,
        chunk_limit: int = 4,
    ) -> RetrievedContext:
        if not query.strip():
            return RetrievedContext()

        query_terms = _extract_terms(query)
        personal_recall = _is_personal_recall_query(query, history)
        use_semantic = (
            self.embedder is not None
            and not isinstance(self.embedder, FakeEmbeddingProvider)
        )
        query_vector: list[float] | None = None

        if use_semantic and self.embedder is not None:
            try:
                query_vector = self.embedder.embed_text(query)
            except (AppError, OSError, RuntimeError, SQLAlchemyError, ValueError):
                logger.warning("Vector embedding failed; falling back to keyword matching")
                use_semantic = False

        memories = self._retrieve_memories(
            query_vector=query_vector,
            query_terms=query_terms,
            use_semantic=use_semantic,
            personal_recall=personal_recall,
            limit=memory_limit,
        )
        chunks = self._retrieve_chunks(
            query_vector=query_vector,
            query_terms=query_terms,
            use_semantic=use_semantic,
            limit=chunk_limit,
        )
        return RetrievedContext(memories=memories, chunks=chunks)
