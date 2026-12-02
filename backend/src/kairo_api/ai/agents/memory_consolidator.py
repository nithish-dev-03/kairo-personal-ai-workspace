from __future__ import annotations

import json
import math
import re
from dataclasses import dataclass, field
from datetime import UTC, datetime

from kairo_api.ai.agents.memory_extractor import extract_entities
from kairo_api.ai.providers.base import ChatProvider
from kairo_api.ai.providers.fake import FakeChatProvider
from kairo_api.models import Memory
from kairo_api.repositories.vector_repository import cosine_similarity

_VALID_CATEGORIES = frozenset(
    {"semantic", "episodic", "procedural", "preferences", "working"}
)
_VALID_DECAYS = frozenset({"persistent", "logarithmic", "exponential"})
_CATEGORY_PRIORITY = {
    "preferences": 5,
    "semantic": 4,
    "procedural": 3,
    "episodic": 2,
    "working": 1,
}


@dataclass(slots=True)
class ConsolidatedSynthesis:
    category: str
    content: str
    confidence: int
    importance: int
    decay_curve: str
    related_entities: list[str] = field(default_factory=list)


@dataclass(slots=True)
class ConsolidationCluster:
    memories: list[Memory]
    similarity_score: float


def effective_retention_score(
    *,
    importance: int,
    decay_curve: str,
    updated_at: datetime,
    now: datetime | None = None,
) -> float:
    """Compute effective retention score using the memory's decay curve and age."""
    ref_now = now or datetime.now(UTC)
    ts = updated_at if updated_at.tzinfo is not None else updated_at.replace(tzinfo=UTC)
    age_days = max(0.0, (ref_now - ts).total_seconds() / 86_400.0)

    if decay_curve == "persistent":
        return float(importance)
    if decay_curve == "logarithmic":
        return float(importance) / (1.0 + 0.15 * math.log1p(age_days))
    # exponential
    return float(importance) * (0.85**age_days)


def _content_tokens(text: str) -> set[str]:
    return {t for t in re.findall(r"[a-z0-9]{2,}", text.lower())}


def pair_similarity(a: Memory, b: Memory) -> float:
    """Measure semantic (vector) and lexical/entity similarity between two memories."""
    vec_score = (
        cosine_similarity(list(a.embedding), list(b.embedding))
        if (a.embedding and b.embedding)
        else 0.0
    )

    tokens_a = _content_tokens(a.content)
    tokens_b = _content_tokens(b.content)
    lexical_score = 0.0
    if tokens_a and tokens_b:
        jaccard = len(tokens_a & tokens_b) / len(tokens_a | tokens_b)
        ent_a = {e.lower() for e in (a.related_entities or []) if e}
        ent_b = {e.lower() for e in (b.related_entities or []) if e}
        entity_bonus = 0.2 if (ent_a & ent_b) else 0.0
        lexical_score = min(1.0, jaccard + entity_bonus)

    return max(vec_score, lexical_score)


def cluster_similar_memories(
    memories: list[Memory],
    *,
    similarity_threshold: float,
) -> list[ConsolidationCluster]:
    """Group overlapping memories into connected clusters of size >= 2."""
    n = len(memories)
    if n < 2:
        return []

    adj: list[list[tuple[int, float]]] = [[] for _ in range(n)]
    for i in range(n):
        for j in range(i + 1, n):
            score = pair_similarity(memories[i], memories[j])
            if score >= similarity_threshold:
                adj[i].append((j, score))
                adj[j].append((i, score))

    visited = [False] * n
    clusters: list[ConsolidationCluster] = []
    for start in range(n):
        if visited[start] or not adj[start]:
            continue
        stack = [start]
        visited[start] = True
        component_indices: list[int] = []
        edge_scores: list[float] = []
        while stack:
            curr = stack.pop()
            component_indices.append(curr)
            for nxt, score in adj[curr]:
                edge_scores.append(score)
                if not visited[nxt]:
                    visited[nxt] = True
                    stack.append(nxt)

        if len(component_indices) >= 2:
            component_indices.sort()
            group = [memories[idx] for idx in component_indices]
            avg_score = sum(edge_scores) / len(edge_scores) if edge_scores else similarity_threshold
            clusters.append(
                ConsolidationCluster(memories=group, similarity_score=round(avg_score, 3))
            )

    return clusters


def _clamp_int(value: object, default: int, *, minimum: int = 0) -> int:
    if isinstance(value, (int, float)):
        return max(minimum, min(100, round(value)))
    return default


