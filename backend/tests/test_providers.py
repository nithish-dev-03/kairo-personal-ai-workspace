import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from kairo_api.ai.providers import FakeChatProvider, GeminiChatProvider
from kairo_api.ai.providers import gemini as gemini_module
from kairo_api.db import SessionLocal
from kairo_api.models import ProviderCredential, User
from kairo_api.services import provider_service
from tests.conftest import auth_headers, register_and_login


def test_fake_provider_generates_and_streams_response() -> None:
    provider = FakeChatProvider()
    messages = [{"role": "user", "content": "Hello Kairo"}]

    response = provider.generate(model="test-model", messages=messages)
    assert response.model == "test-model"
    assert "Hello Kairo" in response.content
    assert response.input_tokens > 0
    assert response.output_tokens > 0

    chunks = list(provider.stream(model="test-model", messages=messages))
    assert "".join(c.delta for c in chunks) == response.content


def test_gemini_provider_streams_and_unpacks_structured_content(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    class FakeChunk:
        def __init__(self, content, usage_metadata=None):
            self.content = content
            self.usage_metadata = usage_metadata

    class FakeModel:
        def __init__(self, **kwargs):
            assert kwargs["model"] == "gemini-2.5-flash"
            assert kwargs["google_api_key"] == "fake-key-for-unit-test"

        def stream(self, messages):
            assert messages[-1]["content"] == "Hello"
            yield FakeChunk([{"type": "text", "text": "Hello ", "extras": {"signature": "s1"}}])
            yield FakeChunk(
                [
                    {"type": "thinking", "thinking": "hidden"},
                    {"type": "text", "text": "world"},
                ],
                usage_metadata={"input_tokens": 5, "output_tokens": 2},
            )

    monkeypatch.setattr(gemini_module, "ChatGoogleGenerativeAI", FakeModel)
    provider = GeminiChatProvider(api_key="fake-key-for-unit-test")
    result = provider.generate(
        model="gemini-2.5-flash",
        messages=[{"role": "user", "content": "Hello"}],
    )
    assert result.content == "Hello world"
    assert result.input_tokens == 5
    assert result.output_tokens == 2


def test_provider_encryption_masking_model_fallback_and_isolation(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    fake_catalog = [
        {
            "name": "models/gemini-2.5-flash",
            "displayName": "Gemini 2.5 Flash",
            "description": "Fast model",
            "inputTokenLimit": 1000000,
            "outputTokenLimit": 8192,
            "supportedGenerationMethods": ["generateContent", "countTokens"],
        },
        {
            "name": "models/embed-only",
            "displayName": "Embed Only",
            "description": "Embedding model",
            "supportedGenerationMethods": ["embedContent"],
        },
    ]

    class CatalogClient:
        def __init__(self, timeout: float):
            _ = timeout

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def get(self, *args, **kwargs):
            _ = args, kwargs
            return httpx.Response(status_code=200, json={"models": fake_catalog})

    monkeypatch.setattr(provider_service.httpx, "Client", CatalogClient)

    alice = register_and_login(client, email="alice-prov@example.com")
    bob = register_and_login(client, email="bob-prov@example.com")

    raw_secret = "AIzaSyMockedTestSecretKey9999"
    save_res = client.put(
        "/api/v1/settings/providers/gemini",
        headers=auth_headers(alice["access_token"]),
        json={"api_key": raw_secret, "selected_model": "retired-model"},
    )
    assert save_res.status_code == 200
    body = save_res.json()
    assert body["configured"] is True
    assert body["status"] == "connected"
    assert body["selected_model"] == "gemini-2.5-flash"  # fallback to live supported model
    assert raw_secret not in str(body)
    assert body["masked_api_key"].endswith("9999")

    # Verify DB stores encrypted value in ProviderCredential, never plaintext
    with SessionLocal() as db:
        cred = db.scalar(
            select(ProviderCredential).where(ProviderCredential.user_id == alice["user"]["id"])
        )
        assert cred is not None
        assert cred.encrypted_api_key != raw_secret

    # Live model endpoint filters out embedContent-only models
    models_res = client.get(
        "/api/v1/settings/providers/gemini/models",
        headers=auth_headers(alice["access_token"]),
    )
    assert models_res.status_code == 200
    assert [m["name"] for m in models_res.json()["models"]] == ["gemini-2.5-flash"]

    # Bob cannot see Alice's credential
    bob_res = client.get(
        "/api/v1/settings/providers/gemini",
        headers=auth_headers(bob["access_token"]),
    )
    assert bob_res.status_code == 200
    assert bob_res.json()["configured"] is False
    assert bob_res.json()["masked_api_key"] is None

    # Deleting Alice cascades to ProviderCredential
    with SessionLocal() as db:
        alice_row = db.get(User, alice["user"]["id"])
        assert alice_row is not None
        db.delete(alice_row)
        db.commit()
        assert db.scalar(select(ProviderCredential)) is None


def test_invalid_api_key_not_retried_and_timeout_handled(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    user = register_and_login(client, email="err-prov@example.com")
    calls = {"count": 0}

    class InvalidKeyClient:
        def __init__(self, timeout: float):
            _ = timeout

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def get(self, *args, **kwargs):
            _ = args, kwargs
            calls["count"] += 1
            return httpx.Response(status_code=401, json={"error": {"message": "bad key"}})

    monkeypatch.setattr(provider_service.httpx, "Client", InvalidKeyClient)

    bad_res = client.put(
        "/api/v1/settings/providers/gemini",
        headers=auth_headers(user["access_token"]),
        json={"api_key": "AIzaSyInvalidTestKey1234567890"},
    )
    assert bad_res.status_code == 400
    assert bad_res.json()["error"]["code"] == "INVALID_PROVIDER_KEY"
    assert calls["count"] == 1  # Never retries invalid API key

    class TimeoutClient:
        def __init__(self, timeout: float):
            _ = timeout

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def get(self, *args, **kwargs):
            _ = args, kwargs
            raise httpx.ReadTimeout("timed out")

    monkeypatch.setattr(provider_service.httpx, "Client", TimeoutClient)
    timeout_res = client.put(
        "/api/v1/settings/providers/gemini",
        headers=auth_headers(user["access_token"]),
        json={"api_key": "AIzaSyTimeoutTestKey1234567890"},
    )
    assert timeout_res.status_code == 504
    assert timeout_res.json()["error"]["code"] == "GEMINI_TIMEOUT"
