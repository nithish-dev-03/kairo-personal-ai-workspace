import json
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from kairo_api.ai.providers.gemini import GeminiChatProvider
from kairo_api.ai.search import (
    GoogleSearchGroundingProvider,
    SearchProviderError,
    SearchService,
    clear_grounding_capability_cache,
    extract_grounding_metadata,
    is_grounding_supported_model,
    supports_combined_function_calling,
    validate_safe_external_url,
)
from kairo_api.ai.tools.registry import get_tool_spec
from kairo_api.errors import AppError
from tests.conftest import auth_headers, register_and_login


def _make_mock_sdk_response(
    *,
    text: str = "Grounded answer.",
    queries: list[str] | None = None,
    chunks: list[tuple[str, str]] | None = None,
    supports: list[tuple[str, list[int], list[float]]] | None = None,
    include_metadata: bool = True,
):
    grounding_metadata = None
    if include_metadata:
        chunk_objs = [
            SimpleNamespace(web=SimpleNamespace(uri=uri, title=title, domain=None))
            for title, uri in (chunks or [])
        ]
        support_objs = [
            SimpleNamespace(
                segment=SimpleNamespace(text=seg_text, start_index=0, end_index=len(seg_text)),
                grounding_chunk_indices=indices,
                confidence_scores=scores,
            )
            for seg_text, indices, scores in (supports or [])
        ]
        grounding_metadata = SimpleNamespace(
            web_search_queries=queries or [],
            grounding_chunks=chunk_objs,
            grounding_supports=support_objs,
            search_entry_point=SimpleNamespace(rendered_content="<div>Search</div>"),
        )
    candidate = SimpleNamespace(
        content=SimpleNamespace(parts=[SimpleNamespace(text=text, thought=False, function_call=None)]),
        grounding_metadata=grounding_metadata,
    )
    return SimpleNamespace(
        text=text,
        candidates=[candidate],
        usage_metadata=SimpleNamespace(prompt_token_count=24, candidates_token_count=18),
    )


def _mock_client_factory(generate_fn=None, stream_fn=None):
    def factory(api_key: str, timeout_ms: int):
        del api_key, timeout_ms
        return SimpleNamespace(
            models=SimpleNamespace(
                generate_content=generate_fn,
                generate_content_stream=stream_fn,
            )
        )

    return factory


def test_url_validation_and_model_capabilities() -> None:
    assert validate_safe_external_url("https://docs.python.org/3/library/") == "https://docs.python.org/3/library/"
    assert validate_safe_external_url("javascript:alert(1)") is None
    assert validate_safe_external_url("file:///etc/passwd") is None
    assert validate_safe_external_url("http://localhost:8000/secret") is None
    assert validate_safe_external_url("http://127.0.0.1/admin") is None
    assert validate_safe_external_url("http://169.254.169.254/latest/meta-data/") is None
    assert validate_safe_external_url("https://user:pass@example.com/") is None

    assert is_grounding_supported_model("gemini-2.5-flash") is True
    assert is_grounding_supported_model("gemini-3.5-flash-lite") is True
    assert is_grounding_supported_model("gemini-4-hydrogen") is True
    assert is_grounding_supported_model("gemini-2.5-flash-preview-tts") is False
    assert is_grounding_supported_model("gemini-embedding-001") is False
    assert is_grounding_supported_model("gemma-2-9b-it") is False
    assert is_grounding_supported_model("test-model") is False

    assert supports_combined_function_calling("gemini-2.5-flash") is False
    assert supports_combined_function_calling("gemini-3.5-flash-lite") is True
    assert supports_combined_function_calling("gemini-4-hydrogen") is True


