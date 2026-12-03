from __future__ import annotations

import json
import os
from urllib.parse import parse_qs, urlsplit

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from kairo_api.ai.integrations.github.client import (
    TRUSTED_GITHUB_MCP_ENDPOINT,
    DiscoveredMcpToolDef,
    GitHubAccountInfo,
    GitHubMcpCallResult,
    GitHubMcpClient,
    GitHubMcpServerInfo,
    redact_secrets,
    validate_trusted_github_endpoint,
)
from kairo_api.ai.integrations.github.oauth import (
    OAuthTokenBundle,
    build_github_authorize_url,
    verify_and_consume_oauth_state,
)
from kairo_api.ai.integrations.github.tool_adapter import (
    classify_permission,
    sanitize_schema_for_gemini,
)
from kairo_api.config import get_settings
from kairo_api.db import SessionLocal
from kairo_api.errors import AppError
from kairo_api.models import (
    McpActivityLog,
    McpCredential,
    McpDiscoveredTool,
    McpIntegration,
)
from kairo_api.security import decrypt_secret
from tests.conftest import auth_headers, register_and_login


def _sample_discovered_tools() -> list[DiscoveredMcpToolDef]:
    return [
        DiscoveredMcpToolDef(
            name="search_repositories",
            description="Search public and private GitHub repositories.",
            input_schema={
                "$schema": "https://json-schema.org/draft/2020-12/schema",
                "type": "object",
                "additionalProperties": False,
                "properties": {
                    "query": {"type": "string", "description": "Search query"},
                },
                "required": ["query"],
            },
            annotations={"readOnlyHint": True},
        ),
        DiscoveredMcpToolDef(
            name="get_file_contents",
            description="Read contents of a file inside a repository.",
            input_schema={
                "type": "object",
                "properties": {
                    "owner": {"type": "string"},
                    "repo": {"type": "string"},
                    "path": {"type": "string"},
                },
                "required": ["owner", "repo", "path"],
            },
            annotations={"readOnlyHint": True},
        ),
        DiscoveredMcpToolDef(
            name="create_issue",
            description="Create a new GitHub issue in a repository.",
            input_schema={
                "type": "object",
                "properties": {
                    "owner": {"type": "string"},
                    "repo": {"type": "string"},
                    "title": {"type": "string"},
                },
                "required": ["owner", "repo", "title"],
            },
            annotations={"readOnlyHint": False},
        ),
        DiscoveredMcpToolDef(
            name="delete_file",
            description="Delete a file from a repository.",
            input_schema={
                "type": "object",
                "properties": {
                    "owner": {"type": "string"},
                    "repo": {"type": "string"},
                    "path": {"type": "string"},
                },
                "required": ["owner", "repo", "path"],
            },
            annotations={"destructiveHint": True},
        ),
    ]


def test_trusted_endpoint_redaction_and_gemini_schema_conversion() -> None:
    assert validate_trusted_github_endpoint(TRUSTED_GITHUB_MCP_ENDPOINT) == TRUSTED_GITHUB_MCP_ENDPOINT
    with pytest.raises(AppError) as bad_url:
        validate_trusted_github_endpoint("https://evil.example.com/mcp/")
    assert bad_url.value.code == "UNTRUSTED_MCP_ENDPOINT"

    redacted = redact_secrets("Auth failed with Bearer ghp_SecretToken123456 and github_pat_12345ABCDEF")
    assert "SecretToken123456" not in redacted
    assert "12345ABCDEF" not in redacted
    assert "[REDACTED]" in redacted

    assert classify_permission("search_repositories", {"readOnlyHint": True}) == "read"
    assert classify_permission("create_issue") == "write"
    assert classify_permission("delete_file", {"destructiveHint": True}) == "admin"

    cleaned = sanitize_schema_for_gemini(
        {
            "$schema": "https://json-schema.org/draft/2020-12/schema",
            "type": "object",
            "additionalProperties": False,
            "properties": {
                "query": {"anyOf": [{"type": "string"}, {"type": "null"}]},
            },
        }
    )
    assert "$schema" not in cleaned
    assert "additionalProperties" not in cleaned
    assert cleaned["properties"]["query"]["type"] == "string"


