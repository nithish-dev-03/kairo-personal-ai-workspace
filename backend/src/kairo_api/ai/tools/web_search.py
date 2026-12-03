from __future__ import annotations

import logging
import re
from html.parser import HTMLParser
from typing import Any
from urllib.parse import parse_qs, unquote, urlparse

import httpx

from kairo_api.ai.tools.location import ToolExecutionContext
from kairo_api.config import get_settings

logger = logging.getLogger("kairo_api.tools.web_search")

_WHITESPACE_RE = re.compile(r"\s+")
_HTML_TAG_RE = re.compile(r"<[^>]+>")


def _clean_text(raw: str) -> str:
    return _WHITESPACE_RE.sub(" ", raw).strip()


def _unwrap_ddg_url(href: str) -> str:
    cleaned = href.strip()
    if cleaned.startswith("//"):
        cleaned = f"https:{cleaned}"
    parsed = urlparse(cleaned)
    if "duckduckgo.com" in parsed.netloc and parsed.path.startswith("/l/"):
        target = parse_qs(parsed.query).get("uddg", [])
        if target:
            return unquote(target[0])
    return cleaned


class _DuckDuckGoHtmlParser(HTMLParser):
    """Extract titles, URLs, and snippets from DuckDuckGo HTML search results."""

    def __init__(self) -> None:
        super().__init__()
        self.results: list[dict[str, str]] = []
        self._capture: str | None = None
        self._buffer: list[str] = []
        self._current_title: str = ""
        self._current_url: str = ""

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        attr_map = dict(attrs)
        classes = set((attr_map.get("class") or "").split())
        if tag == "a" and "result__a" in classes:
            self._capture = "title"
            self._buffer = []
            self._current_title = ""
            self._current_url = _unwrap_ddg_url(attr_map.get("href") or "")
        elif "result__snippet" in classes:
            self._capture = "snippet"
            self._buffer = []
            if not self._current_url and attr_map.get("href"):
                self._current_url = _unwrap_ddg_url(attr_map["href"] or "")

    def handle_data(self, data: str) -> None:
        if self._capture is not None:
            self._buffer.append(data)

    def handle_endtag(self, tag: str) -> None:
        if self._capture == "title" and tag == "a":
            self._current_title = _clean_text("".join(self._buffer))
            self._capture = None
            self._buffer = []
        elif self._capture == "snippet" and tag in {"a", "div", "span"}:
            snippet = _clean_text("".join(self._buffer))
            self._capture = None
            self._buffer = []
            if (
                self._current_title
                and self._current_url
                and not self._current_url.startswith("https://duckduckgo.com/y.js")
            ):
                self.results.append(
                    {
                        "title": self._current_title,
                        "url": self._current_url,
                        "snippet": snippet,
                    }
                )
            self._current_title = ""
            self._current_url = ""


def _search_duckduckgo(query: str, max_results: int, region: str) -> list[dict[str, str]]:
    with httpx.Client(timeout=6.0, follow_redirects=True) as client:
        response = client.post(
            "https://html.duckduckgo.com/html/",
            data={"q": query, "kl": region},
            headers={
                "User-Agent": (
                    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
                    "(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
                )
            },
        )
        if response.status_code != 200:
            return []

    parser = _DuckDuckGoHtmlParser()
    parser.feed(response.text)
    parser.close()
    return parser.results[:max_results]


def _search_wikipedia(query: str, max_results: int) -> list[dict[str, str]]:
    with httpx.Client(timeout=5.0) as client:
        response = client.get(
            "https://en.wikipedia.org/w/api.php",
            params={
                "action": "query",
                "list": "search",
                "srsearch": query,
                "format": "json",
                "srlimit": max_results,
            },
            headers={"User-Agent": "KairoWorkspaceAssistant/1.0"},
        )
        if response.status_code != 200:
            return []
        payload = response.json()

    items = payload.get("query", {}).get("search", []) if isinstance(payload, dict) else []
    results: list[dict[str, str]] = []
    for item in items[:max_results]:
        if not isinstance(item, dict):
            continue
        title = str(item.get("title") or "").strip()
        if not title:
            continue
        raw_snippet = str(item.get("snippet") or "")
        snippet = _clean_text(_HTML_TAG_RE.sub("", unquote(raw_snippet)))
        slug = title.replace(" ", "_")
        results.append(
            {
                "title": title,
                "url": f"https://en.wikipedia.org/wiki/{slug}",
                "snippet": snippet,
            }
        )
    return results


def _format_results(query: str, results: list[dict[str, Any]]) -> str:
    if not results:
        return f"No web search results found for '{query}'."
    lines = [
        f"{item['rank']}. {item['title']} ({item['url']}) — {item['snippet']}"
        if item.get("snippet")
        else f"{item['rank']}. {item['title']} ({item['url']})"
        for item in results
    ]
    return "\n".join(lines)


def web_search(
    context: ToolExecutionContext,
    args: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Search the public web and return ranked page titles, URLs, and snippets."""
    del context
    parsed_args = args or {}
    query = str(parsed_args.get("query") or "").strip()
    if not query:
        return {
            "error": "A non-empty 'query' argument is required for web_search.",
            "results": [],
        }

    raw_max = parsed_args.get("max_results", 5)
    try:
        max_results = max(1, min(10, int(raw_max)))
    except (TypeError, ValueError):
        max_results = 5
    region = str(parsed_args.get("region") or "wt-wt").strip() or "wt-wt"

    if get_settings().environment == "test":
        stub_items = [
            {
                "rank": idx + 1,
                "title": f"{query} — Reference Guide {idx + 1}",
                "url": f"https://example.com/search?q={query.replace(' ', '+')}&r={idx + 1}",
                "snippet": f"Verified web search summary #{idx + 1} for '{query}'.",
            }
            for idx in range(min(max_results, 3))
        ]
        return {
            "query": query,
            "region": region,
            "total_results": len(stub_items),
            "source": "test_web_search_stub",
            "results": stub_items,
            "formatted": _format_results(query, stub_items),
        }

    source = "duckduckgo"
    raw_results: list[dict[str, str]] = []
    try:
        raw_results = _search_duckduckgo(query, max_results, region)
    except (httpx.HTTPError, ValueError, RuntimeError) as exc:
        logger.warning("DuckDuckGo search failed: %s", type(exc).__name__)

    if not raw_results:
        source = "wikipedia_fallback"
        try:
            raw_results = _search_wikipedia(query, max_results)
        except (httpx.HTTPError, ValueError, RuntimeError) as exc:
            logger.warning("Wikipedia fallback search failed: %s", type(exc).__name__)
            return {
                "error": "Unable to complete live web search right now.",
                "query": query,
                "results": [],
            }

    ranked = [
        {
            "rank": idx + 1,
            "title": item["title"],
            "url": item["url"],
            "snippet": item.get("snippet", ""),
        }
        for idx, item in enumerate(raw_results[:max_results])
    ]
    return {
        "query": query,
        "region": region,
        "total_results": len(ranked),
        "source": source,
        "results": ranked,
        "formatted": _format_results(query, ranked),
    }
