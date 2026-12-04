import json

from fastapi.testclient import TestClient

from tests.conftest import auth_headers, register_and_login


def test_tools_listing_toggle_isolation_and_test_execution(client: TestClient) -> None:
    alice = register_and_login(client, email="alice-tools@example.com")
    bob = register_and_login(client, email="bob-tools@example.com")

    alice_tools = client.get("/api/v1/tools", headers=auth_headers(alice["access_token"]))
    assert alice_tools.status_code == 200
    items = alice_tools.json()
    assert len(items) >= 1
    location_tool = next(item for item in items if item["id"] == "get_current_location")
    assert location_tool["name"] == "Location Getter"
    assert location_tool["enabled"] is True

    # Disable for Alice; Bob remains enabled (user isolation)
    patch_res = client.patch(
        "/api/v1/tools/get_current_location",
        headers=auth_headers(alice["access_token"]),
        json={"enabled": False},
    )
    assert patch_res.status_code == 200
    assert patch_res.json()["enabled"] is False

    bob_tools = client.get("/api/v1/tools", headers=auth_headers(bob["access_token"])).json()
    bob_loc = next(item for item in bob_tools if item["id"] == "get_current_location")
    assert bob_loc["enabled"] is True

    # Direct tool test honors client_location & client_timezone
    test_res = client.post(
        "/api/v1/tools/get_current_location/test",
        headers=auth_headers(alice["access_token"]),
        json={
            "args": {"include_coordinates": True},
            "client_timezone": "Asia/Kolkata",
            "client_location": {"latitude": 12.9716, "longitude": 77.5946, "accuracy": 18},
        },
    )
    assert test_res.status_code == 200
    body = test_res.json()
    assert body["tool_id"] == "get_current_location"
    assert body["result"]["timezone"] == "Asia/Kolkata"
    assert body["result"]["latitude"] == 12.9716
    assert body["result"]["longitude"] == 77.5946
    assert body["duration_ms"] >= 1


def test_chat_executes_location_tool_only_when_enabled_and_persists_badges(
    client: TestClient,
) -> None:
    alice = register_and_login(client, email="alice-chat-tools@example.com")

    conv_res = client.post(
        "/api/v1/conversations",
        headers=auth_headers(alice["access_token"]),
        json={"title": "Location chat", "model": "test-model"},
    )
    assert conv_res.status_code == 201
    conv_id = conv_res.json()["id"]

    # Enabled by default -> Asking location executes get_current_location & persists badge
    res_enabled = client.post(
        "/api/v1/chat",
        headers=auth_headers(alice["access_token"]),
        json={
            "conversation_id": conv_id,
            "message": "Where am I right now? What is my current location?",
            "model": "test-model",
            "client_timezone": "America/New_York",
        },
    )
    assert res_enabled.status_code == 200
    enabled_body = res_enabled.json()
    assert len(enabled_body["tool_calls"]) == 1
    assert enabled_body["tool_calls"][0]["tool_name"] == "get_current_location"
    assert "America/New_York" in enabled_body["content"]

    # SSE stream also emits tool_call + done with tool_calls
    with client.stream(
        "POST",
        "/api/v1/chat/stream",
        headers=auth_headers(alice["access_token"]),
        json={
            "conversation_id": conv_id,
            "message": "Check my current city and timezone please",
            "model": "test-model",
            "enabled_tools": ["get_current_location"],
            "client_timezone": "Asia/Tokyo",
        },
    ) as stream_res:
        assert stream_res.status_code == 200
        events = [
            json.loads(line.removeprefix("data: ").strip())
            for line in stream_res.iter_lines()
            if line.startswith("data: ")
        ]

    tool_events = [e for e in events if e["type"] == "tool_call"]
    done_events = [e for e in events if e["type"] == "done"]
    assert len(tool_events) == 1
    assert tool_events[0]["tool_call"]["tool_name"] == "get_current_location"
    assert len(done_events) == 1
    assert len(done_events[0]["tool_calls"]) == 1

    # Explicitly unchecked in Context Inspector (enabled_tools=[]) -> tool not called
    res_unchecked = client.post(
        "/api/v1/chat",
        headers=auth_headers(alice["access_token"]),
        json={
            "conversation_id": conv_id,
            "message": "Where am I located?",
            "model": "test-model",
            "enabled_tools": [],
        },
    )
    assert res_unchecked.status_code == 200
    assert res_unchecked.json()["tool_calls"] == []

    # Persisted DB setting disabled -> tool not called even when enabled_tools omitted
    assert (
        client.patch(
            "/api/v1/tools/get_current_location",
            headers=auth_headers(alice["access_token"]),
            json={"enabled": False},
        ).status_code
        == 200
    )
    res_db_disabled = client.post(
        "/api/v1/chat",
        headers=auth_headers(alice["access_token"]),
        json={
            "conversation_id": conv_id,
            "message": "Where am I right now?",
            "model": "test-model",
        },
    )
    assert res_db_disabled.status_code == 200
    assert res_db_disabled.json()["tool_calls"] == []

    # Reload conversation confirms tool_calls survived in PostgreSQL
    detail = client.get(
        f"/api/v1/conversations/{conv_id}",
        headers=auth_headers(alice["access_token"]),
    )
    assert detail.status_code == 200
    assistant_msgs = [m for m in detail.json()["messages"] if m["role"] == "assistant"]
    assert len(assistant_msgs[0]["tool_calls"]) == 1
    assert assistant_msgs[0]["tool_calls"][0]["tool_name"] == "get_current_location"
    assert assistant_msgs[2]["tool_calls"] == []


