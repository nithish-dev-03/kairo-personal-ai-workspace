from __future__ import annotations

import ipaddress
import re
from dataclasses import dataclass, field
from typing import Any, Literal, Protocol
from urllib.parse import urlsplit, urlunsplit
from uuid import uuid4

from kairo_api.errors import AppError

SearchMode = Literal["automatic", "always", "manual"]
VALID_SEARCH_MODES: tuple[SearchMode, ...] = ("automatic", "always", "manual")

_CONTROL_CHARS_RE = re.compile(r"[\x00-\x08\x0b-\x1f\x7f]")
_WHITESPACE_RE = re.compile(r"\s+")

_BLOCKED_HOSTNAMES = frozenset(
    {
        "localhost",
        "localhost.localdomain",
        "metadata.google.internal",
        "metadata",
    }
)


class SearchProviderError(AppError):
    """Structured error raised by search providers with fallback recoverability flag."""

    def __init__(
        self,
        *,
        code: str,
        message: str,
        status_code: int = 502,
        recoverable: bool = True,
    ):
        super().__init__(code=code, message=message, status_code=status_code)
        self.recoverable = recoverable


def sanitize_web_text(text: str | None, max_len: int = 500) -> str:
    """Strip control bytes and normalize whitespace for external untrusted text."""
    if not text:
        return ""
    cleaned = _CONTROL_CHARS_RE.sub(" ", str(text))
    cleaned = _WHITESPACE_RE.sub(" ", cleaned).strip()
    if len(cleaned) > max_len:
        return cleaned[: max_len - 1].rstrip() + "…"
    return cleaned


def validate_safe_external_url(raw_url: str | None) -> str | None:
    """
    Validate external web citation URLs against scheme and SSRF host rules.

    Accepts only public http/https URLs without embedded credentials or
    loopback/private/link-local hosts.
    """
    if not raw_url:
        return None
    candidate = str(raw_url).strip()
    if not candidate or len(candidate) > 2048 or _CONTROL_CHARS_RE.search(candidate):
        return None

    try:
        parsed = urlsplit(candidate)
    except ValueError:
        return None

    scheme = parsed.scheme.lower()
    if scheme not in {"http", "https"}:
        return None
    if not parsed.netloc or parsed.username is not None or parsed.password is not None:
        return None

    hostname = (parsed.hostname or "").strip().lower().rstrip(".")
    if not hostname or hostname in _BLOCKED_HOSTNAMES:
        return None
    if hostname.endswith((".local", ".internal", ".localhost", ".arpa")):
        return None

    try:
        ip_addr = ipaddress.ip_address(hostname)
    except ValueError:
        # Require at least one dot for non-IP hostnames to block single-label internal services
        if "." not in hostname:
            return None
        host_part = hostname
    else:
        if (
            ip_addr.is_private
            or ip_addr.is_loopback
            or ip_addr.is_link_local
            or ip_addr.is_reserved
            or ip_addr.is_multicast
            or ip_addr.is_unspecified
        ):
            return None
        host_part = f"[{hostname}]" if isinstance(ip_addr, ipaddress.IPv6Address) else hostname

    try:
        port = parsed.port
    except ValueError:
        return None
    if port is not None and not (1 <= port <= 65535):
        return None

    port_suffix = f":{port}" if port else ""
    normalized_netloc = f"{host_part}{port_suffix}"
    return urlunsplit((scheme, normalized_netloc, parsed.path or "", parsed.query, parsed.fragment))


def extract_domain(url: str) -> str:
    """Extract a clean hostname for display from an already parsed/external URL."""
    try:
        host = (urlsplit(url).hostname or "").lower()
    except ValueError:
        return ""
    return host.removeprefix("www.")


def normalize_url_key(url: str) -> str:
    """Canonical comparison key used for deduplicating repeated citation URLs."""
    try:
        parsed = urlsplit(url)
    except ValueError:
        return url.strip().lower()
    scheme = parsed.scheme.lower()
    host = (parsed.hostname or "").lower()
    path = parsed.path or ""
    if path == "/":
        path = ""
    return urlunsplit((scheme, host, path, parsed.query, ""))


@dataclass(slots=True)
class WebCitation:
    """Structured web citation compatible with Kairo's persisted Message.citations schema."""

    id: str
    title: str
    url: str
    snippet: str | None = None
    source: str = "google_search"
    published_at: str | None = None
    citation_type: Literal["web"] = "web"
    domain: str | None = None
    confidence: float | None = None
    supported_segments: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        resolved_domain = self.domain or extract_domain(self.url)
        clean_title = sanitize_web_text(self.title, max_len=160) or resolved_domain or "Web source"
        clean_snippet = sanitize_web_text(self.snippet, max_len=360) or None
        return {
            "id": self.id,
            "label": clean_title,
            "source_type": "web",
            "location": resolved_domain or None,
            "confidence": round(self.confidence, 3) if self.confidence is not None else None,
            "title": clean_title,
            "url": self.url,
            "snippet": clean_snippet,
            "source": self.source,
            "published_at": self.published_at,
            "citation_type": "web",
            "domain": resolved_domain or None,
            "supported_segments": [
                sanitize_web_text(seg, max_len=240)
                for seg in self.supported_segments[:4]
                if sanitize_web_text(seg, max_len=240)
            ],
        }


