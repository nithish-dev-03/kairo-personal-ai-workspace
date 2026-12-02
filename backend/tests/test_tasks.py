from fastapi.testclient import TestClient

from tests.conftest import auth_headers, register_and_login


def test_task_crud_and_ownership_isolation(client: TestClient) -> None:
    alice = register_and_login(client, email="alice-tasks@example.com")
    bob = register_and_login(client, email="bob-tasks@example.com")

    create_res = client.post(
        "/api/v1/tasks",
        headers=auth_headers(alice["access_token"]),
        json={"title": "Alice private task", "priority": "high"},
    )
    assert create_res.status_code == 201
    task_id = create_res.json()["id"]

    # Bob cannot read, update, or delete Alice's task
    assert (
        client.get(f"/api/v1/tasks/{task_id}", headers=auth_headers(bob["access_token"])).status_code
        == 403
    )
    assert (
        client.patch(
            f"/api/v1/tasks/{task_id}",
            headers=auth_headers(bob["access_token"]),
            json={"status": "completed"},
        ).status_code
        == 403
    )
    assert (
        client.delete(
            f"/api/v1/tasks/{task_id}", headers=auth_headers(bob["access_token"])
        ).status_code
        == 403
    )

    # Alice can update and delete
    patch_res = client.patch(
        f"/api/v1/tasks/{task_id}",
        headers=auth_headers(alice["access_token"]),
        json={"status": "completed"},
    )
    assert patch_res.status_code == 200
    assert patch_res.json()["status"] == "completed"

    assert (
        client.delete(
            f"/api/v1/tasks/{task_id}", headers=auth_headers(alice["access_token"])
        ).status_code
        == 204
    )
    assert (
        client.get(f"/api/v1/tasks/{task_id}", headers=auth_headers(alice["access_token"])).status_code
        == 404
    )


def test_task_filtering_nullable_updates_and_blank_title_validation(client: TestClient) -> None:
    alice = register_and_login(client, email="alice-task-filters@example.com")

    blank_res = client.post(
        "/api/v1/tasks",
        headers=auth_headers(alice["access_token"]),
        json={"title": "   ", "priority": "medium"},
    )
    assert blank_res.status_code == 400
    assert blank_res.json()["error"]["code"] == "INVALID_TASK_TITLE"

    t1 = client.post(
        "/api/v1/tasks",
        headers=auth_headers(alice["access_token"]),
        json={
            "title": "Prepare leave review",
            "description": "Initial notes",
            "reminder": "15:00",
            "priority": "high",
            "status": "upcoming",
            "due_date": "2026-12-05",
            "tags": ["hr"],
        },
    )
    assert t1.status_code == 201
    t1_id = t1.json()["id"]

    t2 = client.post(
        "/api/v1/tasks",
        headers=auth_headers(alice["access_token"]),
        json={"title": "Refactor router", "priority": "low", "status": "today"},
    )
    assert t2.status_code == 201

    filtered = client.get(
        "/api/v1/tasks?status=upcoming&priority=high&q=leave",
        headers=auth_headers(alice["access_token"]),
    )
    assert filtered.status_code == 200
    assert filtered.json()["total"] == 1
    assert filtered.json()["items"][0]["id"] == t1_id

    cleared = client.patch(
        f"/api/v1/tasks/{t1_id}",
        headers=auth_headers(alice["access_token"]),
        json={"description": None, "reminder": None},
    )
    assert cleared.status_code == 200
    assert cleared.json()["description"] is None
    assert cleared.json()["reminder"] is None
