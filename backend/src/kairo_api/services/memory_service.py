import logging
from collections.abc import Callable
from datetime import UTC, datetime

from sqlalchemy import func, or_, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from kairo_api.ai.agents.memory_consolidator import (
    cluster_similar_memories,
    effective_retention_score,
    synthesize_cluster_with_ai,
)
from kairo_api.ai.agents.memory_extractor import (
    extract_entities,
    extract_memories_with_ai,
)
from kairo_api.ai.embeddings.base import EmbeddingProvider
from kairo_api.ai.providers.base import ChatProvider
from kairo_api.errors import AppError
from kairo_api.models import Conversation, Memory
from kairo_api.repositories import (
    ConversationRepository,
    MemoryRepository,
    Repository,
    VectorRepository,
)
from kairo_api.repositories.vector_repository import cosine_similarity
from kairo_api.schemas import (
    ConsolidationMergePreview,
    ConsolidationPromotionPreview,
    MemoryConsolidateRequest,
    MemoryCreate,
    MemoryExtractRequest,
    MemoryUpdate,
)

logger = logging.getLogger("kairo_api.memories")


class MemoryService:
    def __init__(
        self,
        db: Session,
        workspace_id: str,
        user_id: str,
        embedder: EmbeddingProvider | None = None,
        chat_provider: ChatProvider | None = None,
        model_resolver: Callable[[str], str] | None = None,
    ):
        self.db = db
        self.workspace_id = workspace_id
        self.user_id = user_id
        self.embedder = embedder
        self.chat_provider = chat_provider
        self.model_resolver = model_resolver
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

    def list(
        self,
        offset: int,
        limit: int,
        *,
        category: str | None = None,
        q: str | None = None,
    ):
        if not category and not (q and q.strip()):
            return self.repository.list(offset=offset, limit=limit)

        filters = [
            Memory.workspace_id == self.workspace_id,
            Memory.user_id == self.user_id,
        ]
        if category:
            filters.append(Memory.category == category)
        if q and q.strip():
            term = f"%{q.strip()}%"
            filters.append(
                or_(
                    Memory.content.ilike(term),
                    Memory.source.ilike(term),
                )
            )
        stmt = (
            select(Memory)
            .where(*filters)
            .order_by(Memory.updated_at.desc())
            .offset(offset)
            .limit(limit)
        )
        items = self.db.scalars(stmt).all()
        total = self.db.scalar(select(func.count()).select_from(Memory).where(*filters)) or 0
        return items, total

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
        data = payload.model_dump()
        clean_content = data["content"].strip()
        if not clean_content:
            raise AppError(
                code="INVALID_MEMORY_CONTENT",
                message="Memory content cannot be blank",
                status_code=400,
            )
        data["content"] = clean_content
        if not data.get("related_entities"):
            data["related_entities"] = extract_entities(clean_content)

        embedding, embedding_model = self._try_embed(clean_content)
        memory = Memory(
            **data,
            embedding=embedding,
            embedding_model=embedding_model,
        )
        return self.repository.add(memory)

    def update(self, memory_id: str, payload: MemoryUpdate) -> Memory:
        memory = self.get(memory_id)
        changes = payload.model_dump(exclude_unset=True)
        if "content" in changes and changes["content"] is not None:
            clean_content = changes["content"].strip()
            if not clean_content:
                raise AppError(
                    code="INVALID_MEMORY_CONTENT",
                    message="Memory content cannot be blank",
                    status_code=400,
                )
            changes["content"] = clean_content

        for field, value in changes.items():
            setattr(memory, field, value)

        if "content" in changes:
            if not memory.related_entities:
                memory.related_entities = extract_entities(memory.content)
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
            if q in m.content.lower()
            or q in m.source.lower()
            or any(q in e.lower() for e in (m.related_entities or []))
        ]
        return matched[:limit]

    def related(self, memory_id: str, limit: int = 5) -> list[tuple[Memory, float]]:
        target = self.get(memory_id)
        if target.embedding is not None:
            scored = self.vector_repository.search_memories(
                query_embedding=list(target.embedding),
                limit=limit + 1,
                min_score=0.0,
            )
            filtered = [
                (item.memory, round(item.score, 4))
                for item in scored
                if item.memory.id != target.id
            ]
            if filtered:
                return filtered[:limit]

        others = self.db.scalars(
            select(Memory)
            .where(
                Memory.workspace_id == self.workspace_id,
                Memory.user_id == self.user_id,
                Memory.id != target.id,
            )
            .order_by(Memory.importance.desc(), Memory.updated_at.desc())
            .limit(50)
        ).all()
        target_entities = {e.lower() for e in (target.related_entities or [])}
        scored_fallback: list[tuple[Memory, float]] = []
        for mem in others:
            mem_entities = {e.lower() for e in (mem.related_entities or [])}
            overlap = len(target_entities & mem_entities)
            score = 0.75 if overlap > 0 else (0.55 if mem.category == target.category else 0.35)
            scored_fallback.append((mem, score))
        scored_fallback.sort(key=lambda pair: pair[1], reverse=True)
        return scored_fallback[:limit]

    def reindex(self, *, force: bool = False) -> tuple[int, int]:
        if self.embedder is None:
            raise AppError(
                code="PROVIDER_NOT_CONFIGURED",
                message="Configure a Gemini API key in Settings to embed workspace memories.",
                status_code=400,
            )

        rows = self.db.scalars(
            select(Memory).where(
                Memory.workspace_id == self.workspace_id,
                Memory.user_id == self.user_id,
            )
        ).all()

        updated_count = 0
        for mem in rows:
            needs_entities = not mem.related_entities
            needs_vector = force or mem.embedding is None
            if needs_entities:
                mem.related_entities = extract_entities(mem.content)
            if needs_vector:
                vec = self.embedder.embed_text(mem.content)
                mem.embedding = vec
                mem.embedding_model = self.embedder.model_name
                mem.updated_at = datetime.now(UTC)
                updated_count += 1
            elif needs_entities:
                mem.updated_at = datetime.now(UTC)
                updated_count += 1

        if updated_count > 0:
            self.db.commit()
        return updated_count, len(rows)

    def extract_with_ai(
        self,
        payload: MemoryExtractRequest,
    ) -> tuple[list[Memory], int, str]:
        if self.chat_provider is None:
            raise AppError(
                code="PROVIDER_NOT_CONFIGURED",
                message="Configure a Gemini API key in Settings before extracting memories with AI.",
                status_code=400,
            )

        source_text = (payload.text or "").strip()
        source_label = payload.source.strip() or "AI Extraction"

        if payload.conversation_id:
            conv_repo = Repository(
                db=self.db,
                model=Conversation,
                workspace_id=self.workspace_id,
                user_id=self.user_id,
            )
            conv = conv_repo.get_or_forbid(
                payload.conversation_id,
                resource_name="Conversation",
            )
            msg_repo = ConversationRepository(
                db=self.db,
                workspace_id=self.workspace_id,
                user_id=self.user_id,
            )
            msgs = msg_repo.list_messages(conversation_id=conv.id)
            transcript = "\n".join(f"{m.role}: {m.content}" for m in msgs)
            source_text = f"{source_text}\n\n{transcript}".strip() if source_text else transcript
            if source_label == "AI Extraction":
                source_label = f"Chat: {conv.title[:60]}"

        if not source_text:
            raise AppError(
                code="EMPTY_EXTRACTION_INPUT",
                message="Provide notes or select a conversation with messages to extract memories.",
                status_code=400,
            )

        chosen_model = (
            self.model_resolver(payload.model)
            if self.model_resolver
            else (payload.model or "test-model")
        )

        candidates = extract_memories_with_ai(
            provider=self.chat_provider,
            model=chosen_model,
            text=source_text,
        )

        existing = self.db.scalars(
            select(Memory).where(
                Memory.workspace_id == self.workspace_id,
                Memory.user_id == self.user_id,
            )
        ).all()
        existing_texts = {m.content.strip().lower() for m in existing}
        existing_vectors = [list(m.embedding) for m in existing if m.embedding]

        created: list[Memory] = []
        skipped_duplicates = 0

        for cand in candidates:
            norm = cand.content.strip().lower()
            if norm in existing_texts:
                skipped_duplicates += 1
                continue

            vec, emb_model = self._try_embed(cand.content)
            if vec and any(cosine_similarity(vec, prev_vec) >= 0.94 for prev_vec in existing_vectors):
                skipped_duplicates += 1
                continue

            mem = Memory(
                workspace_id=self.workspace_id,
                user_id=self.user_id,
                category=cand.category,
                content=cand.content,
                source=source_label,
                source_snippet=cand.source_snippet or cand.content[:240],
                confidence=cand.confidence,
                importance=cand.importance,
                decay_curve=cand.decay_curve,
                related_entities=cand.related_entities,
                embedding=vec,
                embedding_model=emb_model,
            )
            self.db.add(mem)
            created.append(mem)
            existing_texts.add(norm)
            if vec:
                existing_vectors.append(vec)

        if created:
            self.db.commit()
            for mem in created:
                self.db.refresh(mem)

        return created, skipped_duplicates, chosen_model

    def consolidate(
        self,
        payload: MemoryConsolidateRequest,
    ) -> dict:
        rows = list(
            self.db.scalars(
                select(Memory)
                .where(
                    Memory.workspace_id == self.workspace_id,
                    Memory.user_id == self.user_id,
                )
                .order_by(Memory.updated_at.desc())
            ).all()
        )
        total_before = len(rows)
        if total_before == 0:
            return {
                "dry_run": payload.dry_run,
                "merged_groups": [],
                "promoted": [],
                "pruned_ids": [],
                "created_memories": [],
                "removed_count": 0,
                "total_before": 0,
                "total_after": 0,
                "model": "",
            }

        clusters = cluster_similar_memories(
            rows,
            similarity_threshold=payload.similarity_threshold,
        )
        if clusters and self.chat_provider is None:
            raise AppError(
                code="PROVIDER_NOT_CONFIGURED",
                message="Configure a Gemini API key in Settings to merge memories with AI.",
                status_code=400,
            )

        chosen_model = (
            self.model_resolver(payload.model)
            if self.model_resolver
            else (payload.model or "test-model")
        )

        merged_ids: set[str] = set()
        merge_previews: list[ConsolidationMergePreview] = []
        created_memories: list[Memory] = []

        for cluster in clusters:
            assert self.chat_provider is not None
            synthesis = synthesize_cluster_with_ai(
                provider=self.chat_provider,
                model=chosen_model,
                group=cluster.memories,
            )
            source_ids = [m.id for m in cluster.memories]
            source_contents = [m.content for m in cluster.memories]
            merged_ids.update(source_ids)

            merge_previews.append(
                ConsolidationMergePreview(
                    source_ids=source_ids,
                    source_contents=source_contents,
                    merged_content=synthesis.content,
                    category=synthesis.category,  # type: ignore[arg-type]
                    decay_curve=synthesis.decay_curve,  # type: ignore[arg-type]
                    confidence=synthesis.confidence,
                    importance=synthesis.importance,
                    related_entities=synthesis.related_entities,
                    similarity_score=cluster.similarity_score,
                )
            )

            if not payload.dry_run:
                vec, emb_model = self._try_embed(synthesis.content)
                consolidated = Memory(
                    workspace_id=self.workspace_id,
                    user_id=self.user_id,
                    category=synthesis.category,
                    content=synthesis.content,
                    source="AI Consolidation",
                    source_snippet=" | ".join(c[:80] for c in source_contents[:3]),
                    confidence=synthesis.confidence,
                    importance=synthesis.importance,
                    decay_curve=synthesis.decay_curve,
                    related_entities=synthesis.related_entities,
                    embedding=vec,
                    embedding_model=emb_model,
                )
                self.db.add(consolidated)
                created_memories.append(consolidated)
                for src in cluster.memories:
                    self.db.delete(src)

        promotions: list[ConsolidationPromotionPreview] = []
        promoted_ids: set[str] = set()
        if payload.promote_working:
            for mem in rows:
                if mem.id in merged_ids:
                    continue
                if mem.category in {"working", "episodic"} and mem.importance >= 75:
                    target_decay = (
                        "persistent"
                        if mem.importance >= 90
                        else "logarithmic"
                    )
                    promotions.append(
                        ConsolidationPromotionPreview(
                            memory_id=mem.id,
                            content=mem.content,
                            from_category=mem.category,  # type: ignore[arg-type]
                            to_category="semantic",
                            to_decay_curve=target_decay,  # type: ignore[arg-type]
                        )
                    )
                    promoted_ids.add(mem.id)
                    if not payload.dry_run:
                        mem.category = "semantic"
                        mem.decay_curve = target_decay
                        if not mem.related_entities:
                            mem.related_entities = extract_entities(mem.content)
                        mem.updated_at = datetime.now(UTC)

        pruned_ids: list[str] = []
        if payload.prune_decayed:
            now = datetime.now(UTC)
            for mem in rows:
                if mem.id in merged_ids or mem.id in promoted_ids:
                    continue
                if mem.decay_curve == "persistent":
                    continue
                retention = effective_retention_score(
                    importance=mem.importance,
                    decay_curve=mem.decay_curve,
                    updated_at=mem.updated_at,
                    now=now,
                )
                if retention < payload.min_retention_score:
                    pruned_ids.append(mem.id)
                    if not payload.dry_run:
                        self.db.delete(mem)

        removed_count = len(merged_ids) + len(pruned_ids)
        total_after = total_before - removed_count + len(merge_previews)

        if not payload.dry_run and (created_memories or promoted_ids or pruned_ids):
            self.db.commit()
            for mem in created_memories:
                self.db.refresh(mem)

        return {
            "dry_run": payload.dry_run,
            "merged_groups": merge_previews,
            "promoted": promotions,
            "pruned_ids": pruned_ids,
            "created_memories": created_memories,
            "removed_count": removed_count,
            "total_before": total_before,
            "total_after": total_after,
            "model": chosen_model,
        }