def _fallback_synthesize(group: list[Memory]) -> ConsolidatedSynthesis:
    # Keep newest-updated order first so recent facts take precedence
    ordered = sorted(group, key=lambda m: m.updated_at, reverse=True)
    best_cat = max(
        (m.category for m in ordered),
        key=lambda cat: _CATEGORY_PRIORITY.get(cat, 0),
    )

    seen_phrases: set[str] = set()
    parts: list[str] = []
    for mem in ordered:
        clean = mem.content.strip().rstrip(".")
        key = clean.lower()
        if clean and key not in seen_phrases:
            seen_phrases.add(key)
            parts.append(clean)

    merged_text = ". ".join(parts[:3]) + "."
    entities: list[str] = []
    seen_ent: set[str] = set()
    for mem in ordered:
        for ent in mem.related_entities or []:
            e_clean = ent.strip()
            if e_clean and e_clean.lower() not in seen_ent:
                seen_ent.add(e_clean.lower())
                entities.append(e_clean)
    if not entities:
        entities = extract_entities(merged_text)

    max_conf = max(m.confidence for m in ordered)
    max_imp = max(m.importance for m in ordered)
    decay = "persistent" if any(m.decay_curve == "persistent" for m in ordered) else "logarithmic"

    return ConsolidatedSynthesis(
        category=best_cat,
        content=merged_text,
        confidence=min(100, max_conf + 2),
        importance=min(100, max_imp + 3),
        decay_curve=decay,
        related_entities=entities[:6],
    )


def synthesize_cluster_with_ai(
    *,
    provider: ChatProvider,
    model: str,
    group: list[Memory],
) -> ConsolidatedSynthesis:
    """Use the AI ChatProvider to synthesize overlapping memories into one canonical record."""
    if isinstance(provider, FakeChatProvider):
        return _fallback_synthesize(group)

    ordered = sorted(group, key=lambda m: m.updated_at, reverse=True)
    serialized = "\n".join(
        f"- [category={m.category}, confidence={m.confidence}, importance={m.importance}, "
        f"updated={m.updated_at.isoformat()}] {m.content}"
        for m in ordered
    )
    prompt = (
        "You consolidate overlapping personal AI workspace memories into ONE concise, "
        "non-contradictory canonical memory (preferring newer facts if there is a conflict).\n"
        "Return ONLY valid JSON with keys:\n"
        '- "category": one of "semantic", "episodic", "procedural", "preferences", "working"\n'
        '- "content": single crisp factual statement combining all unique details\n'
        '- "confidence": integer 60-100\n'
        '- "importance": integer 40-100\n'
        '- "decay_curve": one of "persistent", "logarithmic", "exponential"\n'
        '- "related_entities": array of 1-6 short entity strings'
    )
    generated = provider.generate(
        model=model,
        messages=[
            {"role": "system", "content": prompt},
            {"role": "user", "content": f"Merge these overlapping memories:\n{serialized}"},
        ],
    )

    cleaned = generated.content.strip()
    fence_match = re.search(r"```(?:json)?\s*([\s\S]*?)```", cleaned, re.IGNORECASE)
    if fence_match:
        cleaned = fence_match.group(1).strip()

    try:
        parsed = json.loads(cleaned)
        if not isinstance(parsed, dict):
            return _fallback_synthesize(group)
    except (json.JSONDecodeError, TypeError, ValueError):
        return _fallback_synthesize(group)

    content = str(parsed.get("content") or "").strip()
    if not content:
        return _fallback_synthesize(group)

    category = str(parsed.get("category") or "").strip().lower()
    if category not in _VALID_CATEGORIES:
        category = _fallback_synthesize(group).category

    decay = str(parsed.get("decay_curve") or "").strip().lower()
    if decay not in _VALID_DECAYS:
        decay = "logarithmic"

    raw_entities = parsed.get("related_entities")
    entities = (
        [str(e).strip() for e in raw_entities if str(e).strip()][:6]
        if isinstance(raw_entities, list)
        else []
    )
    if not entities:
        entities = extract_entities(content)

    return ConsolidatedSynthesis(
        category=category,
        content=content,
        confidence=_clamp_int(parsed.get("confidence"), max(m.confidence for m in ordered), minimum=50),
        importance=_clamp_int(parsed.get("importance"), max(m.importance for m in ordered), minimum=20),
        decay_curve=decay,
        related_entities=entities,
    )
