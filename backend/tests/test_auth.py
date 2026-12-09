from fastapi.testclient import TestClient

from kairo_api.main import app
from tests.conftest import auth_headers, register_and_login


def test_register_login_refresh_and_logout_flow(client: TestClient) -> None:
    registered = register_and_login(
        client,
        email="auth@example.com",
        password="MySecurePassword!1",
        name="Auth Tester",
    )
    access = registered["access_token"]
    refresh = registered["refresh_token"]
    assert registered["user"]["email"] == "auth@example.com"
    assert registered["user"]["role"] == "Member"
    assert registered["user"]["is_verified"] is True

    # Protected /auth/me works with JWT
    me_res = client.get("/api/v1/auth/me", headers=auth_headers(access))
    assert me_res.status_code == 200
    assert me_res.json()["email"] == "auth@example.com"

    # Refresh rotates refresh token and issues new access token
    refresh_res = client.post("/api/v1/auth/refresh", json={"refresh_token": refresh})
    assert refresh_res.status_code == 200
    new_access = refresh_res.json()["access_token"]
    new_refresh = refresh_res.json()["refresh_token"]
    assert new_refresh != refresh

    # Reusing rotated refresh token fails with 401
    reused = client.post("/api/v1/auth/refresh", json={"refresh_token": refresh})
    assert reused.status_code == 401

    # Logout revokes the active refresh token
    logout_res = client.post(
        "/api/v1/auth/logout",
        headers=auth_headers(new_access),
        json={"refresh_token": new_refresh},
    )
    assert logout_res.status_code == 204
    revoked_check = client.post("/api/v1/auth/refresh", json={"refresh_token": new_refresh})
    assert revoked_check.status_code == 401


def test_protected_routes_require_valid_jwt(client: TestClient) -> None:
    for path in (
        "/api/v1/auth/me",
        "/api/v1/tasks",
        "/api/v1/memories",
        "/api/v1/conversations",
        "/api/v1/settings/providers/gemini",
        "/api/v1/notifications",
    ):
        res = client.get(path)
        assert res.status_code == 401
        assert res.json()["error"]["code"] == "AUTHENTICATION_REQUIRED"

    bad_token = client.get("/api/v1/auth/me", headers=auth_headers("not-a-valid-jwt"))
    assert bad_token.status_code == 401
    assert bad_token.json()["error"]["code"] == "INVALID_TOKEN"


def test_openapi_declares_http_bearer_for_protected_routes() -> None:
    schema = app.openapi()

    bearer_scheme = schema["components"]["securitySchemes"]["HTTPBearer"]
    assert bearer_scheme["type"] == "http"
    assert bearer_scheme["scheme"] == "bearer"

    protected_operation = schema["paths"]["/api/v1/auth/me"]["get"]
    assert {"HTTPBearer": []} in protected_operation["security"]

    # JSON login and refresh remain public; they are not OAuth password-grant endpoints.
    login_operation = schema["paths"]["/api/v1/auth/login"]["post"]
    refresh_operation = schema["paths"]["/api/v1/auth/refresh"]["post"]
    assert "security" not in login_operation
    assert "security" not in refresh_operation


def test_bearer_authorization_still_uses_existing_json_login(client: TestClient) -> None:
    registered = register_and_login(
        client,
        email="swagger@example.com",
        password="MySecurePassword!1",
        name="Swagger Tester",
    )

    me_res = client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {registered['access_token']}"},
    )
    assert me_res.status_code == 200
    assert me_res.json()["email"] == "swagger@example.com"


def test_password_reset_flow(client: TestClient) -> None:
    register_and_login(
        client,
        email="reset@example.com",
        password="OldPassword123!",
        name="Reset User",
    )

    forgot_res = client.post("/api/v1/auth/forgot-password", json={"email": "reset@example.com"})
    assert forgot_res.status_code == 200
    reset_token = forgot_res.json()["reset_token"]
    assert reset_token

    reset_res = client.post(
        "/api/v1/auth/reset-password",
        json={"token": reset_token, "new_password": "NewPassword456!"},
    )
    assert reset_res.status_code == 204

    old_login = client.post(
        "/api/v1/auth/login",
        json={"email": "reset@example.com", "password": "OldPassword123!"},
    )
    assert old_login.status_code == 401

    new_login = client.post(
        "/api/v1/auth/login",
        json={"email": "reset@example.com", "password": "NewPassword456!"},
    )
    assert new_login.status_code == 200


def test_user_role_enum_defaults_to_member_and_validates_updates(client: TestClient) -> None:
    registered = register_and_login(
        client,
        email="rolecheck@example.com",
        password="MySecurePassword!1",
        name="Role Check",
    )
    access = registered["access_token"]
    assert registered["user"]["role"] == "Member"

    # Valid enum update (case-insensitive normalization supported)
    update_res = client.put(
        "/api/v1/users/me",
        headers=auth_headers(access),
        json={"role": "admin"},
    )
    assert update_res.status_code == 200
    assert update_res.json()["role"] == "Admin"

    # Invalid role rejected with 422 validation error
    invalid_res = client.put(
        "/api/v1/users/me",
        headers=auth_headers(access),
        json={"role": "SuperHacker"},
    )
    assert invalid_res.status_code == 422
