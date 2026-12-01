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
