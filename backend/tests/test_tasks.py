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
