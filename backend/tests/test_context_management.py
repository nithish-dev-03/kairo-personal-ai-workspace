from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient

from kairo_api.ai.chat.context import build_chat_messages
from kairo_api.ai.chat.context_budget import (
    CONSERVATIVE_FALLBACK_CAPACITY,
    ContextBudgetResolver,
    ContextTokenCounter,
    compute_compaction_slice,
    model_budget_cache,
    validate_summary_quality,
)
from kairo_api.ai.retrieval.pgvector_retriever import RetrievedContext
from kairo_api.models import Message
from tests.conftest import auth_headers, register_and_login


def _fake_message(
    idx: int,
    role: str,
    content: str,
    *,
    tool_calls: list[dict] | None = None,
    attachments: list[dict] | None = None,
) -> Message:
    base = datetime(2026, 12, 8, 10, 0, tzinfo=UTC)
    return Message(
        id=f"msg-{idx}",
        workspace_id="ws-1",
        user_id="user-1",
        conversation_id="conv-1",
        role=role,
        content=content,
        tool_calls=tool_calls or [],
        attachments=attachments or [],
        created_at=base + timedelta(seconds=idx),
    )


def test_model_aware_budget_resolution_and_sources() -> None:
    model_budget_cache.clear()
    resolver = ContextBudgetResolver()

    # Unknown model falls back to conservative documented limit (never hardcoded 128k)
    unknown = resolver.resolve(user_id="u1", model="custom-unknown-model")
    assert unknown.context_capacity == CONSERVATIVE_FALLBACK_CAPACITY
    assert unknown.budget_source == "conservative_fallback"
    assert unknown.effective_input_budget < unknown.context_capacity

    # Cached live catalog overrides estimates
    model_budget_cache.put_catalog("u1", [("gemini-2.5-flash", 200_000, 8_192)])
    cached = resolver.resolve(user_id="u1", model="gemini-2.5-flash")
    assert cached.context_capacity == 200_000
    assert cached.budget_source == "provider_catalog"
    assert cached.effective_input_budget == (
        200_000 - cached.reserved_output_tokens - cached.safety_margin
    )
    model_budget_cache.clear()


def test_token_accounting_slicing_and_prompt_reconstruction() -> None:
    resolver = ContextBudgetResolver()
    budget = resolver.resolve(
        user_id="u1",
        model="tight-window",
        explicit_limits=(4_096, 512),
    )

    # 3 logical turns (including tool calls & attachment) -> never split a turn
    messages = [
        _fake_message(1, "user", "First requirement: " + ("alpha " * 140)),
        _fake_message(
            2,
            "assistant",
            "Understood alpha plan: " + ("details " * 120),
            tool_calls=[{"id": "tc1", "tool_name": "web_search", "arguments_summary": "q=alpha", "duration_ms": 12}],
        ),
        _fake_message(3, "user", "Second question: " + ("beta " * 140)),
        _fake_message(4, "assistant", "Completed beta research: " + ("findings " * 120)),
        _fake_message(
            5,
            "user",
            "Latest request right now",
            attachments=[{"id": "a1", "name": "img.png", "mime_type": "image/png", "data_url": "data:image/png;base64,AA=="}],
        ),
        _fake_message(6, "assistant", "Working on latest request."),
    ]

    accounting = ContextTokenCounter.account(
        budget=budget,
        all_messages=messages,
        system_prompt_base="System prompt base.",
        active_summary_text="Prior summary block.",
        active_end_message_id="msg-2",
        last_provider_input_tokens=None,
    )
    # Only msg-3..msg-6 should be counted as retained history (no double counting msg-1..msg-2!)
    assert [m.id for m in accounting.active_retained_messages] == ["msg-3", "msg-4", "msg-5", "msg-6"]
    assert accounting.summary_tokens > 0
    assert accounting.attachment_tokens > 0
    assert accounting.measurement_type == "estimated"

    # Full uncompacted turn slicing keeps latest turn intact
    full_turns = ContextTokenCounter.group_into_turns(messages)
    assert len(full_turns) == 3
    selected, retained, err = compute_compaction_slice(
        turns=full_turns,
        current_projected_tokens=1_400,
        effective_input_budget=budget.effective_input_budget,
        target_usage_pct=45,
        existing_summary_tokens=0,
        manual_mode=True,
    )
    assert err is None
    assert len(selected) >= 1
    assert retained[-1].end_message_id == "msg-6"

    # Oversized single turn cannot be sliced
    giant_turn = ContextTokenCounter.group_into_turns(
        [_fake_message(1, "user", "huge " * 2_000)]
    )
    _sel, _ret, err_giant = compute_compaction_slice(
        turns=giant_turn,
        current_projected_tokens=budget.effective_input_budget + 500,
        effective_input_budget=budget.effective_input_budget,
        target_usage_pct=50,
        existing_summary_tokens=0,
        manual_mode=True,
    )
    assert err_giant == "OVERSIZED_MESSAGE_CANNOT_SLICE"

    # Summary validation rejects bloat
    ok_bad, bad_code = validate_summary_quality(
        summary_text="bloat " * 400,
        sliced_tokens=150,
    )
    assert not ok_bad
    assert bad_code == "INSUFFICIENT_EXPECTED_SAVINGS"

    # Prompt reconstruction includes delimited historical summary once
    reconstructed = build_chat_messages(
        history=[{"role": "user", "content": "Latest question"}],
        retrieved=RetrievedContext(),
        historical_summary="## Objectives\n- Build Kairo safely",
    )
    assert "<historical_conversation_summary" in reconstructed[0]["content"]
    assert len(reconstructed) == 2


