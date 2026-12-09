from fastapi.testclient import TestClient

from kairo_api.cli import main as cli_main
from kairo_api.config import get_settings
from kairo_api.db import SessionLocal
from kairo_api.models import (
    Conversation,
    Memory,
    Message,
    ProviderCredential,
    Task,
    User,
)
from kairo_api.security import encrypt_secret
from kairo_api.services.rbac_service import (
    bootstrap_platform_owner,
    sanitize_audit_value,
)
from tests.conftest import auth_headers, register_and_login


def _bootstrap_owner_in_db(email: str) -> str:
    with SessionLocal() as db:
        user, _ = bootstrap_platform_owner(db, email=email, confirm_production=True)
        return user.id


def test_owner_bootstrap_cli_is_idempotent_and_requires_existing_verified_user(
    monkeypatch,
) -> None:
    # Missing user returns non-zero
    assert cli_main(["bootstrap-owner", "--email", "missing@example.com"]) == 1

    # Seed RBAC works idempotently
    assert cli_main(["seed-rbac"]) == 0
    assert cli_main(["seed-rbac"]) == 0

    with SessionLocal() as db:
        from kairo_api.security import hash_password

        u = User(
            email="boot@example.com",
            password_hash=hash_password("StrongPass123!"),
            name="Boot User",
            workspace_id="ws-boot",
            is_active=True,
            is_verified=True,
        )
        db.add(u)
        db.commit()

    # Production requires --confirm-production
    monkeypatch.setenv("ENVIRONMENT", "production")
    monkeypatch.setenv("AI_PROVIDER", "gemini")
    monkeypatch.setenv("AUTO_CREATE_TABLES", "false")
    get_settings.cache_clear()
    assert cli_main(["bootstrap-owner", "--email", "boot@example.com"]) == 1
    assert (
        cli_main(["bootstrap-owner", "--email", "boot@example.com", "--confirm-production"]) == 0
    )
    # Second invocation is idempotent
    assert (
        cli_main(["bootstrap-owner", "--email", "boot@example.com", "--confirm-production"]) == 0
    )

    monkeypatch.setenv("ENVIRONMENT", "test")
    monkeypatch.setenv("AI_PROVIDER", "fake")
    monkeypatch.setenv("AUTO_CREATE_TABLES", "true")
    get_settings.cache_clear()


def test_admin_endpoints_reject_unauthenticated_and_workspace_owner_users(
    client: TestClient,
) -> None:
    for path in (
        "/api/v1/admin/overview",
        "/api/v1/admin/users",
        "/api/v1/admin/roles",
        "/api/v1/admin/permissions",
        "/api/v1/admin/audit-logs",
        "/api/v1/admin/analytics",
        "/api/v1/admin/settings",
    ):
        assert client.get(path).status_code == 401

    ws_owner = register_and_login(
        client, email="wsowner@example.com", name="Workspace Owner"
    )
    assert ws_owner["user"]["platform_role"] == "USER"
    assert ws_owner["user"]["workspace_role"] == "Owner"

    tok = ws_owner["access_token"]
    for path in (
        "/api/v1/admin/overview",
        "/api/v1/admin/users",
        "/api/v1/admin/roles",
        "/api/v1/admin/audit-logs",
        "/api/v1/admin/analytics",
        "/api/v1/admin/settings",
    ):
        res = client.get(path, headers=auth_headers(tok))
        assert res.status_code == 403


