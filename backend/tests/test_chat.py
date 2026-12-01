import json

from fastapi.testclient import TestClient

from tests.conftest import auth_headers, register_and_login


def test_chat_persistence_citations_streaming_and_ownership(client: TestClient) -> None:
    alice = register_and_login(client, email="alice-chat@example.com")
    bob = register_and_login(client, email="bob-chat@example.com")

    # Seed a memory for Alice so RAG retrieval attaches a citation
    mem_res = client.post(
        "/api/v1/memories",
        headers=auth_headers(alice["access_token"]),
        json={
            "category": "preferences",
            "content": "User prefers Python and FastAPI for backend services.",
            "confidence": 95,
            "importance": 90,
        },
    )
    assert mem_res.status_code == 201

    conv_res = client.post(
        "/api/v1/conversations",
        headers=auth_headers(alice["access_token"]),
        json={"title": "Backend design", "model": "test-model"},
    )
    assert conv_res.status_code == 201
    conv_id = conv_res.json()["id"]

    # Bob cannot read or post into Alice's conversation
    assert (
        client.get(
            f"/api/v1/conversations/{conv_id}",
            headers=auth_headers(bob["access_token"]),
        ).status_code
        == 403
    )
    assert (
        client.post(
            "/api/v1/chat",
            headers=auth_headers(bob["access_token"]),
            json={"conversation_id": conv_id, "message": "Hijack", "model": "test-model"},
        ).status_code
        == 403
    )

    chat_res = client.post(
        "/api/v1/chat",
        headers=auth_headers(alice["access_token"]),
        json={
            "conversation_id": conv_id,
            "message": "What backend framework do I prefer?",
            "model": "test-model",
        },
    )
    assert chat_res.status_code == 200
    body = chat_res.json()
    assert body["usage"]["input_tokens"] > 0
    assert body["usage"]["output_tokens"] > 0

    with client.stream(
        "POST",
        "/api/v1/chat/stream",
        headers=auth_headers(alice["access_token"]),
        json={
            "conversation_id": conv_id,
            "message": "Stream follow-up",
            "model": "test-model",
        },
    ) as stream_res:
        assert stream_res.status_code == 200
        events = [
            json.loads(line.removeprefix("data: "))
            for line in stream_res.iter_lines()
            if line.startswith("data: ")
        ]

    done = [e for e in events if e["type"] == "done"]
    assert len(done) == 1
    assert "Stream follow-up" in done[0]["content"]

    detail = client.get(
        f"/api/v1/conversations/{conv_id}",
        headers=auth_headers(alice["access_token"]),
    )
    assert detail.status_code == 200
    assert len(detail.json()["messages"]) == 4
    previous_assistant_id = detail.json()["messages"][-1]["id"]

    # Regenerate replaces the last assistant message without duplicating the user turn
    with client.stream(
        "POST",
        "/api/v1/chat/regenerate/stream",
        headers=auth_headers(alice["access_token"]),
        json={"conversation_id": conv_id, "model": "test-model"},
    ) as regen_res:
        assert regen_res.status_code == 200
        regen_events = [
            json.loads(line.removeprefix("data: "))
            for line in regen_res.iter_lines()
            if line.startswith("data: ")
        ]

    regen_done = [e for e in regen_events if e["type"] == "done"]
    assert len(regen_done) == 1
    assert regen_done[0]["message_id"] != previous_assistant_id

    after_regen = client.get(
        f"/api/v1/conversations/{conv_id}",
        headers=auth_headers(alice["access_token"]),
    )
    assert after_regen.status_code == 200
    messages = after_regen.json()["messages"]
    assert len(messages) == 4
    assert messages[-2]["role"] == "user"
    assert messages[-2]["content"] == "Stream follow-up"
    assert messages[-1]["id"] == regen_done[0]["message_id"]