def test_context_settings_validation_and_persistence(client: TestClient) -> None:
    alice = register_and_login(client, email="ctx-settings@example.com")
    headers = auth_headers(alice["access_token"])

    # Defaults returned on initial GET
    res = client.get("/api/v1/settings/context", headers=headers)
    assert res.status_code == 200
    body = res.json()
    assert body["manual_min_pct"] == 5
    assert body["smart_threshold_pct"] == 85
    assert body["target_usage_pct"] == 65
    assert body["smart_recommendations_enabled"] is True

    # Invalid target too close to smart threshold rejected without silent mutation
    bad = client.patch(
        "/api/v1/settings/context",
        headers=headers,
        json={"smart_threshold_pct": 70, "target_usage_pct": 65},
    )
    assert bad.status_code == 422

    # Valid update persists independently
    ok = client.patch(
        "/api/v1/settings/context",
        headers=headers,
        json={
            "manual_min_pct": 10,
            "smart_threshold_pct": 80,
            "target_usage_pct": 55,
            "smart_recommendations_enabled": False,
        },
    )
    assert ok.status_code == 200
    updated = ok.json()
    assert updated["manual_min_pct"] == 10
    assert updated["smart_threshold_pct"] == 80
    assert updated["target_usage_pct"] == 55
    assert updated["smart_recommendations_enabled"] is False


