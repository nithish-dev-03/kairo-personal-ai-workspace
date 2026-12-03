from functools import lru_cache
from typing import Annotated, Literal

from cryptography.fernet import Fernet
from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        extra="ignore",
    )

    app_name: str = "Kairo API"
    app_version: str = "0.2.0"

    environment: Literal["development", "test", "staging", "production"] = "development"
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR"] = "INFO"

    database_url: str = Field(..., min_length=1)

    encryption_key: str = Field(
        ...,
        min_length=1,
        validation_alias="KAIRO_ENCRYPTION_KEY",
    )

    jwt_secret_key: str = Field(
        ...,
        min_length=32,
        validation_alias="JWT_SECRET_KEY",
    )
    jwt_algorithm: str = "HS256"
    jwt_access_token_expire_minutes: int = Field(default=15, ge=1, le=1440)
    jwt_refresh_token_expire_days: int = Field(default=14, ge=1, le=90)

    cors_origins: Annotated[list[str], NoDecode] = Field(
        default_factory=lambda: ["http://localhost:5173", "http://127.0.0.1:5173"]
    )

    gemini_request_timeout_seconds: float = Field(default=20.0, gt=0, le=120)
    gemini_max_retries: int = Field(default=2, ge=0, le=5)
    rate_limit_chat_per_minute: int = Field(default=30, ge=1, le=600)
    rate_limit_auth_per_minute: int = Field(default=20, ge=1, le=300)

    # GitHub remote MCP & optional OAuth App credentials (never accept arbitrary URLs from users)
    github_mcp_endpoint: str = "https://api.githubcopilot.com/mcp/"
    github_oauth_client_id: str = ""
    github_oauth_client_secret: str = ""
    github_oauth_redirect_uri: str = ""
    frontend_app_url: str = "http://localhost:5173"
    mcp_request_timeout_seconds: float = Field(default=30.0, gt=0, le=120)

    ai_provider: Literal["gemini", "fake"] = "gemini"
    auto_create_tables: bool = False

    @field_validator("cors_origins", mode="before")
    @classmethod
    def parse_cors_origins(cls, value: object) -> list[str]:
        if isinstance(value, str):
            return [origin.strip() for origin in value.split(",") if origin.strip()]
        if isinstance(value, list):
            return [str(origin).strip() for origin in value if str(origin).strip()]
        return ["http://localhost:5173", "http://127.0.0.1:5173"]

    @field_validator("github_mcp_endpoint")
    @classmethod
    def validate_github_mcp_endpoint(cls, value: str) -> str:
        clean = value.strip()
        if not clean.startswith("https://api.githubcopilot.com/mcp"):
            raise ValueError("GITHUB_MCP_ENDPOINT must point to https://api.githubcopilot.com/mcp/")
        return clean

    @field_validator("encryption_key")
    @classmethod
    def validate_fernet_key(cls, value: str) -> str:
        try:
            Fernet(value.encode("utf-8"))
        except Exception as exc:
            raise ValueError(
                "KAIRO_ENCRYPTION_KEY must be a valid base64-encoded 32-byte Fernet key"
            ) from exc
        return value

    @model_validator(mode="after")
    def validate_production_constraints(self) -> Settings:
        if self.environment == "production":
            if self.ai_provider == "fake":
                raise ValueError("AI_PROVIDER='fake' is not permitted in production")
            if self.auto_create_tables:
                raise ValueError("AUTO_CREATE_TABLES must be false in production; run Alembic migrations")
            if not self.cors_origins:
                raise ValueError("CORS_ORIGINS must be explicitly configured in production")
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]