def test_google_grounding_metadata_extraction_and_deduplication() -> None:
    response = _make_mock_sdk_response(
        text="FastAPI 0.115 introduced Pydantic v2 improvements.",
        queries=["FastAPI latest release", "FastAPI Pydantic v2"],
        chunks=[
            ("FastAPI Docs", "https://fastapi.tiangolo.com/"),
            ("FastAPI Duplicate", "https://fastapi.tiangolo.com"),
            ("Bad SSRF", "http://127.0.0.1:8080/internal"),
            ("Bad Scheme", "javascript:alert(1)"),
            ("Real Python", "https://realpython.com/fastapi-python-web-apis/"),
        ],
        supports=[
            ("FastAPI supports Python type hints.", [0], [0.92]),
            ("Duplicate adds extra segment.", [1, 4], [0.88, 0.81]),
        ],
    )
    extracted = extract_grounding_metadata(response)
    assert extracted.queries == ["FastAPI latest release", "FastAPI Pydantic v2"]
    assert len(extracted.citations) == 2
    assert extracted.citations[0].url == "https://fastapi.tiangolo.com/"
    assert extracted.citations[0].title == "FastAPI Docs"
    assert len(extracted.citations[0].supported_segments) == 2
    assert extracted.citations[1].url == "https://realpython.com/fastapi-python-web-apis/"


def test_google_grounding_provider_success_missing_metadata_and_failures() -> None:
    ok_resp = _make_mock_sdk_response(
        text="Gemini 3.5 Flash supports Search grounding.",
        queries=["Gemini 3.5 Flash search grounding"],
        chunks=[("ai.google.dev", "https://ai.google.dev/gemini-api/docs/google-search")],
        supports=[("Supports search grounding.", [0], [0.95])],
    )
    provider = GoogleSearchGroundingProvider(
        api_key="AIzaFakeKey123",
        client_factory=_mock_client_factory(generate_fn=lambda **_kw: ok_resp),
    )
    result = provider.search(query="Gemini search grounding", model="gemini-2.5-flash")
    assert result.provider_used == "google_search"
    assert result.grounding_used is True
    assert len(result.citations) == 1
    assert result.citations[0].url == "https://ai.google.dev/gemini-api/docs/google-search"

    # Missing grounding metadata returns cleanly without fabricating URLs
    no_meta_resp = _make_mock_sdk_response(text="2 + 2 is 4.", include_metadata=False)
    no_meta_provider = GoogleSearchGroundingProvider(
        api_key="AIzaFakeKey123",
        client_factory=_mock_client_factory(generate_fn=lambda **_kw: no_meta_resp),
    )
    no_meta = no_meta_provider.search(query="2 plus 2", model="gemini-2.5-flash")
    assert no_meta.grounding_used is False
    assert no_meta.citations == []

    # Unsupported model
    with pytest.raises(SearchProviderError) as exc_unsupported:
        provider.search(query="latest news", model="gemma-2-9b-it")
    assert exc_unsupported.value.code == "UNSUPPORTED_GROUNDING_MODEL"

    # API timeout
    timeout_provider = GoogleSearchGroundingProvider(
        api_key="AIzaFakeKey123",
        client_factory=_mock_client_factory(
            generate_fn=lambda **_kw: (_ for _ in ()).throw(TimeoutError("Request timed out"))
        ),
    )
    with pytest.raises(SearchProviderError) as exc_timeout:
        timeout_provider.search(query="latest news", model="gemini-2.5-flash")
    assert exc_timeout.value.code == "GEMINI_TIMEOUT"
    assert exc_timeout.value.recoverable is True

    # Quota error (429)
    quota_err = RuntimeError("429 RESOURCE_EXHAUSTED quota exceeded")
    quota_provider = GoogleSearchGroundingProvider(
        api_key="AIzaFakeKey123",
        client_factory=_mock_client_factory(
            generate_fn=lambda **_kw: (_ for _ in ()).throw(quota_err)
        ),
    )
    with pytest.raises(SearchProviderError) as exc_quota:
        quota_provider.search(query="latest news", model="gemini-2.5-flash")
    assert exc_quota.value.code == "GEMINI_RATE_LIMITED"
    assert exc_quota.value.recoverable is True

    # Invalid API credentials (non-recoverable!)
    auth_provider = GoogleSearchGroundingProvider(
        api_key="AIzaBadKey",
        client_factory=_mock_client_factory(
            generate_fn=lambda **_kw: (_ for _ in ()).throw(RuntimeError("401 API key invalid"))
        ),
    )
    with pytest.raises(SearchProviderError) as exc_auth:
        auth_provider.search(query="latest news", model="gemini-2.5-flash")
    assert exc_auth.value.code == "INVALID_PROVIDER_KEY"
    assert exc_auth.value.recoverable is False

    # Malformed provider response
    malformed_provider = GoogleSearchGroundingProvider(
        api_key="AIzaFakeKey123",
        client_factory=_mock_client_factory(generate_fn=lambda **_kw: SimpleNamespace()),
    )
    with pytest.raises(SearchProviderError) as exc_malformed:
        malformed_provider.search(query="latest news", model="gemini-2.5-flash")
    assert exc_malformed.value.code == "SEARCH_MALFORMED_RESPONSE"
    assert exc_malformed.value.recoverable is True


