from fastapi.testclient import TestClient

from tests.conftest import auth_headers, register_and_login


def test_workflows_seed_crud_and_user_isolation(client: TestClient) -> None:
    alice = register_and_login(client, email="alice-wf@example.com")
    bob = register_and_login(client, email="bob-wf@example.com")

    list_res = client.get("/api/v1/workflows", headers=auth_headers(alice["access_token"]))
    assert list_res.status_code == 200
    body = list_res.json()
    assert body["total"] == 2
    names = {item["name"] for item in body["items"]}
    assert "Research & Memory Briefing" in names
    assert "Knowledge RAG & Approval Pipeline" in names

    # Create a custom workflow
    create_res = client.post(
        "/api/v1/workflows",
        headers=auth_headers(alice["access_token"]),
        json={
            "name": "Quick Location Check",
            "description": "Fetch location and summarize",
            "model": "gemini-2.5-flash",
            "nodes": [
                {
                    "id": "n1",
                    "kind": "trigger",
                    "title": "Start",
                    "subtitle": "Prompt input",
                    "position": {"x": 20, "y": 80},
                    "config": {},
                },
                {
                    "id": "n2",
                    "kind": "tool",
                    "title": "Location Lookup",
                    "subtitle": "get_current_location",
                    "position": {"x": 280, "y": 80},
                    "config": {"tool_id": "get_current_location"},
                },
                {
                    "id": "n3",
                    "kind": "agent",
                    "title": "Summarizer",
                    "subtitle": "Gemini response",
                    "position": {"x": 540, "y": 80},
                    "config": {"prompt": "Summarize the detected location cleanly."},
                },
            ],
            "edges": [
                {"id": "e1", "source": "n1", "target": "n2", "animated": True},
                {"id": "e2", "source": "n2", "target": "n3", "animated": True},
            ],
            "enabled": True,
        },
    )
    assert create_res.status_code == 201, create_res.text
    wf_id = create_res.json()["id"]

    # Bob cannot read, update, or delete Alice's workflow
    assert (
        client.get(
            f"/api/v1/workflows/{wf_id}",
            headers=auth_headers(bob["access_token"]),
        ).status_code
        == 403
    )
    assert (
        client.patch(
            f"/api/v1/workflows/{wf_id}",
            headers=auth_headers(bob["access_token"]),
            json={"name": "Hijack"},
        ).status_code
        == 403
    )
    assert (
        client.delete(
            f"/api/v1/workflows/{wf_id}",
            headers=auth_headers(bob["access_token"]),
        ).status_code
        == 403
    )

    # Alice can update and run custom workflow
    patch_res = client.patch(
        f"/api/v1/workflows/{wf_id}",
        headers=auth_headers(alice["access_token"]),
        json={"name": "Updated Location Flow", "enabled": False},
    )
    assert patch_res.status_code == 200
    assert patch_res.json()["name"] == "Updated Location Flow"
    assert patch_res.json()["enabled"] is False

    # Disabled workflow refuses run
    disabled_run = client.post(
        f"/api/v1/workflows/{wf_id}/run",
        headers=auth_headers(alice["access_token"]),
        json={"input_text": "Where am I right now?"},
    )
    assert disabled_run.status_code == 400
    assert disabled_run.json()["error"]["code"] == "WORKFLOW_DISABLED"

    # Re-enable, run, then delete
    client.patch(
        f"/api/v1/workflows/{wf_id}",
        headers=auth_headers(alice["access_token"]),
        json={"enabled": True},
    )
    run_res = client.post(
        f"/api/v1/workflows/{wf_id}/run",
        headers=auth_headers(alice["access_token"]),
        json={
            "input_text": "Where am I right now?",
            "client_timezone": "Asia/Kolkata",
        },
    )
    assert run_res.status_code == 200, run_res.text
    run_body = run_res.json()
    assert run_body["status"] == "completed"
    assert run_body["tool_calls"][0]["tool_name"] == "get_current_location"
    assert run_body["node_states"]["n2"]["status"] == "completed"
    assert run_body["node_states"]["n3"]["status"] == "completed"

    del_res = client.delete(
        f"/api/v1/workflows/{wf_id}",
        headers=auth_headers(alice["access_token"]),
    )
    assert del_res.status_code == 204