def make_web_citation(
    *,
    title: str,
    url: str,
    snippet: str | None = None,
    source: str = "google_search",
    published_at: str | None = None,
    domain: str | None = None,
    confidence: float | None = None,
    supported_segments: list[str] | None = None,
) -> WebCitation | None:
    """Create a validated WebCitation or return None if URL validation fails."""
    safe_url = validate_safe_external_url(url)
    if safe_url is None:
        return None
    resolved_domain = domain or extract_domain(safe_url)
    clean_title = sanitize_web_text(title, max_len=160) or resolved_domain or "Web source"
    clean_snippet = sanitize_web_text(snippet, max_len=360) or None
    return WebCitation(
        id=f"web-{uuid4().hex[:10]}",
        title=clean_title,
        url=safe_url,
        snippet=clean_snippet,
        source=source,
        published_at=published_at,
        citation_type="web",
        domain=resolved_domain or None,
        confidence=confidence,
        supported_segments=list(supported_segments or []),
    )


def dedupe_web_citations(citations: list[WebCitation]) -> list[WebCitation]:
    """Deduplicate web citations by canonical URL while merging support metadata."""
    by_key: dict[str, WebCitation] = {}
    for citation in citations:
        key = normalize_url_key(citation.url)
        existing = by_key.get(key)
        if existing is None:
            by_key[key] = citation
            continue

        if not existing.snippet and citation.snippet:
            existing.snippet = citation.snippet
        if citation.confidence is not None and (
            existing.confidence is None or citation.confidence > existing.confidence
        ):
            existing.confidence = citation.confidence
        for segment in citation.supported_segments:
            if segment and segment not in existing.supported_segments:
                existing.supported_segments.append(segment)
    return list(by_key.values())


def merge_citation_dicts(
    *groups: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Combine memory, document, and web citations cleanly with URL deduplication for web items."""
    merged: list[dict[str, Any]] = []
    seen_ids: set[str] = set()
    seen_web_urls: set[str] = set()

    for group in groups:
        for item in group:
            source_type = item.get("citation_type") or item.get("source_type")
            if source_type == "web" and item.get("url"):
                safe_url = validate_safe_external_url(str(item["url"]))
                if safe_url is None:
                    continue
                key = normalize_url_key(safe_url)
                if key in seen_web_urls:
                    continue
                seen_web_urls.add(key)
                merged.append({**item, "url": safe_url})
                continue

            cit_id = str(item.get("id") or "")
            if cit_id and cit_id in seen_ids:
                continue
            if cit_id:
                seen_ids.add(cit_id)
            merged.append(item)

    return merged


@dataclass(slots=True)
class SearchResultItem:
    title: str
    url: str
    snippet: str = ""
    source: str = "google_search"
    published_at: str | None = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "title": sanitize_web_text(self.title, max_len=160),
            "url": self.url,
            "snippet": sanitize_web_text(self.snippet, max_len=360),
            "source": self.source,
            "published_at": self.published_at,
        }


@dataclass(slots=True)
class SearchResponse:
    provider_used: str
    queries: list[str] = field(default_factory=list)
    answer_text: str | None = None
    results: list[SearchResultItem] = field(default_factory=list)
    citations: list[WebCitation] = field(default_factory=list)
    grounding_used: bool = False
    fallback_used: bool = False
    error: str | None = None
    input_tokens: int = 0
    output_tokens: int = 0
    search_suggestions_html: str | None = None

    def to_tool_payload(self, query: str) -> dict[str, Any]:
        """Serialize SearchResponse into concise untrusted tool output for LLM consumption."""
        payload_results = [
            {"rank": idx + 1, **item.to_dict()}
            for idx, item in enumerate(self.results)
        ]
        if not payload_results and self.citations:
            payload_results = [
                {
                    "rank": idx + 1,
                    "title": c.title,
                    "url": c.url,
                    "snippet": c.snippet or (c.supported_segments[0] if c.supported_segments else ""),
                    "source": c.source,
                }
                for idx, c in enumerate(self.citations)
            ]

        lines: list[str] = []
        if self.answer_text:
            lines.append(sanitize_web_text(self.answer_text, max_len=1_200))
        for item in payload_results[:8]:
            snippet = f" — {item['snippet']}" if item.get("snippet") else ""
            lines.append(f"{item['rank']}. {item['title']} ({item['url']}){snippet}")

        return {
            "query": query,
            "provider": self.provider_used,
            "grounding_used": self.grounding_used,
            "fallback_used": self.fallback_used,
            "search_queries": self.queries,
            "total_results": len(payload_results),
            "results": payload_results,
            "citations": [c.to_dict() for c in self.citations],
            "formatted": "\n".join(lines) if lines else f"No web results found for '{query}'.",
        }


class SearchProvider(Protocol):
    def search(
        self,
        *,
        query: str,
        model: str = "",
        max_results: int = 5,
        region: str = "wt-wt",
    ) -> SearchResponse:
        """Execute a web search and return normalized results and citations."""
        ...