def test_search_service_duckduckgo_fallback_and_non_recoverable_guards() -> None:
    # 1. Recoverable timeout falls back to DuckDuckGo cleanly when fallback_enabled=True
    timeout_google = GoogleSearchGroundingProvider(
        api_key="AIzaFakeKey123",
        client_factory=_mock_client_factory(
            generate_fn=lambda **_kw: (_ for _ in ()).throw(TimeoutError("deadline exceeded"))
        ),
    )
    service = SearchService(google_provider=timeout_google, fallback_enabled=True)
    res = service.search(query="Python FastAPI", model="gemini-2.5-flash", max_results=2)
    assert res.fallback_used is True
    assert res.provider_used == "test_web_search_stub"
    assert len(res.citations) == 2

    # 2. Fallback disabled propagates recoverable error instead of falling back
    disabled_service = SearchService(google_provider=timeout_google, fallback_enabled=False)
    with pytest.raises(SearchProviderError) as exc_no_fb:
        disabled_service.search(query="Python FastAPI", model="gemini-2.5-flash")
    assert exc_no_fb.value.code == "GEMINI_TIMEOUT"

    # 3. Auth failure MUST NOT silently fall back even when fallback_enabled=True
    auth_google = GoogleSearchGroundingProvider(
        api_key="AIzaInvalid",
        client_factory=_mock_client_factory(
            generate_fn=lambda **_kw: (_ for _ in ()).throw(RuntimeError("403 PERMISSION_DENIED api key"))
        ),
    )
    auth_service = SearchService(google_provider=auth_google, fallback_enabled=True)
    with pytest.raises(SearchProviderError) as exc_auth:
        auth_service.search(query="Python FastAPI", model="gemini-2.5-flash")
    assert exc_auth.value.code == "INVALID_PROVIDER_KEY"

    # 4. Both providers failing
    class _FailingDdg:
        def search(self, **_kw):
            raise SearchProviderError(
                code="SEARCH_UNAVAILABLE",
                message="DuckDuckGo unreachable",
                status_code=502,
                recoverable=True,
            )

    both_fail = SearchService(
        google_provider=timeout_google,
        duckduckgo_provider=_FailingDdg(),  # type: ignore[arg-type]
        fallback_enabled=True,
    )
    with pytest.raises(SearchProviderError) as exc_both:
        both_fail.search(query="Python FastAPI", model="gemini-2.5-flash")
    assert exc_both.value.code == "SEARCH_UNAVAILABLE"


