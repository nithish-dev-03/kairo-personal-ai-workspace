from fastapi.testclient import TestClient

from tests.conftest import auth_headers, register_and_login


def test_memory_retrieval_and_isolation(client: TestClient) -> None:
    alice = register_and_login(client, email="alice-mem@example.com")
    bob = register_and_login(client, email="bob-mem@example.com")

    created = client.post(
        "/api/v1/memories",
        headers=auth_headers(alice["access_token"]),
        json={
            "category": "semantic",
            "content": "PostgreSQL with pgvector stores 768-dimensional embeddings.",
            "confidence": 92,
            "importance": 85,
        },
    )
    assert created.status_code == 201
    mem_id = created.json()["id"]
    assert created.json()["has_embedding"] is True

    # Bob cannot access Alice's memory or find it in search
    assert (
        client.get(
            f"/api/v1/memories/{mem_id}",
            headers=auth_headers(bob["access_token"]),
        ).status_code
        == 403
    )
    bob_search = client.get(
        "/api/v1/memories/search?q=pgvector",
        headers=auth_headers(bob["access_token"]),
    )
    assert bob_search.status_code == 200
    assert bob_search.json() == []

    alice_search = client.get(
        "/api/v1/memories/search?q=pgvector",
        headers=auth_headers(alice["access_token"]),
    )
    assert alice_search.status_code == 200
    assert len(alice_search.json()) == 1
    assert alice_search.json()[0]["memory"]["id"] == mem_id


def test_notifications_scoping_and_mark_read(client: TestClient) -> None:
    alice = register_and_login(client, email="alice-notif@example.com")
    bob = register_and_login(client, email="bob-notif@example.com")

    # Registration creates a welcome notification for Alice
    alice_list = client.get("/api/v1/notifications", headers=auth_headers(alice["access_token"]))
    assert alice_list.status_code == 200
    assert alice_list.json()["total"] == 1
    notif_id = alice_list.json()["items"][0]["id"]

    # Bob cannot mark Alice's notification read
    assert (
        client.patch(
            f"/api/v1/notifications/{notif_id}/read",
            headers=auth_headers(bob["access_token"]),
        ).status_code
        == 403
    )

    read_res = client.patch(
        f"/api/v1/notifications/{notif_id}/read",
        headers=auth_headers(alice["access_token"]),
    )
    assert read_res.status_code == 200
    assert read_res.json()["read"] is True

    clear_res = client.delete(
        "/api/v1/notifications",
        headers=auth_headers(alice["access_token"]),
    )
    assert clear_res.status_code == 204
    after_clear = client.get("/api/v1/notifications", headers=auth_headers(alice["access_token"]))
    assert after_clear.json()["total"] == 0


def test_ai_memory_extraction_related_links_reindex_and_filters(client: TestClient) -> None:
    alice = register_and_login(client, email="alice-ai-mem@example.com")
    bob = register_and_login(client, email="bob-ai-mem@example.com")

    # Blank content rejected
    blank_res = client.post(
        "/api/v1/memories",
        headers=auth_headers(alice["access_token"]),
        json={"category": "semantic", "content": "   "},
    )
    assert blank_res.status_code == 400
    assert blank_res.json()["error"]["code"] == "INVALID_MEMORY_CONTENT"

    # Extract structured memories from notes
    extract_res = client.post(
        "/api/v1/memories/extract",
        headers=auth_headers(alice["access_token"]),
        json={
            "text": (
                "I prefer FastAPI and PostgreSQL for backend APIs. "
                "My name is Nirmal and I build RAG systems."
            ),
            "source": "Profile Notes",
        },
    )
    assert extract_res.status_code == 201
    extract_body = extract_res.json()
    assert len(extract_body["created"]) >= 2
    assert all(item["has_embedding"] is True for item in extract_body["created"])
    first_id = extract_body["created"][0]["id"]

    # Re-extracting same text deduplicates cleanly
    dup_res = client.post(
        "/api/v1/memories/extract",
        headers=auth_headers(alice["access_token"]),
        json={
            "text": (
                "I prefer FastAPI and PostgreSQL for backend APIs. "
                "My name is Nirmal and I build RAG systems."
            ),
        },
    )
    assert dup_res.status_code == 201
    assert dup_res.json()["created"] == []
    assert dup_res.json()["skipped_duplicates"] >= 2

    # Related memories graph lookup + ownership check
    assert (
        client.get(
            f"/api/v1/memories/{first_id}/related",
            headers=auth_headers(bob["access_token"]),
        ).status_code
        == 403
    )
    related_res = client.get(
        f"/api/v1/memories/{first_id}/related",
        headers=auth_headers(alice["access_token"]),
    )
    assert related_res.status_code == 200
    assert len(related_res.json()) >= 1
    assert all(r["memory"]["id"] != first_id for r in related_res.json())

    # Extract from a conversation (Bob forbidden, Alice succeeds)
    conv_res = client.post(
        "/api/v1/conversations",
        headers=auth_headers(alice["access_token"]),
        json={"title": "Architecture chat", "model": "test-model"},
    )
    conv_id = conv_res.json()["id"]
    assert (
        client.post(
            "/api/v1/chat",
            headers=auth_headers(alice["access_token"]),
            json={
                "conversation_id": conv_id,
                "message": "Remember that I always deploy Docker containers on Linux.",
                "model": "test-model",
            },
        ).status_code
        == 200
    )

    assert (
        client.post(
            "/api/v1/memories/extract",
            headers=auth_headers(bob["access_token"]),
            json={"conversation_id": conv_id},
        ).status_code
        == 403
    )

    conv_extract = client.post(
        "/api/v1/memories/extract",
        headers=auth_headers(alice["access_token"]),
        json={"conversation_id": conv_id},
    )
    assert conv_extract.status_code == 201
    assert len(conv_extract.json()["created"]) >= 1

    # Reindex vectors and test category/search filters
    reindex_res = client.post(
        "/api/v1/memories/reindex?force=true",
        headers=auth_headers(alice["access_token"]),
    )
    assert reindex_res.status_code == 200
    assert reindex_res.json()["total"] >= 3
    assert reindex_res.json()["reindexed"] >= 3

    filtered = client.get(
        "/api/v1/memories?category=preferences&q=FastAPI",
        headers=auth_headers(alice["access_token"]),
    )
    assert filtered.status_code == 200
    assert filtered.json()["total"] >= 1