def test_weather_tool_listing_test_endpoint_and_chat_toggle(client: TestClient) -> None:
    alice = register_and_login(client, email="alice-weather@example.com")

    tools = client.get("/api/v1/tools", headers=auth_headers(alice["access_token"])).json()
    weather_tool = next(item for item in tools if item["id"] == "get_current_weather")
    assert weather_tool["name"] == "Weather"
    assert weather_tool["enabled"] is True

    test_res = client.post(
        "/api/v1/tools/get_current_weather/test",
        headers=auth_headers(alice["access_token"]),
        json={"args": {"location": "Tokyo", "unit": "celsius"}},
    )
    assert test_res.status_code == 200
    body = test_res.json()
    assert body["tool_id"] == "get_current_weather"
    assert body["result"]["location"] == "Tokyo"
    assert body["result"]["unit"] == "celsius"
    assert body["result"]["condition"] == "Partly cloudy"

    conv_res = client.post(
        "/api/v1/conversations",
        headers=auth_headers(alice["access_token"]),
        json={"title": "Weather chat", "model": "test-model"},
    )
    assert conv_res.status_code == 201
    conv_id = conv_res.json()["id"]

    res_weather = client.post(
        "/api/v1/chat",
        headers=auth_headers(alice["access_token"]),
        json={
            "conversation_id": conv_id,
            "message": "What is the weather in Tokyo?",
            "model": "test-model",
            "enabled_tools": ["get_current_weather"],
        },
    )
    assert res_weather.status_code == 200
    chat_body = res_weather.json()
    assert len(chat_body["tool_calls"]) == 1
    assert chat_body["tool_calls"][0]["tool_name"] == "get_current_weather"
    assert "Tokyo" in chat_body["content"]

    res_disabled = client.post(
        "/api/v1/chat",
        headers=auth_headers(alice["access_token"]),
        json={
            "conversation_id": conv_id,
            "message": "What is the weather in Tokyo?",
            "model": "test-model",
            "enabled_tools": [],
        },
    )
    assert res_disabled.status_code == 200
    assert res_disabled.json()["tool_calls"] == []


