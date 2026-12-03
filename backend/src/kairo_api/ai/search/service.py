from __future__ import annotations

import logging

from kairo_api.ai.search.base import SearchProviderError, SearchResponse
from kairo_api.ai.search.duckduckgo import DuckDuckGoSearchProvider
from kairo_api.ai.search.google_grounding import GoogleSearchGroundingProvider
from kairo_api.ai.tools.location import ToolExecutionContext

logger = logging.getLogger("kairo_api.ai.search.service")


class SearchService:
    """
    Coordinates web search across Google Search grounding (primary) and
    DuckDuckGo/Wikipedia search (recoverable fallback).
    """

    def __init__(
        self,
        *,
        google_provider: GoogleSearchGroundingProvider | None = None,
        duckduckgo_provider: DuckDuckGoSearchProvider | None = None,
        fallback_enabled: bool = True,
    ):
        self.google_provider = google_provider
        self.duckduckgo_provider = duckduckgo_provider or DuckDuckGoSearchProvider()
        self.fallback_enabled = fallback_enabled

    def search(
        self,
        *,
        query: str,
        model: str = "gemini-2.5-flash",
        max_results: int = 5,
        region: str = "wt-wt",
        context: ToolExecutionContext | None = None,
    ) -> SearchResponse:
        clean_query = query.strip()
        if not clean_query:
            raise SearchProviderError(
                code="INVALID_REQUEST",
                message="A non-empty 'query' argument is required for web search.",
                status_code=400,
                recoverable=False,
            )

        if self.google_provider is not None:
            try:
                return self.google_provider.search(
                    query=clean_query,
                    model=model,
                    max_results=max_results,
                    region=region,
                )
            except SearchProviderError as exc:
                if not exc.recoverable or not self.fallback_enabled:
                    raise
                logger.info(
                    "Falling back to DuckDuckGo after recoverable Google Search failure: %s",
                    exc.code,
                )

        fallback_response = self.duckduckgo_provider.search(
            query=clean_query,
            model=model,
            max_results=max_results,
            region=region,
            context=context,
        )
        fallback_response.fallback_used = self.google_provider is not None
        return fallback_response