def test_starter_workflow_execution_and_approval_resume(client: TestClient) -> None:
    alice = register_and_login(client, email="alice-wf-run@example.com")

    # Seed a memory so the memory node recalls workspace context
    mem_res = client.post(
        "/api/v1/memories",
        headers=auth_headers(alice["access_token"]),
        json={
            "content": "Alice prefers FastAPI backends and concise technical briefings.",
            "category": "preferences",
            "related_entities": ["FastAPI"],
            "confidence": 95,
        },
    )
    assert mem_res.status_code == 201

    workflows = client.get(
        "/api/v1/workflows",
        headers=auth_headers(alice["access_token"]),
    ).json()["items"]
    briefing_wf = next(w for w in workflows if w["name"] == "Research & Memory Briefing")
    approval_wf = next(w for w in workflows if w["name"] == "Knowledge RAG & Approval Pipeline")

    # Execute Research & Memory Briefing
    brief_run = client.post(
        f"/api/v1/workflows/{briefing_wf['id']}/run",
        headers=auth_headers(alice["access_token"]),
        json={"input_text": "FastAPI async best practices"},
    )
    assert brief_run.status_code == 200, brief_run.text
    brief_data = brief_run.json()
    assert brief_data["status"] == "completed"
    assert brief_data["output_text"]
    assert len(brief_data["logs"]) >= 4
    assert any(tc["tool_name"] in {"web_search", "google_search"} for tc in brief_data["tool_calls"])
    assert any(c["source_type"] == "memory" for c in brief_data["citations"])
    assert brief_data["node_states"]["n-output"]["status"] == "completed"

    # Execute Knowledge RAG & Approval Pipeline -> pauses at approval gate
    paused_res = client.post(
        f"/api/v1/workflows/{approval_wf['id']}/run",
        headers=auth_headers(alice["access_token"]),
        json={"input_text": "Summarize FastAPI architecture notes"},
    )
    assert paused_res.status_code == 200, paused_res.text
    paused = paused_res.json()
    assert paused["status"] == "waiting_approval"
    assert paused["pending_node_id"] == "k-approval"
    assert paused["node_states"]["k-approval"]["status"] == "waiting_approval"
    assert "k-output" not in paused["node_states"]

    # Approve and resume downstream output node
    approved_res = client.post(
        f"/api/v1/workflows/{approval_wf['id']}/runs/{paused['id']}/approve",
        headers=auth_headers(alice["access_token"]),
        json={"approved": True, "note": "Verified by reviewer"},
    )
    assert approved_res.status_code == 200, approved_res.text
    resumed = approved_res.json()
    assert resumed["status"] == "completed"
    assert resumed["pending_node_id"] is None
    assert resumed["node_states"]["k-approval"]["status"] == "completed"
    assert resumed["node_states"]["k-output"]["status"] == "completed"

    # Second paused run can be rejected
    paused_again = client.post(
        f"/api/v1/workflows/{approval_wf['id']}/run",
        headers=auth_headers(alice["access_token"]),
        json={"input_text": "Draft another summary"},
    ).json()
    rejected_res = client.post(
        f"/api/v1/workflows/{approval_wf['id']}/runs/{paused_again['id']}/approve",
        headers=auth_headers(alice["access_token"]),
        json={"approved": False, "note": "Needs more citations"},
    )
    assert rejected_res.status_code == 200
    assert rejected_res.json()["status"] == "rejected"
    assert rejected_res.json()["node_states"]["k-approval"]["status"] == "error"

    # Run history persisted cleanly
    history_res = client.get(
        f"/api/v1/workflows/{approval_wf['id']}/runs",
        headers=auth_headers(alice["access_token"]),
    )
    assert history_res.status_code == 200
    assert len(history_res.json()) == 2