def test_datetime_tool_listing_formats_validation_and_chat_execution(client: TestClient) -> None:
    alice = register_and_login(client, email="alice-datetime@example.com")

    tools_res = client.get("/api/v1/tools", headers=auth_headers(alice["access_token"]))
    assert tools_res.status_code == 200
    dt_tool = next(item for item in tools_res.json() if item["id"] == "get_current_datetime")
    assert dt_tool["name"] == "Date & Time"
    assert dt_tool["enabled"] is True

    # Explicit timezone & 12h format
    explicit_res = client.post(
        "/api/v1/tools/get_current_datetime/test",
        headers=auth_headers(alice["access_token"]),
        json={
            "args": {"timezone": "Asia/Kolkata", "format": "12h"},
            "client_timezone": "UTC",
        },
    )
    assert explicit_res.status_code == 200
    explicit_body = explicit_res.json()
    assert explicit_body["tool_id"] == "get_current_datetime"
    assert explicit_body["result"]["timezone"] == "Asia/Kolkata"
    assert explicit_body["result"]["utc_offset"] == "+05:30"
    assert explicit_body["result"]["format"] == "12h"
    assert isinstance(explicit_body["result"]["unix_timestamp"], int)
    assert ("AM" in explicit_body["result"]["time"]) or ("PM" in explicit_body["result"]["time"])

    # Falls back to client_timezone when timezone arg omitted
    ctx_res = client.post(
        "/api/v1/tools/get_current_datetime/test",
        headers=auth_headers(alice["access_token"]),
        json={
            "args": {},
            "client_timezone": "America/New_York",
        },
    )
    assert ctx_res.status_code == 200
    assert ctx_res.json()["result"]["timezone"] == "America/New_York"

    # Invalid timezone returns a clear error with utc_iso fallback
    bad_res = client.post(
        "/api/v1/tools/get_current_datetime/test",
        headers=auth_headers(alice["access_token"]),
        json={"args": {"timezone": "Invalid/NotARealZone"}},
    )
    assert bad_res.status_code == 200
    assert "Unknown timezone" in bad_res.json()["result"]["error"]
    assert "utc_iso" in bad_res.json()["result"]

    # Chat integration executes get_current_datetime when enabled and respects unchecked toggle
    conv_res = client.post(
        "/api/v1/conversations",
        headers=auth_headers(alice["access_token"]),
        json={"title": "Date & Time chat", "model": "test-model"},
    )
    assert conv_res.status_code == 201
    conv_id = conv_res.json()["id"]

    chat_res = client.post(
        "/api/v1/chat",
        headers=auth_headers(alice["access_token"]),
        json={
            "conversation_id": conv_id,
            "message": "What is the current date and time right now?",
            "model": "test-model",
            "client_timezone": "Asia/Tokyo",
        },
    )
    assert chat_res.status_code == 200
    chat_body = chat_res.json()
    assert any(tc["tool_name"] == "get_current_datetime" for tc in chat_body["tool_calls"])
    assert "Asia/Tokyo" in chat_body["content"]

    chat_off = client.post(
        "/api/v1/chat",
        headers=auth_headers(alice["access_token"]),
        json={
            "conversation_id": conv_id,
            "message": "What is the current date and time right now?",
            "model": "test-model",
            "enabled_tools": [],
        },
    )
    assert chat_off.status_code == 200
    assert chat_off.json()["tool_calls"] == []


def test_web_search_tool_listing_test_endpoint_and_chat_toggle(client: TestClient) -> None:
    alice = register_and_login(client, email="alice-websearch@example.com")

    tools = client.get("/api/v1/tools", headers=auth_headers(alice["access_token"])).json()
    search_tool = next(item for item in tools if item["id"] == "web_search")
    assert search_tool["name"] == "Web Search"
    assert search_tool["enabled"] is True

    test_res = client.post(
        "/api/v1/tools/web_search/test",
        headers=auth_headers(alice["access_token"]),
        json={"args": {"query": "FastAPI Lifespan", "max_results": 2}},
    )
    assert test_res.status_code == 200
    body = test_res.json()
    assert body["tool_id"] == "web_search"
    assert body["result"]["query"] == "FastAPI Lifespan"
    assert body["result"]["total_results"] == 2
    assert len(body["result"]["results"]) == 2

    empty_res = client.post(
        "/api/v1/tools/web_search/test",
        headers=auth_headers(alice["access_token"]),
        json={"args": {"query": "   "}},
    )
    assert empty_res.status_code == 200
    assert "error" in empty_res.json()["result"]

    conv_res = client.post(
        "/api/v1/conversations",
        headers=auth_headers(alice["access_token"]),
        json={"title": "Search chat", "model": "test-model"},
    )
    assert conv_res.status_code == 201
    conv_id = conv_res.json()["id"]

    res_search = client.post(
        "/api/v1/chat",
        headers=auth_headers(alice["access_token"]),
        json={
            "conversation_id": conv_id,
            "message": "Search the web for FastAPI SSE streaming",
            "model": "test-model",
            "enabled_tools": ["web_search"],
        },
    )
    assert res_search.status_code == 200
    chat_body = res_search.json()
    assert len(chat_body["tool_calls"]) == 1
    assert chat_body["tool_calls"][0]["tool_name"] == "web_search"
    assert "FastAPI SSE streaming" in chat_body["content"]

    res_disabled = client.post(
        "/api/v1/chat",
        headers=auth_headers(alice["access_token"]),
        json={
            "conversation_id": conv_id,
            "message": "Search the web for FastAPI SSE streaming",
            "model": "test-model",
            "enabled_tools": [],
        },
    )
    assert res_disabled.status_code == 200
    assert res_disabled.json()["tool_calls"] == []