def test_github_connect_discovery_permissions_isolation_and_disconnect(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    alice = register_and_login(client, email="alice-gh@example.com")
    bob = register_and_login(client, email="bob-gh@example.com")
    raw_pat = "github_pat_TestTokenValue1234567890"

    # Initial unconnected overview
    overview = client.get("/api/v1/integrations", headers=auth_headers(alice["access_token"]))
    assert overview.status_code == 200
    ov_data = overview.json()
    assert len(ov_data["built_in"]) == 3
    assert ov_data["github"]["connection_status"] == "not_connected"
    assert ov_data["mcp_endpoint"] == TRUSTED_GITHUB_MCP_ENDPOINT

    readonly_seen: list[bool] = []

    def fake_verify(self, token: str):
        assert token == raw_pat
        return GitHubAccountInfo(
            login="octo-alice",
            display_name="Alice Octocat",
            avatar_url="https://avatars.githubusercontent.com/u/1?v=4",
            scopes=["repo"],
        )

    def fake_discover(self, token: str, *, readonly: bool = False):
        assert token == raw_pat
        readonly_seen.append(readonly)
        return (
            GitHubMcpServerInfo(
                server_name="GitHub MCP Server",
                server_version="1.0.0",
                protocol_version="2025-03-26",
            ),
            _sample_discovered_tools(),
        )

    monkeypatch.setattr(GitHubMcpClient, "verify_github_account", fake_verify)
    monkeypatch.setattr(GitHubMcpClient, "initialize_and_list_tools", fake_discover)

    connect_res = client.post(
        "/api/v1/integrations/github/connect",
        headers=auth_headers(alice["access_token"]),
        json={"token": raw_pat, "readonly_mode": True},
    )
    assert connect_res.status_code == 200, connect_res.text
    detail = connect_res.json()
    assert readonly_seen == [True]
    assert detail["integration"]["connection_status"] == "connected"
    assert detail["integration"]["account_identifier"] == "octo-alice"
    assert detail["integration"]["available_tools_count"] == 4
    # Only the 2 read-only tools are enabled by default; write/admin remain disabled
    assert detail["integration"]["enabled_tools_count"] == 2
    assert raw_pat not in json.dumps(detail)

    # Credential is Fernet-encrypted in DB and decryptable
    with SessionLocal() as db:
        cred_row = db.scalar(select(McpCredential))
        assert cred_row is not None
        assert cred_row.encrypted_access_token != raw_pat
        assert decrypt_secret(cred_row.encrypted_access_token) == raw_pat

    tools = detail["tools"]
    search_tool = next(t for t in tools if t["tool_name"] == "search_repositories")
    create_issue_tool = next(t for t in tools if t["tool_name"] == "create_issue")
    delete_tool = next(t for t in tools if t["tool_name"] == "delete_file")
    assert search_tool["enabled"] is True
    assert create_issue_tool["enabled"] is False
    assert delete_tool["enabled"] is False

    # Write tool cannot be enabled while readonly_mode=True
    blocked_toggle = client.patch(
        f"/api/v1/integrations/github/tools/{create_issue_tool['id']}",
        headers=auth_headers(alice["access_token"]),
        json={"enabled": True},
    )
    assert blocked_toggle.status_code == 400
    assert blocked_toggle.json()["error"]["code"] == "MCP_READONLY_MODE_ACTIVE"

    # Bob cannot access, toggle, or disconnect Alice's GitHub integration
    bob_overview = client.get("/api/v1/integrations", headers=auth_headers(bob["access_token"])).json()
    assert bob_overview["github"]["connection_status"] == "not_connected"

    # Disconnect removes integration, encrypted credential, and discovered tools
    disc_res = client.post(
        "/api/v1/integrations/github/disconnect",
        headers=auth_headers(alice["access_token"]),
    )
    assert disc_res.status_code == 200
    assert disc_res.json()["connection_status"] == "not_connected"

    with SessionLocal() as db:
        assert db.scalar(select(McpIntegration)) is None
        assert db.scalar(select(McpCredential)) is None
        assert db.scalar(select(McpDiscoveredTool)) is None


def test_github_connection_errors_and_empty_discovery(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    alice = register_and_login(client, email="alice-gh-err@example.com")

    def fail_auth(self, token: str):
        del token
        raise AppError(
            code="GITHUB_INVALID_CREDENTIALS",
            message="GitHub rejected the supplied token",
            status_code=401,
        )

    monkeypatch.setattr(GitHubMcpClient, "verify_github_account", fail_auth)
    res_auth = client.post(
        "/api/v1/integrations/github/connect",
        headers=auth_headers(alice["access_token"]),
        json={"token": "github_pat_InvalidSecret000"},
    )
    assert res_auth.status_code == 401
    assert "InvalidSecret000" not in res_auth.text

    def ok_account(self, token: str):
        del token
        return GitHubAccountInfo(login="alice", display_name="Alice")

    def timeout_mcp(self, token: str, *, readonly: bool = False):
        del token, readonly
        raise AppError(code="MCP_TIMEOUT", message="GitHub MCP timed out", status_code=504)

    monkeypatch.setattr(GitHubMcpClient, "verify_github_account", ok_account)
    monkeypatch.setattr(GitHubMcpClient, "initialize_and_list_tools", timeout_mcp)
    res_timeout = client.post(
        "/api/v1/integrations/github/connect",
        headers=auth_headers(alice["access_token"]),
        json={"token": "github_pat_ValidLooking000"},
    )
    assert res_timeout.status_code == 504
    assert res_timeout.json()["error"]["code"] == "MCP_TIMEOUT"

    # Empty tool discovery still creates connected record with 0 tools cleanly
    monkeypatch.setattr(
        GitHubMcpClient,
        "initialize_and_list_tools",
        lambda self, token, *, readonly=False: (
            GitHubMcpServerInfo(server_name="GitHub MCP", server_version="1.0", protocol_version="2025-03-26"),
            [],
        ),
    )
    res_empty = client.post(
        "/api/v1/integrations/github/connect",
        headers=auth_headers(alice["access_token"]),
        json={"token": "github_pat_ValidLooking000"},
    )
    assert res_empty.status_code == 200
    assert res_empty.json()["integration"]["connection_status"] == "connected"
    assert res_empty.json()["tools"] == []


def test_github_mcp_assistant_execution_validation_and_write_confirmation(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    alice = register_and_login(client, email="alice-gh-chat@example.com")
    bob = register_and_login(client, email="bob-gh-chat@example.com")

    monkeypatch.setattr(
        GitHubMcpClient,
        "verify_github_account",
        lambda self, token: GitHubAccountInfo(login="alice-dev", display_name="Alice Dev"),
    )
    monkeypatch.setattr(
        GitHubMcpClient,
        "initialize_and_list_tools",
        lambda self, token, *, readonly=False: (
            GitHubMcpServerInfo(server_name="GitHub MCP", server_version="1.0", protocol_version="2025-03-26"),
            _sample_discovered_tools(),
        ),
    )

    executed_calls: list[tuple[str, dict, bool]] = []

    def fake_call_tool(self, token: str, *, tool_name: str, arguments: dict, readonly: bool = True):
        del token
        executed_calls.append((tool_name, arguments, readonly))
        if tool_name == "search_repositories":
            return GitHubMcpCallResult(
                is_error=False,
                text="Found repo: nithish-dev-03/kairo-personal-ai-workspace",
            )
        if tool_name == "create_issue":
            return GitHubMcpCallResult(
                is_error=False,
                text="Created issue #42 on octocat/hello-world",
            )
        return GitHubMcpCallResult(is_error=True, text="Unexpected MCP failure")

    monkeypatch.setattr(GitHubMcpClient, "call_tool", fake_call_tool)

    # Connect Alice
    connect_res = client.post(
        "/api/v1/integrations/github/connect",
        headers=auth_headers(alice["access_token"]),
        json={"token": "github_pat_ChatTestSecret1234", "readonly_mode": True},
    )
    assert connect_res.status_code == 200
    tools = connect_res.json()["tools"]
    create_issue_tool = next(t for t in tools if t["tool_name"] == "create_issue")

    conv = client.post(
        "/api/v1/conversations",
        headers=auth_headers(alice["access_token"]),
        json={"title": "GitHub Repo Chat", "model": "test-model"},
    ).json()

    # 1. Read-only GitHub MCP query executes seamlessly with X-MCP-Readonly enforced
    chat_read = client.post(
        "/api/v1/chat",
        headers=auth_headers(alice["access_token"]),
        json={
            "conversation_id": conv["id"],
            "message": "Search my GitHub repositories for kairo",
            "model": "test-model",
        },
    )
    assert chat_read.status_code == 200, chat_read.text
    read_body = chat_read.json()
    assert "kairo-personal-ai-workspace" in read_body["content"]
    assert any(tc["tool_name"] == "GitHub · search_repositories" for tc in read_body["tool_calls"])
    assert executed_calls[-1] == (
        "search_repositories",
        {"query": "Search my GitHub repositories for kairo"},
        True,
    )

    # 2. Bob cannot use Alice's connected GitHub tools
    bob_conv = client.post(
        "/api/v1/conversations",
        headers=auth_headers(bob["access_token"]),
        json={"title": "Bob Chat", "model": "test-model"},
    ).json()
    bob_chat = client.post(
        "/api/v1/chat",
        headers=auth_headers(bob["access_token"]),
        json={
            "conversation_id": bob_conv["id"],
            "message": "Search GitHub repositories",
            "model": "test-model",
        },
    )
    assert bob_chat.status_code == 200
    assert bob_chat.json()["tool_calls"] == []

    # 3. Disable readonly_mode & explicitly enable create_issue write tool
    assert (
        client.patch(
            "/api/v1/integrations/github/settings",
            headers=auth_headers(alice["access_token"]),
            json={"readonly_mode": False},
        ).status_code
        == 200
    )
    assert (
        client.patch(
            f"/api/v1/integrations/github/tools/{create_issue_tool['id']}",
            headers=auth_headers(alice["access_token"]),
            json={"enabled": True},
        ).status_code
        == 200
    )

    # Write tool pauses for explicit confirmation BEFORE hitting GitHub MCP
    before_calls = len(executed_calls)
    write_pause = client.post(
        "/api/v1/chat",
        headers=auth_headers(alice["access_token"]),
        json={
            "conversation_id": conv["id"],
            "message": "Create a GitHub issue for testing",
            "model": "test-model",
        },
    )
    assert write_pause.status_code == 200
    pause_body = write_pause.json()
    assert len(executed_calls) == before_calls  # DID NOT execute unconfirmed!
    assert len(pause_body["pending_confirmations"]) == 1
    confirm_token = pause_body["pending_confirmations"][0]["token"]

    # Supplying the signed confirmation token executes the write tool once cleanly
    write_confirmed = client.post(
        "/api/v1/chat",
        headers=auth_headers(alice["access_token"]),
        json={
            "conversation_id": conv["id"],
            "message": "Create a GitHub issue for testing",
            "model": "test-model",
            "approved_action_tokens": [confirm_token],
        },
    )
    assert write_confirmed.status_code == 200
    assert "Created issue #42" in write_confirmed.json()["content"]
    assert write_confirmed.json()["pending_confirmations"] == []
    assert executed_calls[-1][0] == "create_issue"
    assert executed_calls[-1][2] is False  # readonly=False for confirmed write

    # Replaying the exact same single-use confirmation token MUST be rejected into confirmation_required again
    replay_res = client.post(
        "/api/v1/chat",
        headers=auth_headers(alice["access_token"]),
        json={
            "conversation_id": conv["id"],
            "message": "Create a GitHub issue for testing",
            "model": "test-model",
            "approved_action_tokens": [confirm_token],
        },
    )
    assert replay_res.status_code == 200
    assert len(replay_res.json()["pending_confirmations"]) == 1


def test_github_oauth_pkce_state_validation_and_callback(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    alice = register_and_login(client, email="alice-gh-oauth@example.com")

    # Without env client_id/secret, authorize endpoint safely reports configured=False
    unconfigured = client.get(
        "/api/v1/integrations/github/oauth/authorize",
        headers=auth_headers(alice["access_token"]),
    )
    assert unconfigured.status_code == 200
    assert unconfigured.json()["configured"] is False

    # Configure OAuth client env vars cleanly
    monkeypatch.setenv("GITHUB_OAUTH_CLIENT_ID", "Iv1.testclientid")
    monkeypatch.setenv("GITHUB_OAUTH_CLIENT_SECRET", "test-client-secret-value")
    get_settings.cache_clear()
    try:
        auth_res = client.get(
            "/api/v1/integrations/github/oauth/authorize",
            headers=auth_headers(alice["access_token"]),
        )
        assert auth_res.status_code == 200
        auth_body = auth_res.json()
        assert auth_body["configured"] is True
        parsed_auth = urlsplit(auth_body["authorize_url"])
        qs = parse_qs(parsed_auth.query)
        assert qs["code_challenge_method"] == ["S256"]
        assert qs["client_id"] == ["Iv1.testclientid"]
        state_val = qs["state"][0]

        # Test PKCE state helper + replay protection directly
        verifier, _redir, _ret = verify_and_consume_oauth_state(
            state_val,
            user_id=alice["user"]["id"],
            workspace_id=alice["user"]["workspace_id"],
        )
        assert verifier
        with pytest.raises(AppError) as replay_err:
            verify_and_consume_oauth_state(
                state_val,
                user_id=alice["user"]["id"],
                workspace_id=alice["user"]["workspace_id"],
            )
        assert replay_err.value.code == "OAUTH_STATE_REPLAYED"

        # Fresh state executes /oauth/callback cleanly
        fresh_url = build_github_authorize_url(
            user_id=alice["user"]["id"],
            workspace_id=alice["user"]["workspace_id"],
        )
        fresh_state = parse_qs(urlsplit(fresh_url).query)["state"][0]

        monkeypatch.setattr(
            "kairo_api.ai.integrations.github.service.exchange_code_for_token",
            lambda **_kw: OAuthTokenBundle(
                access_token="gho_OAuthToken123456",
                refresh_token="ghr_Refresh123",
                scopes=["read:user", "repo"],
            ),
        )
        monkeypatch.setattr(
            GitHubMcpClient,
            "verify_github_account",
            lambda self, token: GitHubAccountInfo(login="oauth-alice", display_name="OAuth Alice"),
        )
        monkeypatch.setattr(
            GitHubMcpClient,
            "initialize_and_list_tools",
            lambda self, token, *, readonly=False: (
                GitHubMcpServerInfo(server_name="GitHub MCP", server_version="1.0", protocol_version="2025-03-26"),
                _sample_discovered_tools(),
            ),
        )

        cb_res = client.get(
            "/api/v1/integrations/github/oauth/callback",
            headers=auth_headers(alice["access_token"]),
            params={"code": "valid-oauth-code", "state": fresh_state},
        )
        assert cb_res.status_code == 200
        cb_body = cb_res.json()
        assert cb_body["integration"]["authentication_type"] == "oauth"
        assert cb_body["integration"]["account_identifier"] == "oauth-alice"
        assert "gho_OAuthToken123456" not in json.dumps(cb_body)
    finally:
        get_settings.cache_clear()


def test_github_token_rotation_and_disconnect_with_activity_and_delete_alias(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    alice = register_and_login(client, email="alice-rotate@example.com")

    monkeypatch.setattr(
        GitHubMcpClient,
        "verify_github_account",
        lambda self, token: GitHubAccountInfo(login="alice-rotate", display_name="Alice Rotate"),
    )
    monkeypatch.setattr(
        GitHubMcpClient,
        "initialize_and_list_tools",
        lambda self, token, *, readonly=False: (
            GitHubMcpServerInfo(server_name="GitHub MCP", server_version="1.0", protocol_version="2025-03-26"),
            _sample_discovered_tools(),
        ),
    )

    connect_res = client.post(
        "/api/v1/integrations/github/connect",
        headers=auth_headers(alice["access_token"]),
        json={"token": "github_pat_FirstSecret000", "readonly_mode": False},
    )
    assert connect_res.status_code == 200
    integration_id = connect_res.json()["integration"]["id"]

    with SessionLocal() as db:
        db.add(
            McpActivityLog(
                workspace_id=alice["user"]["workspace_id"],
                user_id=alice["user"]["id"],
                integration_id=integration_id,
                tool_name="search_repositories",
                permission="read",
                status="success",
                summary="Listed repositories.",
                duration_ms=42,
            )
        )
        db.commit()

    # Rotate token cleanly in-place
    rotate_res = client.post(
        "/api/v1/integrations/github/connect",
        headers=auth_headers(alice["access_token"]),
        json={"token": "github_pat_RotatedSecret999", "readonly_mode": False},
    )
    assert rotate_res.status_code == 200
    assert "github_pat_RotatedSecret999" not in json.dumps(rotate_res.json())

    with SessionLocal() as db:
        integrations = db.scalars(select(McpIntegration)).all()
        credentials = db.scalars(select(McpCredential)).all()
        assert len(integrations) == 1
        assert len(credentials) == 1
        assert decrypt_secret(credentials[0].encrypted_access_token) == "github_pat_RotatedSecret999"

    # Disconnect via REST DELETE alias removes integration + credential + tools + activity logs
    del_res = client.delete(
        "/api/v1/integrations/github",
        headers=auth_headers(alice["access_token"]),
    )
    assert del_res.status_code == 200
    assert del_res.json()["connection_status"] == "not_connected"

    with SessionLocal() as db:
        assert db.scalar(select(McpIntegration)) is None
        assert db.scalar(select(McpCredential)) is None
        assert db.scalar(select(McpDiscoveredTool)) is None
        assert db.scalar(select(McpActivityLog)) is None


@pytest.mark.skipif(
    not os.getenv("KAIRO_GITHUB_MCP_SMOKE_TOKEN"),
    reason="Set KAIRO_GITHUB_MCP_SMOKE_TOKEN to run live GitHub remote MCP smoke test.",
)
def test_optional_live_github_mcp_smoke() -> None:
    token = os.environ["KAIRO_GITHUB_MCP_SMOKE_TOKEN"]
    client = GitHubMcpClient()
    account = client.verify_github_account(token)
    assert account.login
    server_info, tools = client.initialize_and_list_tools(token, readonly=True)
    assert server_info.server_name
    assert len(tools) >= 1