def test_gemini_chat_provider_native_grounding_streaming_and_safe_2x_orchestration(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    recorded_tool_configs: list[list] = []

    def fake_stream(*, model, contents, config):
        del model, contents
        recorded_tool_configs.append(list(config.tools or []))
        yield _make_mock_sdk_response(
            text="LangGraph ",
            queries=["Python FastAPI updates"],
            chunks=[("fastapi.tiangolo.com", "https://fastapi.tiangolo.com/")],
            supports=[("FastAPI docs.", [0], [0.91])],
        )
        yield _make_mock_sdk_response(
            text="is modular.",
            queries=[],
            chunks=[],
            supports=[],
        )

    provider = GeminiChatProvider(api_key="AIzaFakeKey123")
    monkeypatch.setattr(
        provider,
        "_create_genai_client",
        lambda: SimpleNamespace(models=SimpleNamespace(generate_content_stream=fake_stream)),
    )

    web_spec = get_tool_spec("web_search")
    weather_spec = get_tool_spec("get_current_weather")
    assert web_spec is not None and weather_spec is not None

    # 1. Native Google Search grounding streaming when only web_search is active on 2.5 Flash
    chunks = list(
        provider.stream(
            model="gemini-2.5-flash",
            messages=[{"role": "user", "content": "What changed in FastAPI recently?"}],
            tools=[web_spec],
            search_mode="automatic",
        )
    )
    assert len(recorded_tool_configs[0]) == 1
    assert recorded_tool_configs[0][0].google_search is not None
    assert "".join(c.delta for c in chunks) == "LangGraph is modular."
    cit_chunks = [c.citations for c in chunks if c.citations]
    assert len(cit_chunks) >= 1
    assert cit_chunks[-1][0]["url"] == "https://fastapi.tiangolo.com/"
    assert cit_chunks[-1][0]["source_type"] == "web"

    # 2. Safe 2.x orchestration: when weather + web_search are both enabled on Gemini 2.5,
    # NEVER mix native google_search + function_declarations in the same Tool list; expose web_search function instead
    recorded_tool_configs.clear()
    list(
        provider.stream(
            model="gemini-2.5-flash",
            messages=[{"role": "user", "content": "Compare weather and news"}],
            tools=[web_spec, weather_spec],
            tool_executor=lambda *_a, **_kw: SimpleNamespace(
                id="tc-1",
                tool_name="web_search",
                arguments_summary="q",
                duration_ms=1,
                result={},
                to_dict=lambda: {"id": "tc-1", "tool_name": "web_search", "arguments_summary": "q", "duration_ms": 1},
            ),
            search_mode="automatic",
        )
    )
    assert all(t.google_search is None for t in recorded_tool_configs[0])
    assert any(t.function_declarations for t in recorded_tool_configs[0])

    # 3. Gemini 3.5+ combines google_search + custom function_declarations natively
    recorded_tool_configs.clear()
    list(
        provider.stream(
            model="gemini-3.5-flash-lite",
            messages=[{"role": "user", "content": "Check news and weather"}],
            tools=[web_spec, weather_spec],
            tool_executor=lambda *_a, **_kw: SimpleNamespace(
                id="tc-1",
                tool_name="web_search",
                arguments_summary="q",
                duration_ms=1,
                result={},
                to_dict=lambda: {"id": "tc-1", "tool_name": "web_search", "arguments_summary": "q", "duration_ms": 1},
            ),
            search_mode="automatic",
        )
    )
    assert any(t.google_search is not None for t in recorded_tool_configs[0])
    assert any(t.function_declarations is not None for t in recorded_tool_configs[0])


def test_chat_search_modes_persistence_streaming_and_user_isolation(client: TestClient) -> None:
    alice = register_and_login(client, email="alice-searchmodes@example.com")
    bob = register_and_login(client, email="bob-searchmodes@example.com")

    # Invalid search_mode rejected cleanly
    bad_cfg = client.patch(
        "/api/v1/tools/web_search",
        headers=auth_headers(alice["access_token"]),
        json={"config": {"search_mode": "invalid_mode"}},
    )
    assert bad_cfg.status_code == 400

    # Alice sets manual mode; Bob stays default automatic
    assert (
        client.patch(
            "/api/v1/tools/web_search",
            headers=auth_headers(alice["access_token"]),
            json={"config": {"search_mode": "manual", "fallback_enabled": False}},
        ).status_code
        == 200
    )
    bob_tools = client.get("/api/v1/tools", headers=auth_headers(bob["access_token"])).json()
    bob_ws = next(t for t in bob_tools if t["id"] == "web_search")
    assert bob_ws["config"]["search_mode"] == "automatic"
    assert bob_ws["config"]["fallback_enabled"] is True

    conv_res = client.post(
        "/api/v1/conversations",
        headers=auth_headers(alice["access_token"]),
        json={"title": "Search modes thread", "model": "test-model"},
    )
    conv_id = conv_res.json()["id"]

    # 1. Manual mode without force/trigger -> no web search on regular chat
    manual_off = client.post(
        "/api/v1/chat",
        headers=auth_headers(alice["access_token"]),
        json={"conversation_id": conv_id, "message": "Tell me about FastAPI", "model": "test-model"},
    )
    assert manual_off.status_code == 200
    assert manual_off.json()["tool_calls"] == []
    assert manual_off.json()["citations"] == []

    # 2. Manual mode WITH force_web_search=True -> executes web_search & persists web citations
    manual_forced = client.post(
        "/api/v1/chat",
        headers=auth_headers(alice["access_token"]),
        json={
            "conversation_id": conv_id,
            "message": "FastAPI async routes",
            "model": "test-model",
            "force_web_search": True,
        },
    )
    assert manual_forced.status_code == 200
    forced_body = manual_forced.json()
    assert len(forced_body["tool_calls"]) == 1
    assert forced_body["tool_calls"][0]["tool_name"] == "web_search"
    assert len(forced_body["citations"]) >= 1
    assert forced_body["citations"][0]["source_type"] == "web"
    assert forced_body["citations"][0]["url"].startswith("https://")

    # 3. Always mode -> searches every prompt via SSE streaming and emits 'citations' event
    assert (
        client.patch(
            "/api/v1/tools/web_search",
            headers=auth_headers(alice["access_token"]),
            json={"config": {"search_mode": "always", "fallback_enabled": True}},
        ).status_code
        == 200
    )
    with client.stream(
        "POST",
        "/api/v1/chat/stream",
        headers=auth_headers(alice["access_token"]),
        json={
            "conversation_id": conv_id,
            "message": "Explain PostgreSQL indexes",
            "model": "test-model",
        },
    ) as stream_res:
        assert stream_res.status_code == 200
        events = [
            json.loads(line.removeprefix("data: ").strip())
            for line in stream_res.iter_lines()
            if line.startswith("data: ")
        ]

    citation_events = [e for e in events if e["type"] == "citations"]
    done_events = [e for e in events if e["type"] == "done"]
    assert len(citation_events) >= 1
    assert any(c["source_type"] == "web" for c in citation_events[-1]["citations"])
    assert len(done_events) == 1
    assert any(c["source_type"] == "web" for c in done_events[0]["citations"])

    # 4. Disabled web_search overrides even always mode -> zero web searches
    disabled_res = client.post(
        "/api/v1/chat",
        headers=auth_headers(alice["access_token"]),
        json={
            "conversation_id": conv_id,
            "message": "Explain PostgreSQL indexes",
            "model": "test-model",
            "enabled_tools": [],
        },
    )
    assert disabled_res.status_code == 200
    assert disabled_res.json()["tool_calls"] == []
    assert disabled_res.json()["citations"] == []

    # 5. Reload conversation verifies persisted web citations on messages
    detail = client.get(
        f"/api/v1/conversations/{conv_id}",
        headers=auth_headers(alice["access_token"]),
    )
    assert detail.status_code == 200
    assistant_msgs = [m for m in detail.json()["messages"] if m["role"] == "assistant"]
    assert len(assistant_msgs[1]["citations"]) >= 1
    assert assistant_msgs[1]["citations"][0]["url"].startswith("https://")


def test_validate_safe_external_url_malformed_ports_and_ipv6() -> None:
    assert validate_safe_external_url("https://example.com:8443/docs?a=1") == "https://example.com:8443/docs?a=1"
    assert validate_safe_external_url("https://example.com:abc/path") is None
    assert validate_safe_external_url("https://example.com:99999/path") is None
    assert validate_safe_external_url("https://example.com:-1/path") is None
    assert validate_safe_external_url("https://example.com:0/path") is None
    assert validate_safe_external_url("http://[::1]:8000/local") is None
    assert validate_safe_external_url("https://[2001:4860:4860::8888]:8443/dns") == "https://[2001:4860:4860::8888]:8443/dns"


def test_model_capability_cache_learns_from_authoritative_api_errors() -> None:
    clear_grounding_capability_cache()
    experimental_model = "gemini-3.5-custom-no-search"
    try:
        # Prefix heuristic starts optimistic
        assert is_grounding_supported_model(experimental_model) is True

        google_calls = 0

        def _reject_grounding(**_kw):
            nonlocal google_calls
            google_calls += 1
            err = RuntimeError("400 INVALID_ARGUMENT: google_search grounding is not supported for this model")
            err.status_code = 400  # type: ignore[attr-defined]
            raise err

        google_provider = GoogleSearchGroundingProvider(
            api_key="AIzaFakeKey123",
            client_factory=_mock_client_factory(generate_fn=_reject_grounding),
        )
        ddg_provider = SimpleNamespace(
            search=lambda **_kw: SimpleNamespace(
                provider_used="duckduckgo",
                queries=["test"],
                answer_text="DuckDuckGo result",
                results=[],
                citations=[],
                grounding_used=False,
                fallback_used=True,
                to_tool_payload=lambda q: {"query": q, "formatted": "DDG"},
            )
        )
        service = SearchService(
            google_provider=google_provider,
            duckduckgo_provider=ddg_provider,  # type: ignore[arg-type]
            fallback_enabled=True,
        )

        # First call learns from API rejection and falls back
        res1 = service.search(query="test query", model=experimental_model)
        assert res1.provider_used == "duckduckgo"
        assert google_calls == 1
        assert is_grounding_supported_model(experimental_model) is False

        # Second call uses cached API capability directly without retrying Google grounding
        res2 = service.search(query="test query 2", model=experimental_model)
        assert res2.provider_used == "duckduckgo"
        assert google_calls == 1
    finally:
        clear_grounding_capability_cache()


def test_enforced_manual_and_always_search_modes_require_grounding_or_fallback(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    clear_grounding_capability_cache()
    web_spec = get_tool_spec("web_search")
    assert web_spec is not None

    call_count = 0

    def fake_ungrounded_then_ddg_synth(*, model, contents, config):
        del model, contents, config
        nonlocal call_count
        call_count += 1
        if call_count % 2 == 1:
            # First call simulates Gemini ignoring search instruction (no grounding_metadata)
            yield _make_mock_sdk_response(text="Guessing without searching.", include_metadata=False)
        else:
            yield _make_mock_sdk_response(text="Grounded via fallback synthesis.", include_metadata=False)

    provider = GeminiChatProvider(api_key="AIzaFakeKey123")
    monkeypatch.setattr(
        provider,
        "_create_genai_client",
        lambda: SimpleNamespace(
            models=SimpleNamespace(generate_content_stream=fake_ungrounded_then_ddg_synth)
        ),
    )

    ddg_queries: list[str] = []

    class _FakeDdgProvider:
        def search(self, *, query: str, model: str = "", **_kw):
            del model
            ddg_queries.append(query)
            from kairo_api.ai.search import (
                SearchResponse,
                SearchResultItem,
                make_web_citation,
            )

            cit = make_web_citation(title="FastAPI Release", url="https://fastapi.tiangolo.com/release-notes/")
            assert cit is not None
            return SearchResponse(
                provider_used="duckduckgo",
                queries=[query],
                answer_text="FastAPI 0.115 notes",
                results=[SearchResultItem(title="FastAPI Release", url=cit.url, snippet="FastAPI 0.115", source="duckduckgo")],
                citations=[cit],
                grounding_used=False,
                fallback_used=True,
            )

    google_provider = GoogleSearchGroundingProvider(
        api_key="AIzaFakeKey123",
        client_factory=_mock_client_factory(generate_fn=lambda **_kw: _make_mock_sdk_response(include_metadata=False)),
    )
    fallback_service = SearchService(
        google_provider=google_provider,
        duckduckgo_provider=_FakeDdgProvider(),  # type: ignore[arg-type]
        fallback_enabled=True,
    )

    # Manual `/search ...` prompt enforces search even when force_web_search=False
    chunks_manual = list(
        provider.stream(
            model="gemini-2.5-flash",
            messages=[{"role": "user", "content": "/search FastAPI latest release"}],
            tools=[web_spec],
            search_mode="manual",
            force_web_search=False,
            fallback_enabled=True,
            search_service=fallback_service,
        )
    )
    assert ddg_queries == ["FastAPI latest release"]
    assert "".join(c.delta for c in chunks_manual) == "Grounded via fallback synthesis."
    assert any(c.tool_call and c.tool_call["tool_name"] == "web_search" for c in chunks_manual)
    assert any(c.citations and c.citations[0]["url"] == "https://fastapi.tiangolo.com/release-notes/" for c in chunks_manual)

    # Always mode with fallback_enabled=False fails loudly instead of silently returning ungrounded text
    call_count = 0
    with pytest.raises(SearchProviderError) as exc_always:
        list(
            provider.stream(
                model="gemini-2.5-flash",
                messages=[{"role": "user", "content": "What changed in Python 3.14?"}],
                tools=[web_spec],
                search_mode="always",
                fallback_enabled=False,
                search_service=SearchService(
                    google_provider=google_provider,
                    duckduckgo_provider=_FakeDdgProvider(),  # type: ignore[arg-type]
                    fallback_enabled=False,
                ),
            )
        )
    assert exc_always.value.code == "GROUNDING_NOT_EXECUTED"


def test_stream_sdk_turn_handles_fourth_round_tool_exhaustion(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    provider = GeminiChatProvider(api_key="AIzaFakeKey123")
    weather_spec = get_tool_spec("get_current_weather")
    assert weather_spec is not None

    round_num = 0
    recorded_configs: list = []

    def fake_4_tool_rounds_plus_final(*, model, contents, config):
        del model, contents
        nonlocal round_num
        round_num += 1
        recorded_configs.append(config)
        if round_num <= 4:
            part = SimpleNamespace(
                thought=False,
                function_call=SimpleNamespace(name="get_current_weather", args={"location": f"City{round_num}"}),
                text=None,
            )
            yield SimpleNamespace(
                text=None,
                candidates=[SimpleNamespace(content=SimpleNamespace(parts=[part]), grounding_metadata=None)],
                usage_metadata=SimpleNamespace(prompt_token_count=10, candidates_token_count=5),
            )
        else:
            # 5th final synthesis turn runs without custom function declarations
            yield _make_mock_sdk_response(text="Final synthesized answer from round 4 tool data.", include_metadata=False)

    monkeypatch.setattr(
        provider,
        "_create_genai_client",
        lambda: SimpleNamespace(models=SimpleNamespace(generate_content_stream=fake_4_tool_rounds_plus_final)),
    )

    executed_calls: list[str] = []

    def _exec(name: str, args: dict):
        executed_calls.append(f"{name}:{args.get('location')}")
        payload = {"location": args.get("location"), "temp": 22}
        return SimpleNamespace(
            id=f"tc-{len(executed_calls)}",
            tool_name=name,
            arguments_summary="loc",
            duration_ms=2,
            result=payload,
            to_dict=lambda: {"id": f"tc-{len(executed_calls)}", "tool_name": name, "arguments_summary": "loc", "duration_ms": 2},
        )

    chunks = list(
        provider.stream(
            model="gemini-2.5-flash",
            messages=[{"role": "user", "content": "Check weather across 4 cities"}],
            tools=[weather_spec],
            tool_executor=_exec,
            search_mode="manual",
        )
    )
    assert round_num == 5
    assert len(executed_calls) == 4
    assert recorded_configs[4].tools is None
    assert "".join(c.delta for c in chunks) == "Final synthesized answer from round 4 tool data."
    assert chunks[-1].input_tokens > 0

    # When even final synthesis produces empty text after 4 tool rounds, raise controlled AppError
    empty_round = 0

    def fake_always_empty_after_calls(*, model, contents, config):
        del model, contents, config
        nonlocal empty_round
        empty_round += 1
        if empty_round <= 4:
            part = SimpleNamespace(
                thought=False,
                function_call=SimpleNamespace(name="get_current_weather", args={"location": "X"}),
                text=None,
            )
            yield SimpleNamespace(
                text=None,
                candidates=[SimpleNamespace(content=SimpleNamespace(parts=[part]), grounding_metadata=None)],
                usage_metadata=SimpleNamespace(prompt_token_count=5, candidates_token_count=2),
            )
        else:
            yield SimpleNamespace(
                text="",
                candidates=[SimpleNamespace(content=SimpleNamespace(parts=[]), grounding_metadata=None)],
                usage_metadata=SimpleNamespace(prompt_token_count=5, candidates_token_count=0),
            )

    monkeypatch.setattr(
        provider,
        "_create_genai_client",
        lambda: SimpleNamespace(models=SimpleNamespace(generate_content_stream=fake_always_empty_after_calls)),
    )
    with pytest.raises(AppError) as exc_limit:
        list(
            provider.stream(
                model="gemini-2.5-flash",
                messages=[{"role": "user", "content": "Loop"}],
                tools=[weather_spec],
                tool_executor=_exec,
                search_mode="manual",
            )
        )
    assert exc_limit.value.code == "TOOL_ROUND_LIMIT_EXCEEDED"