def test_individual_message_edit_targeted_regenerate_and_delete(client: TestClient) -> None:
    alice = register_and_login(client, email="alice-msg-ops@example.com")
    bob = register_and_login(client, email="bob-msg-ops@example.com")

    conv_res = client.post(
        "/api/v1/conversations",
        headers=auth_headers(alice["access_token"]),
        json={"title": "Message ops", "model": "test-model"},
    )
    assert conv_res.status_code == 201
    conv_id = conv_res.json()["id"]

    # Create two exchanges
    assert (
        client.post(
            "/api/v1/chat",
            headers=auth_headers(alice["access_token"]),
            json={"conversation_id": conv_id, "message": "First prompt", "model": "test-model"},
        ).status_code
        == 200
    )
    assert (
        client.post(
            "/api/v1/chat",
            headers=auth_headers(alice["access_token"]),
            json={"conversation_id": conv_id, "message": "Second prompt", "model": "test-model"},
        ).status_code
        == 200
    )

    detail = client.get(
        f"/api/v1/conversations/{conv_id}",
        headers=auth_headers(alice["access_token"]),
    )
    assert detail.status_code == 200
    msgs = detail.json()["messages"]
    assert len(msgs) == 4
    first_user_id = msgs[0]["id"]
    first_assistant_id = msgs[1]["id"]

    # Bob cannot edit or delete Alice's individual messages
    assert (
        client.patch(
            f"/api/v1/conversations/{conv_id}/messages/{first_user_id}",
            headers=auth_headers(bob["access_token"]),
            json={"content": "Tampered"},
        ).status_code
        == 403
    )
    assert (
        client.delete(
            f"/api/v1/conversations/{conv_id}/messages/{first_assistant_id}",
            headers=auth_headers(bob["access_token"]),
        ).status_code
        == 403
    )

    # Alice deletes only the first assistant response
    del_res = client.delete(
        f"/api/v1/conversations/{conv_id}/messages/{first_assistant_id}",
        headers=auth_headers(alice["access_token"]),
    )
    assert del_res.status_code == 204
    assert (
        client.delete(
            f"/api/v1/conversations/{conv_id}/messages/{first_assistant_id}",
            headers=auth_headers(alice["access_token"]),
        ).status_code
        == 404
    )

    after_delete = client.get(
        f"/api/v1/conversations/{conv_id}",
        headers=auth_headers(alice["access_token"]),
    )
    assert len(after_delete.json()["messages"]) == 3

    # Alice edits the first user prompt and regenerates from it, clearing stale later turns
    edit_res = client.patch(
        f"/api/v1/conversations/{conv_id}/messages/{first_user_id}",
        headers=auth_headers(alice["access_token"]),
        json={"content": "Updated first prompt"},
    )
    assert edit_res.status_code == 200
    assert edit_res.json()["content"] == "Updated first prompt"

    regen_res = client.post(
        "/api/v1/chat/regenerate",
        headers=auth_headers(alice["access_token"]),
        json={
            "conversation_id": conv_id,
            "model": "test-model",
            "user_message_id": first_user_id,
        },
    )
    assert regen_res.status_code == 200
    assert "Updated first prompt" in regen_res.json()["content"]

    final_detail = client.get(
        f"/api/v1/conversations/{conv_id}",
        headers=auth_headers(alice["access_token"]),
    )
    final_msgs = final_detail.json()["messages"]
    assert len(final_msgs) == 2
    assert final_msgs[0]["id"] == first_user_id
    assert final_msgs[0]["content"] == "Updated first prompt"
    assert final_msgs[1]["role"] == "assistant"

    # Editing an assistant message is rejected; user-only editing
    ai_edit_res = client.patch(
        f"/api/v1/conversations/{conv_id}/messages/{final_msgs[1]['id']}",
        headers=auth_headers(alice["access_token"]),
        json={"content": "Attempted AI edit"},
    )
    assert ai_edit_res.status_code == 400
    assert ai_edit_res.json()["error"]["code"] == "INVALID_EDIT_TARGET"

