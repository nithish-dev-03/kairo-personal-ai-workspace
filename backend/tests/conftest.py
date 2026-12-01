import os
import tempfile
from collections.abc import Iterator
from pathlib import Path

import pytest
from cryptography.fernet import Fernet
from fastapi.testclient import TestClient

# Configure deterministic isolated test environment in system temp dir (never touches PostgreSQL or repo files)
TEST_DB_PATH = Path(tempfile.gettempdir()) / "kairo-pytest.db"
os.environ["ENVIRONMENT"] = "test"
os.environ["DATABASE_URL"] = f"sqlite:///{TEST_DB_PATH}"
os.environ["KAIRO_ENCRYPTION_KEY"] = Fernet.generate_key().decode("utf-8")
os.environ["JWT_SECRET_KEY"] = "test-jwt-secret-key-at-least-32-bytes-long-12345"
os.environ["AI_PROVIDER"] = "fake"
os.environ["AUTO_CREATE_TABLES"] = "true"
os.environ["GEMINI_REQUEST_TIMEOUT_SECONDS"] = "2"

from kairo_api.config import get_settings
from kairo_api.db import Base, engine
from kairo_api.main import app
from kairo_api.middleware import rate_limiter
from kairo_api.services.provider_service import provider_circuit_breaker


@pytest.fixture(autouse=True)
def reset_test_state() -> Iterator[None]:
    get_settings.cache_clear()
    rate_limiter.reset()
    provider_circuit_breaker.reset()
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    yield
    Base.metadata.drop_all(bind=engine)


@pytest.fixture
def client() -> Iterator[TestClient]:
    with TestClient(app) as test_client:
        yield test_client


def register_and_login(
    client: TestClient,
    *,
    email: str = "alice@example.com",
    password: str = "StrongPass123!",
    name: str = "Alice Example",
) -> dict:
    res = client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": password, "name": name},
    )
    assert res.status_code == 201, res.text
    return res.json()


def auth_headers(access_token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {access_token}"}
