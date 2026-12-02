from __future__ import annotations

import json
import re
from dataclasses import dataclass, field

from kairo_api.ai.providers.base import ChatProvider
from kairo_api.ai.providers.fake import FakeChatProvider

_VALID_CATEGORIES = frozenset(
    {"semantic", "episodic", "procedural", "preferences", "working"}
)
_VALID_DECAYS = frozenset({"persistent", "logarithmic", "exponential"})

_ENTITY_STOPWORDS = frozenset(
    {
        "Always",
        "Because",
        "During",
        "Every",
        "First",
        "From",
        "However",
        "Instead",
        "Keep",
        "Memory",
        "Never",
        "Note",
        "Notes",
        "Please",
        "Remember",
        "Since",
        "That",
        "Their",
        "There",
        "These",
        "They",
        "This",
        "User",
        "Using",
        "When",
        "Where",
        "Which",
        "While",
        "With",
        "Your",
    }
)

_TECH_KEYWORDS = (
    "python",
    "fastapi",
    "typescript",
    "react",
    "vite",
    "postgresql",
    "pgvector",
    "gemini",
    "sqlalchemy",
    "docker",
    "rag",
    "tts",
    "api",
    "sql",
)


@dataclass(slots=True)
class ExtractedMemoryCandidate:
    category: str
    content: str
    confidence: int = 90
    importance: int = 80
    decay_curve: str = "logarithmic"
    related_entities: list[str] = field(default_factory=list)
    source_snippet: str = ""


def extract_entities(text: str, *, limit: int = 5) -> list[str]:
    """Extract clean named entities / key domain concepts for graph links."""
    entities: list[str] = []
    seen: set[str] = set()

    # Capitalized multi-word phrases and proper nouns
    for match in re.findall(r"\b[A-Z][a-zA-Z0-9+#.-]*(?:\s+[A-Z][a-zA-Z0-9+#.-]*){0,2}\b", text):
        candidate = match.strip()
        if (
            len(candidate) < 2
            or candidate in _ENTITY_STOPWORDS
            or candidate.lower() in seen
        ):
            continue
        seen.add(candidate.lower())
        entities.append(candidate)
        if len(entities) >= limit:
            return entities

    low = text.lower()
    for keyword in _TECH_KEYWORDS:
        if re.search(rf"\b{re.escape(keyword)}\b", low) and keyword not in seen:
            seen.add(keyword)
            entities.append(keyword.upper() if len(keyword) <= 3 else keyword.title())
            if len(entities) >= limit:
                break

    return entities


def _clamp_score(value: object, default: int) -> int:
    if isinstance(value, (int, float)):
        return max(0, min(100, round(value)))
    return default


def _extract_json_array(raw_text: str) -> list[dict]:
    cleaned = raw_text.strip()
    fence_match = re.search(r"```(?:json)?\s*([\s\S]*?)```", cleaned, re.IGNORECASE)
    if fence_match:
        cleaned = fence_match.group(1).strip()

    bracket_start = cleaned.find("[")
    bracket_end = cleaned.rfind("]")
    if bracket_start != -1 and bracket_end != -1 and bracket_end > bracket_start:
        cleaned = cleaned[bracket_start : bracket_end + 1]

    parsed = json.loads(cleaned)
    if isinstance(parsed, dict) and isinstance(parsed.get("memories"), list):
        parsed = parsed["memories"]
    if not isinstance(parsed, list):
        return []
    return [item for item in parsed if isinstance(item, dict)]


def _fake_extract(text: str) -> list[ExtractedMemoryCandidate]:
    lines = [
        line.strip(" -*\t")
        for line in re.split(r"[\n.!?]+", text)
        if len(line.strip(" -*\t")) >= 12
    ]
    if not lines:
        trimmed = text.strip()
        lines = [trimmed] if trimmed else []

    candidates: list[ExtractedMemoryCandidate] = []
    for line in lines[:4]:
        # Strip transcript role prefixes like "user:" or "assistant:"
        clean = re.sub(r"^(?:user|assistant|system)\s*:\s*", "", line, flags=re.IGNORECASE).strip()
        if len(clean) < 8:
            continue
        low = clean.lower()
        if any(w in low for w in ("prefer", "favorite", "always use", "like to use")):
            category = "preferences"
        elif any(w in low for w in ("step", "workflow", "how to", "procedure", "always ")):
            category = "procedural"
        elif any(w in low for w in ("today", "yesterday", "meeting", "deployed", "session")):
            category = "episodic"
        else:
            category = "semantic"
        candidates.append(
            ExtractedMemoryCandidate(
                category=category,
                content=clean,
                confidence=90,
                importance=82,
                decay_curve="persistent" if category == "preferences" else "logarithmic",
                related_entities=extract_entities(clean),
                source_snippet=clean[:240],
            )
        )
    return candidates


def extract_memories_with_ai(
    *,
    provider: ChatProvider,
    model: str,
    text: str,
) -> list[ExtractedMemoryCandidate]:
    """Use the configured AI provider to distill structured long-term memories."""
    clean_input = text.strip()
    if not clean_input:
        return []

    if isinstance(provider, FakeChatProvider):
        return _fake_extract(clean_input)

    system_prompt = (
        "You extract durable, reusable user memories for a personal AI workspace.\n"
        "Return ONLY a JSON array (no prose) of at most 5 distinct memory objects with keys:\n"
        '- "category": one of "semantic", "episodic", "procedural", "preferences", "working"\n'
        '- "content": concise standalone fact, preference, rule, or experience written cleanly\n'
        '- "confidence": integer 60-100\n'
        '- "importance": integer 40-100\n'
        '- "decay_curve": one of "persistent", "logarithmic", "exponential"\n'
        '- "related_entities": array of 1-5 short entity/topic strings\n'
        "Skip greetings, small talk, or transient filler. Return [] if nothing memorable exists."
    )

    generated = provider.generate(
        model=model,
        messages=[
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": f"Extract memories from:\n\n{clean_input[:16_000]}"},
        ],
    )

    try:
        items = _extract_json_array(generated.content)
    except (json.JSONDecodeError, TypeError, ValueError):
        return []

    results: list[ExtractedMemoryCandidate] = []
    for raw in items[:5]:
        content = str(raw.get("content") or "").strip()
        if not content:
            continue
        category = str(raw.get("category") or "semantic").strip().lower()
        if category not in _VALID_CATEGORIES:
            category = "semantic"
        decay_curve = str(raw.get("decay_curve") or "logarithmic").strip().lower()
        if decay_curve not in _VALID_DECAYS:
            decay_curve = "logarithmic"

        raw_entities = raw.get("related_entities")
        if isinstance(raw_entities, list):
            entities = [
                str(e).strip()
                for e in raw_entities
                if str(e).strip()
            ][:5]
        else:
            entities = []
        if not entities:
            entities = extract_entities(content)

        results.append(
            ExtractedMemoryCandidate(
                category=category,
                content=content,
                confidence=_clamp_score(raw.get("confidence"), 90),
                importance=_clamp_score(raw.get("importance"), 80),
                decay_curve=decay_curve,
                related_entities=entities,
                source_snippet=clean_input[:240],
            )
        )

    return results