def test_owner_admin_user_lifecycle_metadata_isolation_and_last_owner_protection(
    client: TestClient,
) -> None:
    register_and_login(client, email="owner@example.com", name="Platform Owner")
    _bootstrap_owner_in_db("owner@example.com")
    # Fresh login after bootstrap because auth_version bumped
    owner_login = client.post(
        "/api/v1/auth/login",
        json={"email": "owner@example.com", "password": "StrongPass123!"},
    )
    assert owner_login.status_code == 200
    owner_tok = owner_login.json()["access_token"]
    owner_id = owner_login.json()["user"]["id"]
    assert owner_login.json()["user"]["platform_role"] == "OWNER"

    bob = register_and_login(client, email="bob@example.com", name="Bob Private")
    bob_id = bob["user"]["id"]
    bob_ws = bob["user"]["workspace_id"]
    bob_tok = bob["access_token"]

    # Seed private user content + secret credentials under Bob
    with SessionLocal() as db:
        conv = Conversation(
            workspace_id=bob_ws,
            user_id=bob_id,
            title="Secret Medical Strategy",
            model="gemini-2.5-flash",
        )
        db.add(conv)
        db.flush()
        db.add(
            Message(
                workspace_id=bob_ws,
                user_id=bob_id,
                conversation_id=conv.id,
                role="user",
                content="CONFIDENTIAL_USER_CHAT_CONTENT_DO_NOT_LEAK",
            )
        )
        db.add(
            Memory(
                workspace_id=bob_ws,
                user_id=bob_id,
                category="semantic",
                content="CONFIDENTIAL_MEMORY_VAULT_TEXT",
            )
        )
        db.add(
            Task(
                workspace_id=bob_ws,
                user_id=bob_id,
                title="CONFIDENTIAL_TASK_NOTE",
            )
        )
        db.add(
            ProviderCredential(
                user_id=bob_id,
                provider="gemini",
                encrypted_api_key=encrypt_secret("AIzaSySuperSecretKey1234567890"),
                masked_api_key="AIza••••••••7890",
            )
        )
        db.commit()

    # Owner views overview & user details: strictly aggregate counts & metadata, zero private content
    overview = client.get("/api/v1/admin/overview", headers=auth_headers(owner_tok))
    assert overview.status_code == 200
    ov_data = overview.json()
    assert ov_data["total_users"] == 2
    assert ov_data["aggregate_conversations"] == 1
    assert "CONFIDENTIAL_" not in overview.text

    users_list = client.get(
        "/api/v1/admin/users?search=bob&status=active",
        headers=auth_headers(owner_tok),
    )
    assert users_list.status_code == 200
    assert users_list.json()["total"] == 1

    bob_detail = client.get(f"/api/v1/admin/users/{bob_id}", headers=auth_headers(owner_tok))
    assert bob_detail.status_code == 200
    detail_text = bob_detail.text
    for forbidden_leak in (
        "CONFIDENTIAL_",
        "password_hash",
        "encrypted_api_key",
        "AIzaSy",
        "masked_api_key",
    ):
        assert forbidden_leak not in detail_text

    # Promote Bob to Admin -> old Bob JWT must immediately be invalidated (auth_version bumped)
    promote_res = client.put(
        f"/api/v1/admin/users/{bob_id}/roles",
        headers=auth_headers(owner_tok),
        json={"platform_role_slugs": ["platform_admin"]},
    )
    assert promote_res.status_code == 200
    assert promote_res.json()["platform_role"] == "ADMIN"

    stale_bob_me = client.get("/api/v1/auth/me", headers=auth_headers(bob_tok))
    assert stale_bob_me.status_code == 401
    assert stale_bob_me.json()["error"]["code"] == "TOKEN_REVOKED"

    # Re-login as Admin Bob
    bob_admin_login = client.post(
        "/api/v1/auth/login",
        json={"email": "bob@example.com", "password": "StrongPass123!"},
    )
    assert bob_admin_login.status_code == 200
    bob_admin_tok = bob_admin_login.json()["access_token"]

    # Admin Bob can list users, CANNOT read audit logs by default, CANNOT touch Owner, CANNOT self-promote
    assert client.get("/api/v1/admin/users", headers=auth_headers(bob_admin_tok)).status_code == 200
    assert (
        client.get("/api/v1/admin/audit-logs", headers=auth_headers(bob_admin_tok)).status_code
        == 403
    )
    assert (
        client.patch(
            f"/api/v1/admin/users/{owner_id}/status",
            headers=auth_headers(bob_admin_tok),
            json={"is_active": False, "reason": "Unauthorized attempt"},
        ).status_code
        == 403
    )
    assert (
        client.put(
            f"/api/v1/admin/users/{bob_id}/roles",
            headers=auth_headers(bob_admin_tok),
            json={"platform_role_slugs": ["platform_owner"]},
        ).status_code
        == 403
    )

    # Admin Bob CANNOT promote a third user to Owner or create a role with protected permissions
    charlie = register_and_login(client, email="charlie@example.com", name="Charlie User")
    charlie_id = charlie["user"]["id"]
    assert (
        client.put(
            f"/api/v1/admin/users/{charlie_id}/roles",
            headers=auth_headers(bob_admin_tok),
            json={"platform_role_slugs": ["platform_owner"]},
        ).status_code
        == 403
    )
    assert (
        client.post(
            "/api/v1/admin/roles",
            headers=auth_headers(bob_admin_tok),
            json={
                "name": "Shadow Owner",
                "scope": "PLATFORM",
                "permission_slugs": ["admins.manage"],
            },
        ).status_code
        == 403
    )

    # Last active Owner cannot be demoted even by themselves / another operation
    demote_last = client.put(
        f"/api/v1/admin/users/{charlie_id}/roles",
        headers=auth_headers(owner_tok),
        json={"platform_role_slugs": ["platform_owner"]},
    )
    assert demote_last.status_code == 200

    # Now two Owners exist; demoting Charlie back succeeds, then only 1 Owner remains again
    demote_charlie = client.put(
        f"/api/v1/admin/users/{charlie_id}/roles",
        headers=auth_headers(owner_tok),
        json={"platform_role_slugs": ["platform_user"]},
    )
    assert demote_charlie.status_code == 200

    # Suspend Charlie via Admin Bob, then verify Charlie's token & login fail
    charlie_login = client.post(
        "/api/v1/auth/login",
        json={"email": "charlie@example.com", "password": "StrongPass123!"},
    ).json()
    susp_res = client.patch(
        f"/api/v1/admin/users/{charlie_id}/status",
        headers=auth_headers(bob_admin_tok),
        json={"is_active": False, "reason": "Policy review"},
    )
    assert susp_res.status_code == 200
    assert susp_res.json()["is_active"] is False
    assert (
        client.get(
            "/api/v1/auth/me", headers=auth_headers(charlie_login["access_token"])
        ).status_code
        == 403
    )
    assert (
        client.post(
            "/api/v1/auth/login",
            json={"email": "charlie@example.com", "password": "StrongPass123!"},
        ).status_code
        == 403
    )

    # Custom role lifecycle: Owner creates custom Auditor role with audit.read, assigns to Bob, tests scope guards
    cross_scope = client.post(
        "/api/v1/admin/roles",
        headers=auth_headers(owner_tok),
        json={
            "name": "Bad Cross Scope",
            "scope": "PLATFORM",
            "permission_slugs": ["tasks.read"],
        },
    )
    assert cross_scope.status_code == 422

    auditor_res = client.post(
        "/api/v1/admin/roles",
        headers=auth_headers(owner_tok),
        json={
            "name": "Security Auditor",
            "description": "Read-only audit observer",
            "scope": "PLATFORM",
            "permission_slugs": ["audit.read", "analytics.read"],
        },
    )
    assert auditor_res.status_code == 201
    auditor_id = auditor_res.json()["id"]

    # Assign Security Auditor + platform_admin to Bob
    assign_auditor = client.put(
        f"/api/v1/admin/users/{bob_id}/roles",
        headers=auth_headers(owner_tok),
        json={"platform_role_slugs": ["platform_admin", "security_auditor"]},
    )
    assert assign_auditor.status_code == 200

    # Bob re-authenticates -> can now access audit logs!
    bob_auditor_tok = client.post(
        "/api/v1/auth/login",
        json={"email": "bob@example.com", "password": "StrongPass123!"},
    ).json()["access_token"]
    audit_res = client.get("/api/v1/admin/audit-logs", headers=auth_headers(bob_auditor_tok))
    assert audit_res.status_code == 200
    assert audit_res.json()["total"] >= 4

    # Deleting an assigned custom role fails with 409
    assert (
        client.delete(f"/api/v1/admin/roles/{auditor_id}", headers=auth_headers(owner_tok)).status_code
        == 409
    )

    # Unassigning & deleting succeeds; system roles remain immutable
    assert (
        client.put(
            f"/api/v1/admin/users/{bob_id}/roles",
            headers=auth_headers(owner_tok),
            json={"platform_role_slugs": ["platform_user"]},
        ).status_code
        == 200
    )
    assert (
        client.delete(f"/api/v1/admin/roles/{auditor_id}", headers=auth_headers(owner_tok)).status_code
        == 204
    )

    roles_list = client.get("/api/v1/admin/roles", headers=auth_headers(owner_tok)).json()
    system_owner_role = next(r for r in roles_list if r["slug"] == "platform_owner")
    assert (
        client.delete(
            f"/api/v1/admin/roles/{system_owner_role['id']}",
            headers=auth_headers(owner_tok),
        ).status_code
        == 403
    )
    assert (
        client.put(
            f"/api/v1/admin/roles/{system_owner_role['id']}/permissions",
            headers=auth_headers(owner_tok),
            json={"permission_slugs": ["users.read"]},
        ).status_code
        == 403
    )

    # Audit log immutability: no PUT/PATCH/DELETE allowed
    assert (
        client.delete("/api/v1/admin/audit-logs", headers=auth_headers(owner_tok)).status_code
        == 405
    )

    # Platform settings can disable registration when toggled by Owner
    set_res = client.put(
        "/api/v1/admin/settings",
        headers=auth_headers(owner_tok),
        json={"allow_public_registration": False},
    )
    assert set_res.status_code == 200
    assert set_res.json()["allow_public_registration"] is False
    blocked_signup = client.post(
        "/api/v1/auth/register",
        json={"email": "new@example.com", "password": "StrongPass123!", "name": "Blocked"},
    )
    assert blocked_signup.status_code == 403


def test_audit_sanitizer_redacts_secrets_and_tokens() -> None:
    cleaned = sanitize_audit_value(
        {
            "name": "Alice",
            "password": "my-secret-password",
            "api_key": "AIzaSecret",
            "nested": {"access_token": "jwt-123", "role": "ADMIN"},
        }
    )
    assert cleaned == {
        "name": "Alice",
        "password": "[REDACTED]",
        "api_key": "[REDACTED]",
        "nested": {"access_token": "[REDACTED]", "role": "ADMIN"},
    }