def test_compaction_lifecycle_concurrency_restore_streaming_and_isolation(
    client: TestClient,
) -> None:
    alice = register_and_login(client, email="ctx-alice@example.com")
    bob = register_and_login(client, email="ctx-bob@example.com")
    alice_h = auth_headers(alice["access_token"])
    bob_h = auth_headers(bob["access_token"])

    # Configure compact budget model for deterministic threshold testing (~70% usage before compaction)
    model_budget_cache.put_catalog(alice["user"]["id"], [("test-compact-model", 4_096, 256)])
    model_budget_cache.put_catalog(bob["user"]["id"], [("test-compact-model", 4_096, 256)])

    conv_res = client.post(
        "/api/v1/conversations",
        headers=alice_h,
        json={"title": "Compaction E2E", "model": "test-compact-model"},
    )
    assert conv_res.status_code == 201
    conv_id = conv_res.json()["id"]

    # Bob cannot inspect or modify Alice's context
    assert client.get(f"/api/v1/conversations/{conv_id}/context", headers=bob_h).status_code == 403
    assert (
        client.post(
            f"/api/v1/conversations/{conv_id}/compactions/preview",
            headers=bob_h,
            json={"mode": "MANUAL"},
        ).status_code
        == 403
    )

    # First chat exchange -> low usage, manual with 1 turn blocked as NO_ELIGIBLE_OLD_TURNS
    c1 = client.post(
        "/api/v1/chat",
        headers=alice_h,
        json={
            "conversation_id": conv_id,
            "message": "Turn 1: Explain our initial architecture constraint carefully. " + ("detail " * 70),
            "model": "test-compact-model",
        },
    )
    assert c1.status_code == 200

    # Add Turn 2 & Turn 3 so usage rises well above 5% manual minimum (and pushes toward smart threshold)
    c2 = client.post(
        "/api/v1/chat",
        headers=alice_h,
        json={
            "conversation_id": conv_id,
            "message": "Turn 2: Document PostgreSQL schema index conventions and backup rules. " + ("constraint " * 110),
            "model": "test-compact-model",
        },
    )
    assert c2.status_code == 200
    c3 = client.post(
        "/api/v1/chat",
        headers=alice_h,
        json={
            "conversation_id": conv_id,
            "message": "Turn 3: Now check deployment checklist.",
            "model": "test-compact-model",
        },
    )
    assert c3.status_code == 200

    status_before = client.get(
        f"/api/v1/conversations/{conv_id}/context",
        headers=alice_h,
    ).json()
    assert status_before["manual_eligible"] is True
    assert status_before["usage_pct"] > 5

    # Raise smart threshold near current usage to verify smart recommendation + dismissal cycle
    assert (
        client.patch(
            "/api/v1/settings/context",
            headers=alice_h,
            json={
                "manual_min_pct": 5,
                "smart_threshold_pct": 50,
                "target_usage_pct": 30,
                "smart_recommendations_enabled": True,
            },
        ).status_code
        == 200
    )

    rec_status = client.get(f"/api/v1/conversations/{conv_id}/context", headers=alice_h).json()
    assert rec_status["smart_recommended"] is True
    assert rec_status["lifecycle_state"] == "RECOMMENDED"

    # Dismiss recommendation -> suppressed, yet manual remains eligible!
    dismissed = client.post(
        f"/api/v1/conversations/{conv_id}/compactions/dismiss",
        headers=alice_h,
        json={"expected_conversation_version": rec_status["conversation_version"]},
    ).json()
    assert dismissed["smart_dismissed"] is True
    assert dismissed["smart_recommended"] is False
    assert dismissed["manual_eligible"] is True

    # Manual preview does NOT mutate original messages or commit active summary
    preview_res = client.post(
        f"/api/v1/conversations/{conv_id}/compactions/preview",
        headers=alice_h,
        json={"mode": "MANUAL"},
    )
    assert preview_res.status_code == 200
    preview = preview_res.json()
    assert preview["eligible"] is True
    assert preview["compaction_id"]
    assert preview["estimated_saved_tokens"] > 0
    assert preview["after_usage_pct"] < preview["before_usage_pct"]

    # Generate a second preview for stale-version conflict test after a new message arrives
    preview_stale = client.post(
        f"/api/v1/conversations/{conv_id}/compactions/preview",
        headers=alice_h,
        json={"mode": "MANUAL"},
    ).json()

    # Confirm first preview with optional user-edited summary
    edited_text = "## Objectives & Key Facts\n- Confirmed Postgres architecture & deployment checklist."
    confirm_res = client.post(
        f"/api/v1/conversations/{conv_id}/compactions/confirm",
        headers=alice_h,
        json={
            "compaction_id": preview["compaction_id"],
            "expected_conversation_version": preview["conversation_version"],
            "confirm": True,
            "edited_summary": edited_text,
        },
    )
    assert confirm_res.status_code == 200
    confirmed = confirm_res.json()
    assert confirmed["status"] == "COMPLETED"
    assert confirmed["conversation_version"] > preview["conversation_version"]
    assert confirmed["context_status"]["active_summary"]["summary_text"] == edited_text
    assert confirmed["context_status"]["active_summary"]["is_user_edited"] is True
    # Successful compaction resets dismissal cycle
    assert confirmed["context_status"]["smart_dismissed"] is False

    # Stale preview confirmation must fail with 409 STALE_CONVERSATION_VERSION
    stale_res = client.post(
        f"/api/v1/conversations/{conv_id}/compactions/confirm",
        headers=alice_h,
        json={
            "compaction_id": preview_stale["compaction_id"],
            "expected_conversation_version": preview_stale["conversation_version"],
            "confirm": True,
        },
    )
    assert stale_res.status_code == 409
    assert stale_res.json()["error"]["code"] == "STALE_CONVERSATION_VERSION"

    # Original messages MUST NEVER be deleted by compaction!
    detail = client.get(f"/api/v1/conversations/{conv_id}", headers=alice_h).json()
    assert len(detail["messages"]) == 6

    # Follow-up streaming turn integrates cleanly after compaction
    with client.stream(
        "POST",
        "/api/v1/chat/stream",
        headers=alice_h,
        json={
            "conversation_id": conv_id,
            "message": "Turn 4: Summarize next steps concisely.",
            "model": "test-compact-model",
        },
    ) as stream_res:
        assert stream_res.status_code == 200
        assert any('"type": "done"' in line for line in stream_res.iter_lines())

    # Update active summary directly
    edit_sum = client.patch(
        f"/api/v1/conversations/{conv_id}/compactions/summary",
        headers=alice_h,
        json={"summary_text": "## Objectives\n- Refined summary kept safely by user."},
    )
    assert edit_sum.status_code == 200
    assert edit_sum.json()["active_summary"]["is_user_edited"] is True

    # Run a second compaction on remaining older turns and test Restore Version
    assert (
        client.post(
            "/api/v1/chat",
            headers=alice_h,
            json={
                "conversation_id": conv_id,
                "message": "Turn 5: Extra long turn for second compaction pass. " + ("notes " * 90),
                "model": "test-compact-model",
            },
        ).status_code
        == 200
    )
    p2 = client.post(
        f"/api/v1/conversations/{conv_id}/compactions/preview",
        headers=alice_h,
        json={"mode": "MANUAL"},
    ).json()
    assert p2["eligible"] is True
    assert p2["has_existing_user_edited_summary"] is True
    c2_confirm = client.post(
        f"/api/v1/conversations/{conv_id}/compactions/confirm",
        headers=alice_h,
        json={
            "compaction_id": p2["compaction_id"],
            "expected_conversation_version": p2["conversation_version"],
            "confirm": True,
        },
    )
    assert c2_confirm.status_code == 200

    history_res = client.get(f"/api/v1/conversations/{conv_id}/compactions", headers=alice_h)
    assert history_res.status_code == 200
    history_items = history_res.json()["items"]
    assert len(history_items) == 2

    first_compaction_id = confirmed["compaction_id"]
    restore_res = client.post(
        f"/api/v1/conversations/{conv_id}/compactions/{first_compaction_id}/restore",
        headers=alice_h,
    )
    assert restore_res.status_code == 200
    restored = restore_res.json()
    assert restored["compaction_id"] == first_compaction_id
    assert restored["context_status"]["active_summary"]["compaction_id"] == first_compaction_id

    model_budget_cache.clear()
