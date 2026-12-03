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


def test_rag_retrieves_only_relevant_chunks_and_omits_citations_for_unrelated_chat(
    client: TestClient,
) -> None:
    alice = register_and_login(client, email="alice-rag-relevance@example.com")

    col_res = client.post(
        "/api/v1/knowledge/collections",
        headers=auth_headers(alice["access_token"]),
        json={"name": "HR Policies", "description": "Company handbook"},
    )
    assert col_res.status_code == 201
    collection_id = col_res.json()["id"]

    # Indexed policy document containing Casual Leave (CL) details
    doc_res = client.post(
        "/api/v1/knowledge/documents",
        headers=auth_headers(alice["access_token"]),
        json={
            "collection_id": collection_id,
            "filename": "ms-leave-policy.pdf",
            "file_type": "pdf",
            "content": "Company Leave Policy: Casual Leave (CL) allows up to 3 consecutive days per quarter.",
        },
    )
    assert doc_res.status_code == 201

    # Pending (not yet ingested) document should never appear in RAG citations
    pending_res = client.post(
        "/api/v1/knowledge/documents/upload",
        headers=auth_headers(alice["access_token"]),
        data={"collection_id": collection_id, "auto_ingest": "false"},
        files={"file": ("draft-cl.txt", b"Draft CL policy text", "text/plain")},
    )
    assert pending_res.status_code == 201
    assert pending_res.json()["status"] == "pending"

    conv_res = client.post(
        "/api/v1/conversations",
        headers=auth_headers(alice["access_token"]),
        json={"title": "RAG relevance", "model": "test-model"},
    )
    assert conv_res.status_code == 201
    conv_id = conv_res.json()["id"]

    # Domain query referencing CL matches only the indexed leave policy
    cl_res = client.post(
        "/api/v1/chat",
        headers=auth_headers(alice["access_token"]),
        json={
            "conversation_id": conv_id,
            "message": "Tell me about CL",
            "model": "test-model",
        },
    )
    assert cl_res.status_code == 200
    cl_citations = cl_res.json()["citations"]
    assert len(cl_citations) == 1
    assert "ms-leave-policy.pdf" in cl_citations[0]["label"]

    # General non-RAG query must NOT return unrelated leave-policy attachments
    unrelated_res = client.post(
        "/api/v1/chat",
        headers=auth_headers(alice["access_token"]),
        json={
            "conversation_id": conv_id,
            "message": "What is Python?",
            "model": "test-model",
        },
    )
    assert unrelated_res.status_code == 200
    assert unrelated_res.json()["citations"] == []


def test_personal_self_intro_recalls_semantic_memory_without_document_noise(
    client: TestClient,
) -> None:
    alice = register_and_login(client, email="alice-self-intro@example.com")

    mem_res = client.post(
        "/api/v1/memories",
        headers=auth_headers(alice["access_token"]),
        json={
            "category": "semantic",
            "content": "My name is Nirmal Sing Nithish. I'm a software developer with 2+ years of experience.",
            "confidence": 95,
            "importance": 90,
        },
    )
    assert mem_res.status_code == 201

    col_res = client.post(
        "/api/v1/knowledge/collections",
        headers=auth_headers(alice["access_token"]),
        json={"name": "Leave Docs", "description": "Policies"},
    )
    assert col_res.status_code == 201

    doc_res = client.post(
        "/api/v1/knowledge/documents",
        headers=auth_headers(alice["access_token"]),
        json={
            "collection_id": col_res.json()["id"],
            "filename": "ms-leave-policy.pdf",
            "file_type": "pdf",
            "content": "For emergency permission, you need to apply before noon.",
        },
    )
    assert doc_res.status_code == 201

    conv_res = client.post(
        "/api/v1/conversations",
        headers=auth_headers(alice["access_token"]),
        json={"title": "Self intro", "model": "test-model"},
    )
    assert conv_res.status_code == 201
    conv_id = conv_res.json()["id"]

    intro_res = client.post(
        "/api/v1/chat",
        headers=auth_headers(alice["access_token"]),
        json={
            "conversation_id": conv_id,
            "message": "give me a self intro",
            "model": "test-model",
        },
    )
    assert intro_res.status_code == 200
    intro_body = intro_res.json()
    assert len(intro_body["citations"]) == 1
    assert intro_body["citations"][0]["source_type"] == "memory"
    assert intro_body["citations"][0]["label"] == "Memory (semantic)"

    followup_res = client.post(
        "/api/v1/chat",
        headers=auth_headers(alice["access_token"]),
        json={
            "conversation_id": conv_id,
            "message": "Not yours I need mine",
            "model": "test-model",
        },
    )
    assert followup_res.status_code == 200
    followup_body = followup_res.json()
    assert [c["source_type"] for c in followup_body["citations"]] == ["memory"]


def test_pasted_image_attachment_persistence_validation_and_gemini_parts(
    client: TestClient,
) -> None:
    from kairo_api.ai.providers.gemini import _split_messages

    alice = register_and_login(client, email="alice-images@example.com")
    conv_res = client.post(
        "/api/v1/conversations",
        headers=auth_headers(alice["access_token"]),
        json={"title": "Vision chat", "model": "test-model"},
    )
    assert conv_res.status_code == 201
    conv_id = conv_res.json()["id"]

    tiny_png_b64 = (
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
    )
    data_url = f"data:image/png;base64,{tiny_png_b64}"

    # 1. Invalid scheme/mime is rejected with 422
    bad_res = client.post(
        "/api/v1/chat",
        headers=auth_headers(alice["access_token"]),
        json={
            "conversation_id": conv_id,
            "message": "",
            "attachments": [
                {
                    "id": "img-bad",
                    "name": "bad.svg",
                    "mime_type": "image/png",
                    "data_url": "javascript:alert(1)",
                }
            ],
        },
    )
    assert bad_res.status_code == 422

    # 2. Image-only turn (empty text + pasted PNG) succeeds and persists
    ok_res = client.post(
        "/api/v1/chat",
        headers=auth_headers(alice["access_token"]),
        json={
            "conversation_id": conv_id,
            "message": "",
            "model": "test-model",
            "attachments": [
                {
                    "id": "img-1",
                    "name": "clipboard.png",
                    "mime_type": "image/png",
                    "data_url": data_url,
                }
            ],
        },
    )
    assert ok_res.status_code == 200
    assert "clipboard.png" in ok_res.json()["content"]

    detail = client.get(
        f"/api/v1/conversations/{conv_id}",
        headers=auth_headers(alice["access_token"]),
    )
    assert detail.status_code == 200
    msgs = detail.json()["messages"]
    assert len(msgs[0]["attachments"]) == 1
    assert msgs[0]["attachments"][0]["name"] == "clipboard.png"
    assert msgs[0]["attachments"][0]["data_url"] == data_url

    # 3. Verify _split_messages builds native inline image bytes part for Gemini SDK
    _, contents, _, has_atts = _split_messages(
        [
            {
                "role": "user",
                "content": "What is in this screenshot?",
                "attachments": [
                    {
                        "id": "img-1",
                        "name": "clipboard.png",
                        "mime_type": "image/png",
                        "data_url": data_url,
                    }
                ],
            }
        ]
    )
    assert has_atts is True
    assert len(contents) == 1
    assert contents[0].parts[0].inline_data.mime_type == "image/png"
    assert contents[0].parts[1].text == "What is in this screenshot?"




