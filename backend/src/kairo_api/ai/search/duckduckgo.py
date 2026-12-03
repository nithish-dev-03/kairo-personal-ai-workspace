from __future__ import annotations

from kairo_api.ai.search.base import (
    SearchProviderError,
    SearchResponse,
    SearchResultItem,
    dedupe_web_citations,
    make_web_citation,
)
from kairo_api.ai.tools.location import ToolExecutionContext
from kairo_api.ai.tools.web_search import web_search


class DuckDuckGoSearchProvider:
    """Fallback web search adapter delegating to Kairo's DuckDuckGo/Wikipedia tool."""

    def search(
        self,
        *,
        query: str,
        model: str = "",
        max_results: int = 5,
        region: str = "wt-wt",
        context: ToolExecutionContext | None = None,
    ) -> SearchResponse:
        del model
        clean_query = query.strip()
        if not clean_query:
            raise SearchProviderError(
                code="INVALID_REQUEST",
                message="Search query cannot be empty.",
                status_code=400,
                recoverable=False,
            )

        ctx = context or ToolExecutionContext(workspace_id="search", user_id="search")
        raw = web_search(
            ctx,
            {"query": clean_query, "max_results": max_results, "region": region},
        )
        if raw.get("error") and not raw.get("results"):
            raise SearchProviderError(
                code="SEARCH_UNAVAILABLE",
                message=str(raw["error"]),
                status_code=502,
                recoverable=True,
            )

        source = str(raw.get("source") or "duckduckgo")
        items: list[SearchResultItem] = []
        citations = []
        for entry in raw.get("results", []):
            if not isinstance(entry, dict):
                continue
            title = str(entry.get("title") or "").strip()
            url = str(entry.get("url") or "").strip()
            snippet = str(entry.get("snippet") or "").strip()
            cit = make_web_citation(
                title=title or url,
                url=url,
                snippet=snippet or None,
                source=source,
            )
            if cit is None:
                continue
            citations.append(cit)
            items.append(
                SearchResultItem(
                    title=cit.title,
                    url=cit.url,
                    snippet=cit.snippet or "",
                    source=source,
                )
            )

        deduped = dedupe_web_citations(citations)
        return SearchResponse(
            provider_used=source,
            queries=[clean_query],
            results=items,
            citations=deduped,
            grounding_used=False,
            fallback_used=False,
        )
