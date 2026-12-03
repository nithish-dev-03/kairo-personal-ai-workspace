from datetime import datetime
from typing import Any, Literal

from pydantic import Field

from kairo_api.schemas import APIModel

ConnectionStatus = Literal[
    "not_connected",
    "connecting",
    "connected",
    "reconnecting",
    "auth_required",
    "error",
]
PermissionLevel = Literal["read", "write", "admin"]


class GitHubConnectPatRequest(APIModel):
    token: str = Field(min_length=8, max_length=500)
    readonly_mode: bool = True


class GitHubToolUpdateRequest(APIModel):
    enabled: bool


class GitHubBulkToolsRequest(APIModel):
    action: Literal["enable_readonly", "disable_all"]
    readonly_mode: bool | None = None


class GitHubSettingsUpdateRequest(APIModel):
    readonly_mode: bool


class GitHubOAuthAuthorizeResponse(APIModel):
    configured: bool
    authorize_url: str | None = None
    message: str = ""


class GitHubToolResponse(APIModel):
    id: str
    integration_id: str
    tool_name: str
    gemini_tool_name: str
    description: str
    input_schema: dict[str, Any] = Field(default_factory=dict)
    category: str
    enabled: bool
    permission: PermissionLevel
    is_readonly: bool
    requires_confirmation: bool
    annotations: dict[str, Any] = Field(default_factory=dict)
    discovered_at: datetime


class GitHubActivityResponse(APIModel):
    id: str
    tool_name: str
    permission: PermissionLevel
    status: Literal["success", "failed", "awaiting_confirmation", "rejected"]
    summary: str
    duration_ms: int
    created_at: datetime


class GitHubIntegrationSummary(APIModel):
    id: str | None = None
    provider: Literal["github"] = "github"
    server_name: str = "Official GitHub MCP"
    server_endpoint: str
    transport: str = "streamable_http"
    connection_status: ConnectionStatus = "not_connected"
    authentication_type: str | None = None
    account_identifier: str = ""
    account_display_name: str = ""
    account_avatar_url: str | None = None
    readonly_mode: bool = True
    oauth_configured: bool = False
    available_tools_count: int = 0
    enabled_tools_count: int = 0
    last_error: str | None = None
    last_connected_at: datetime | None = None
    last_verified_at: datetime | None = None


class GitHubIntegrationDetailResponse(APIModel):
    integration: GitHubIntegrationSummary
    tools: list[GitHubToolResponse] = Field(default_factory=list)
    activity: list[GitHubActivityResponse] = Field(default_factory=list)
    permissions_summary: dict[str, Any] = Field(default_factory=dict)


class GitHubVerifyResponse(APIModel):
    verified: bool
    integration: GitHubIntegrationSummary
    discovered_tools_count: int = 0
    message: str


class BuiltInIntegrationSummary(APIModel):
    id: str
    name: str
    description: str
    category: str
    status: Literal["connected", "active", "disconnected", "warning", "error"]
    detail: str


class IntegrationsOverviewResponse(APIModel):
    built_in: list[BuiltInIntegrationSummary] = Field(default_factory=list)
    github: GitHubIntegrationSummary
    oauth_configured: bool = False
    mcp_endpoint: str
