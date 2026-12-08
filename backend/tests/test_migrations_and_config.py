from pathlib import Path

import pytest
from alembic.config import Config
from cryptography.fernet import Fernet
from pydantic import ValidationError
from sqlalchemy import create_engine, inspect

from alembic import command
from kairo_api.config import Settings


def test_missing_or_invalid_encryption_and_jwt_settings_fail() -> None:
    with pytest.raises(ValidationError):
        Settings(
            database_url="sqlite:///./x.db",
            KAIRO_ENCRYPTION_KEY="not-a-valid-fernet-key",
            JWT_SECRET_KEY="a" * 32,
            _env_file=None,  # type: ignore[call-arg]
        )

    with pytest.raises(ValidationError):
        Settings(
            database_url="sqlite:///./x.db",
            KAIRO_ENCRYPTION_KEY=Fernet.generate_key().decode("utf-8"),
            JWT_SECRET_KEY="too-short",
            _env_file=None,  # type: ignore[call-arg]
        )


def test_alembic_upgrade_and_downgrade(tmp_path: Path) -> None:
    db_file = tmp_path / "alembic_test.db"
    db_url = f"sqlite:///{db_file}"
    backend_dir = Path(__file__).resolve().parents[1]

    cfg = Config(str(backend_dir / "alembic.ini"))
    cfg.set_main_option("script_location", str(backend_dir / "alembic"))
    cfg.set_main_option("sqlalchemy.url", db_url)

    command.upgrade(cfg, "head")

    eng = create_engine(db_url)
    tables = set(inspect(eng).get_table_names())
    assert {
        "users",
        "workspaces",
        "provider_credentials",
        "refresh_tokens",
        "password_reset_tokens",
        "tasks",
        "memories",
        "conversations",
        "messages",
        "knowledge_collections",
        "knowledge_documents",
        "knowledge_chunks",
        "notifications",
        "workspace_tools",
        "workflows",
        "workflow_runs",
        "mcp_integrations",
        "mcp_credentials",
        "mcp_discovered_tools",
        "mcp_activity_logs",
        "context_management_settings",
        "conversation_compactions",
    }.issubset(tables)

    command.downgrade(cfg, "base")
    tables_after = set(inspect(eng).get_table_names())
    assert "users" not in tables_after
    assert "provider_credentials" not in tables_after
