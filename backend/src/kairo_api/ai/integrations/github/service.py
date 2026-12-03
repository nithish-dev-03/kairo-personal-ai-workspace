from __future__ import annotations

from datetime import UTC, datetime

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from kairo_api.ai.integrations.github.client import (
    TRUSTED_GITHUB_MCP_ENDPOINT,
    DiscoveredMcpToolDef,
    GitHubAccountInfo,
    GitHubMcpClient,
    GitHubMcpServerInfo,
)
from kairo_api.ai.integrations.github.oauth import (
    OAuthTokenBundle,
    build_github_authorize_url,
    exchange_code_for_token,
    is_github_oauth_configured,
    refresh_oauth_token,
    verify_and_consume_oauth_state,
)
from kairo_api.ai.integrations.github.schemas import (
    BuiltInIntegrationSummary,
    GitHubActivityResponse,
    GitHubBulkToolsRequest,
    GitHubConnectPatRequest,
    GitHubIntegrationDetailResponse,
    GitHubIntegrationSummary,
    GitHubOAuthAuthorizeResponse,
    GitHubSettingsUpdateRequest,
    GitHubToolResponse,
    GitHubToolUpdateRequest,
    GitHubVerifyResponse,
    IntegrationsOverviewResponse,
)
from kairo_api.ai.integrations.github.tool_adapter import (
    classify_category,
    classify_permission,
    gemini_function_name,
)
from kairo_api.config import get_settings
from kairo_api.errors import AppError
from kairo_api.models import (
    Document,
    McpActivityLog,
    McpCredential,
    McpDiscoveredTool,
    McpIntegration,
    Memory,
    ProviderCredential,
)
from kairo_api.security import decrypt_secret, encrypt_secret


class GitHubIntegrationService:
    """Orchestrates GitHub MCP connection lifecycle, discovery, permissions, and overview state."""

    def __init__(
        self,
        *,
        db: Session,
        workspace_id: str,
        user_id: str,
        mcp_client: GitHubMcpClient | None = None,
    ):
        self.db = db
        self.workspace_id = workspace_id
        self.user_id = user_id
        self.mcp_client = mcp_client or GitHubMcpClient()

    def _get_integration(self) -> McpIntegration | None:
        return self.db.scalar(
            select(McpIntegration).where(
                McpIntegration.workspace_id == self.workspace_id,
                McpIntegration.user_id == self.user_id,
                McpIntegration.provider == "github",
            )
        )

    def _require_integration(self) -> McpIntegration:
        row = self._get_integration()
        if row is None:
            raise AppError(
                code="INTEGRATION_NOT_CONNECTED",
                message="GitHub integration is not connected.",
                status_code=404,
            )
        return row

    def _get_credential(self, integration_id: str) -> McpCredential | None:
        return self.db.scalar(
            select(McpCredential).where(
                McpCredential.integration_id == integration_id,
                McpCredential.workspace_id == self.workspace_id,
                McpCredential.user_id == self.user_id,
            )
        )

    def _list_tool_rows(self, integration_id: str) -> list[McpDiscoveredTool]:
        return list(
            self.db.scalars(
                select(McpDiscoveredTool)
                .where(
                    McpDiscoveredTool.integration_id == integration_id,
                    McpDiscoveredTool.workspace_id == self.workspace_id,
                    McpDiscoveredTool.user_id == self.user_id,
                )
                .order_by(McpDiscoveredTool.category.asc(), McpDiscoveredTool.tool_name.asc())
            ).all()
        )

    @staticmethod
    def _to_tool_response(row: McpDiscoveredTool) -> GitHubToolResponse:
        permission = row.permission if row.permission in ("read", "write", "admin") else "write"
        return GitHubToolResponse(
            id=row.id,
            integration_id=row.integration_id,
            tool_name=row.tool_name,
            gemini_tool_name=gemini_function_name(row.tool_name),
            description=row.description,
            input_schema=dict(row.input_schema or {}),
            category=row.category,
            enabled=row.enabled,
            permission=permission,  # type: ignore[arg-type]
            is_readonly=permission == "read",
            requires_confirmation=permission in ("write", "admin"),
            annotations=dict(row.annotations or {}),
            discovered_at=row.discovered_at,
        )

    def _to_summary(self, row: McpIntegration | None) -> GitHubIntegrationSummary:
        endpoint = get_settings().github_mcp_endpoint or TRUSTED_GITHUB_MCP_ENDPOINT
        oauth_ready = is_github_oauth_configured()
        if row is None:
            return GitHubIntegrationSummary(
                server_endpoint=endpoint,
                oauth_configured=oauth_ready,
            )

        tools = self._list_tool_rows(row.id)
        enabled_count = sum(1 for t in tools if t.enabled)
        return GitHubIntegrationSummary(
            id=row.id,
            server_name=row.server_name,
            server_endpoint=row.server_endpoint,
            transport=row.transport,
            connection_status=row.connection_status,  # type: ignore[arg-type]
            authentication_type=row.authentication_type,
            account_identifier=row.account_identifier,
            account_display_name=row.account_display_name,
            account_avatar_url=row.account_avatar_url,
            readonly_mode=row.readonly_mode,
            oauth_configured=oauth_ready,
            available_tools_count=len(tools),
            enabled_tools_count=enabled_count,
            last_error=row.last_error,
            last_connected_at=row.last_connected_at,
            last_verified_at=row.last_verified_at,
        )

    def get_overview(self) -> IntegrationsOverviewResponse:
        provider_cred = self.db.scalar(
            select(ProviderCredential).where(
                ProviderCredential.user_id == self.user_id,
                ProviderCredential.provider == "gemini",
            )
        )
        doc_count = (
            self.db.scalar(
                select(func.count())
                .select_from(Document)
                .where(
                    Document.workspace_id == self.workspace_id,
                    Document.user_id == self.user_id,
                )
            )
            or 0
        )
        mem_count = (
            self.db.scalar(
                select(func.count())
                .select_from(Memory)
                .where(
                    Memory.workspace_id == self.workspace_id,
                    Memory.user_id == self.user_id,
                )
            )
            or 0
        )

        gemini_status = (
            provider_cred.status
            if provider_cred and provider_cred.status in ("connected", "disconnected", "error")
            else "disconnected"
        )
        built_in = [
            BuiltInIntegrationSummary(
                id="gemini",
                name="Google Gemini API",
                description="Fernet-encrypted per-user credential with live generateContent model discovery.",
                category="AI Models",
                status=gemini_status,  # type: ignore[arg-type]
                detail=provider_cred.selected_model if provider_cred and provider_cred.selected_model else "Configure API key in Settings",
            ),
            BuiltInIntegrationSummary(
                id="pgvector-rag",
                name="pgvector Knowledge RAG",
                description="Hybrid vector and lexical chunk retrieval for grounded citations.",
                category="Knowledge",
                status="active",
                detail=f"{doc_count} workspace document(s) indexed",
            ),
            BuiltInIntegrationSummary(
                id="scoped-memory",
                name="Scoped Memory Store",
                description="Semantic, episodic, and preference memories isolated per user and workspace.",
                category="Memory",
                status="active",
                detail=f"{mem_count} memory record(s) stored",
            ),
        ]

        github_summary = self._to_summary(self._get_integration())
        endpoint = get_settings().github_mcp_endpoint or TRUSTED_GITHUB_MCP_ENDPOINT
        return IntegrationsOverviewResponse(
            built_in=built_in,
            github=github_summary,
            oauth_configured=is_github_oauth_configured(),
            mcp_endpoint=endpoint,
        )

    def get_github_detail(self) -> GitHubIntegrationDetailResponse:
        row = self._get_integration()
        summary = self._to_summary(row)
        if row is None:
            return GitHubIntegrationDetailResponse(
                integration=summary,
                tools=[],
                activity=[],
                permissions_summary={
                    "access_level": "not_connected",
                    "readonly_mode": True,
                    "read_tools_enabled": 0,
                    "write_tools_enabled": 0,
                    "admin_tools_enabled": 0,
                },
            )

        tools = [self._to_tool_response(t) for t in self._list_tool_rows(row.id)]
        activity_rows = self.db.scalars(
            select(McpActivityLog)
            .where(
                McpActivityLog.integration_id == row.id,
                McpActivityLog.workspace_id == self.workspace_id,
                McpActivityLog.user_id == self.user_id,
            )
            .order_by(McpActivityLog.created_at.desc())
            .limit(30)
        ).all()
        activity = [
            GitHubActivityResponse(
                id=a.id,
                tool_name=a.tool_name,
                permission=a.permission if a.permission in ("read", "write", "admin") else "write",  # type: ignore[arg-type]
                status=a.status if a.status in ("success", "failed", "awaiting_confirmation", "rejected") else "failed",  # type: ignore[arg-type]
                summary=a.summary,
                duration_ms=a.duration_ms,
                created_at=a.created_at,
            )
            for a in activity_rows
        ]

        read_enabled = sum(1 for t in tools if t.enabled and t.permission == "read")
        write_enabled = sum(1 for t in tools if t.enabled and t.permission == "write")
        admin_enabled = sum(1 for t in tools if t.enabled and t.permission == "admin")
        access_level = (
            "read_only"
            if row.readonly_mode or (write_enabled == 0 and admin_enabled == 0)
            else "read_and_write"
        )

        return GitHubIntegrationDetailResponse(
            integration=summary,
            tools=tools,
            activity=activity,
            permissions_summary={
                "access_level": access_level,
                "readonly_mode": row.readonly_mode,
                "read_tools_enabled": read_enabled,
                "write_tools_enabled": write_enabled,
                "admin_tools_enabled": admin_enabled,
            },
        )

    def _upsert_discovered_tools(
        self,
        integration: McpIntegration,
        discovered: list[DiscoveredMcpToolDef],
        *,
        is_initial_setup: bool,
    ) -> list[McpDiscoveredTool]:
        existing = {row.tool_name: row for row in self._list_tool_rows(integration.id)}
        seen_names: set[str] = set()
        now = datetime.now(UTC)

        for item in discovered:
            if not item.name.strip():
                continue
            seen_names.add(item.name)
            permission = classify_permission(item.name, item.annotations)
            category = classify_category(item.name, item.description)

            row = existing.get(item.name)
            if row is None:
                # Never auto-enable write or destructive tools; enable read-only tools on initial setup
                default_enabled = is_initial_setup and permission == "read"
                row = McpDiscoveredTool(
                    workspace_id=self.workspace_id,
                    user_id=self.user_id,
                    integration_id=integration.id,
                    tool_name=item.name,
                    description=item.description,
                    input_schema=item.input_schema,
                    category=category,
                    enabled=default_enabled,
                    permission=permission,
                    annotations=item.annotations,
                    discovered_at=now,
                    updated_at=now,
                )
                self.db.add(row)
            else:
                row.description = item.description
                row.input_schema = item.input_schema
                row.category = category
                row.permission = permission
                row.annotations = item.annotations
                if permission != "read" and integration.readonly_mode:
                    row.enabled = False
                row.discovered_at = now
                row.updated_at = now

        # Prune tools that are no longer advertised by the remote server
        for tool_name, stale_row in existing.items():
            if tool_name not in seen_names:
                self.db.delete(stale_row)

        self.db.commit()
        return self._list_tool_rows(integration.id)

    def _persist_connection(
        self,
        *,
        account: GitHubAccountInfo,
        server_info: GitHubMcpServerInfo,
        discovered: list[DiscoveredMcpToolDef],
        auth_type: str,
        access_token: str,
        refresh_token: str | None,
        token_type: str,
        scopes: list[str],
        expires_at: datetime | None,
        refresh_expires_at: datetime | None,
        readonly_mode: bool,
    ) -> GitHubIntegrationDetailResponse:
        now = datetime.now(UTC)
        integration = self._get_integration()
        is_initial = integration is None
        endpoint = get_settings().github_mcp_endpoint or TRUSTED_GITHUB_MCP_ENDPOINT

        if integration is None:
            integration = McpIntegration(
                workspace_id=self.workspace_id,
                user_id=self.user_id,
                provider="github",
                server_name=server_info.server_name or "Official GitHub MCP",
                server_endpoint=endpoint,
                transport="streamable_http",
                connection_status="connected",
                authentication_type=auth_type,
                account_identifier=account.login,
                account_display_name=account.display_name,
                account_avatar_url=account.avatar_url,
                readonly_mode=readonly_mode,
                last_error=None,
                last_connected_at=now,
                last_verified_at=now,
            )
            self.db.add(integration)
            self.db.flush()
        else:
            integration.server_name = server_info.server_name or "Official GitHub MCP"
            integration.server_endpoint = endpoint
            integration.connection_status = "connected"
            integration.authentication_type = auth_type
            integration.account_identifier = account.login
            integration.account_display_name = account.display_name
            integration.account_avatar_url = account.avatar_url
            integration.readonly_mode = readonly_mode
            integration.last_error = None
            integration.last_connected_at = now
            integration.last_verified_at = now
            integration.updated_at = now

        cred = self._get_credential(integration.id)
        if cred is None:
            cred = McpCredential(
                workspace_id=self.workspace_id,
                user_id=self.user_id,
                integration_id=integration.id,
                encrypted_access_token=encrypt_secret(access_token),
                encrypted_refresh_token=encrypt_secret(refresh_token) if refresh_token else None,
                token_type=token_type,
                scopes=scopes,
                expires_at=expires_at,
                refresh_expires_at=refresh_expires_at,
                last_refreshed_at=now,
            )
            self.db.add(cred)
        else:
            cred.encrypted_access_token = encrypt_secret(access_token)
            cred.encrypted_refresh_token = encrypt_secret(refresh_token) if refresh_token else None
            cred.token_type = token_type
            cred.scopes = scopes
            cred.expires_at = expires_at
            cred.refresh_expires_at = refresh_expires_at
            cred.last_refreshed_at = now
            cred.updated_at = now

        self.db.commit()
        self.db.refresh(integration)
        self._upsert_discovered_tools(integration, discovered, is_initial_setup=is_initial)
        return self.get_github_detail()

    def connect_with_pat(self, payload: GitHubConnectPatRequest) -> GitHubIntegrationDetailResponse:
        token = payload.token.strip()
        account = self.mcp_client.verify_github_account(token)
        # Discover with readonly header honoring requested readonly_mode so server enforces scope
        server_info, discovered = self.mcp_client.initialize_and_list_tools(
            token,
            readonly=payload.readonly_mode,
        )
        return self._persist_connection(
            account=account,
            server_info=server_info,
            discovered=discovered,
            auth_type="pat",
            access_token=token,
            refresh_token=None,
            token_type="bearer",
            scopes=account.scopes,
            expires_at=None,
            refresh_expires_at=None,
            readonly_mode=payload.readonly_mode,
        )

    def start_oauth(self, *, return_to: str | None = None) -> GitHubOAuthAuthorizeResponse:
        if not is_github_oauth_configured():
            return GitHubOAuthAuthorizeResponse(
                configured=False,
                authorize_url=None,
                message=(
                    "GitHub OAuth application credentials are not configured. "
                    "Use a Fine-grained Personal Access Token below or configure GITHUB_OAUTH_CLIENT_ID and GITHUB_OAUTH_CLIENT_SECRET."
                ),
            )
        authorize_url = build_github_authorize_url(
            user_id=self.user_id,
            workspace_id=self.workspace_id,
            return_to=return_to,
        )
        return GitHubOAuthAuthorizeResponse(
            configured=True,
            authorize_url=authorize_url,
            message="Redirect to GitHub to authorize Kairo.",
        )

    def complete_oauth(
        self,
        *,
        code: str,
        state: str,
        readonly_mode: bool = True,
    ) -> tuple[GitHubIntegrationDetailResponse, str]:
        verifier, redirect_uri, return_to = verify_and_consume_oauth_state(
            state,
            user_id=self.user_id,
            workspace_id=self.workspace_id,
        )
        bundle: OAuthTokenBundle = exchange_code_for_token(
            code=code,
            code_verifier=verifier,
            redirect_uri=redirect_uri,
        )
        account = self.mcp_client.verify_github_account(bundle.access_token)
        server_info, discovered = self.mcp_client.initialize_and_list_tools(
            bundle.access_token,
            readonly=readonly_mode,
        )
        detail = self._persist_connection(
            account=account,
            server_info=server_info,
            discovered=discovered,
            auth_type="oauth",
            access_token=bundle.access_token,
            refresh_token=bundle.refresh_token,
            token_type=bundle.token_type,
            scopes=bundle.scopes or account.scopes,
            expires_at=bundle.expires_at,
            refresh_expires_at=bundle.refresh_expires_at,
            readonly_mode=readonly_mode,
        )
        return detail, return_to

    def _decrypt_and_refresh_token(self, integration: McpIntegration) -> str:
        cred = self._get_credential(integration.id)
        if cred is None:
            integration.connection_status = "auth_required"
            integration.last_error = "Stored GitHub credential was not found."
            self.db.commit()
            raise AppError(
                code="GITHUB_AUTH_REQUIRED",
                message="GitHub authorization is required. Please reconnect GitHub.",
                status_code=401,
            )

        now = datetime.now(UTC)
        expires_at = cred.expires_at
        if expires_at is not None and expires_at.tzinfo is None:
            expires_at = expires_at.replace(tzinfo=UTC)

        if expires_at is not None and expires_at <= now:
            if cred.encrypted_refresh_token:
                bundle = refresh_oauth_token(decrypt_secret(cred.encrypted_refresh_token))
                cred.encrypted_access_token = encrypt_secret(bundle.access_token)
                if bundle.refresh_token:
                    cred.encrypted_refresh_token = encrypt_secret(bundle.refresh_token)
                cred.expires_at = bundle.expires_at
                cred.refresh_expires_at = bundle.refresh_expires_at
                cred.last_refreshed_at = now
                self.db.commit()
                return bundle.access_token
            integration.connection_status = "auth_required"
            integration.last_error = "GitHub OAuth token expired. Please reauthorize."
            self.db.commit()
            raise AppError(
                code="GITHUB_AUTH_REQUIRED",
                message="GitHub session expired. Please reauthorize GitHub.",
                status_code=401,
            )

        return decrypt_secret(cred.encrypted_access_token)

    def verify_and_discover(self, *, refresh_tools: bool = True) -> GitHubVerifyResponse:
        integration = self._require_integration()
        try:
            token = self._decrypt_and_refresh_token(integration)
            account = self.mcp_client.verify_github_account(token)
            server_info, discovered = self.mcp_client.initialize_and_list_tools(
                token,
                readonly=integration.readonly_mode,
            )
            now = datetime.now(UTC)
            integration.server_name = server_info.server_name or integration.server_name
            integration.account_identifier = account.login
            integration.account_display_name = account.display_name
            integration.account_avatar_url = account.avatar_url
            integration.connection_status = "connected"
            integration.last_error = None
            integration.last_verified_at = now
            integration.updated_at = now
            self.db.commit()

            if refresh_tools:
                tools = self._upsert_discovered_tools(
                    integration,
                    discovered,
                    is_initial_setup=False,
                )
            else:
                tools = self._list_tool_rows(integration.id)

            return GitHubVerifyResponse(
                verified=True,
                integration=self._to_summary(integration),
                discovered_tools_count=len(tools),
                message=f"Verified GitHub MCP connection ({len(tools)} tools available).",
            )
        except AppError as exc:
            integration.connection_status = (
                "auth_required"
                if exc.code in ("GITHUB_AUTH_REQUIRED", "GITHUB_INVALID_CREDENTIALS")
                else "error"
            )
            integration.last_error = exc.message
            integration.updated_at = datetime.now(UTC)
            self.db.commit()
            raise

    def list_tools(self) -> list[GitHubToolResponse]:
        integration = self._require_integration()
        return [self._to_tool_response(t) for t in self._list_tool_rows(integration.id)]

    def update_tool(
        self,
        tool_id: str,
        payload: GitHubToolUpdateRequest,
    ) -> GitHubToolResponse:
        integration = self._require_integration()
        row = self.db.get(McpDiscoveredTool, tool_id)
        if row is None or row.integration_id != integration.id:
            raise AppError(
                code="MCP_TOOL_NOT_FOUND",
                message="GitHub MCP tool not found.",
                status_code=404,
            )
        if row.user_id != self.user_id or row.workspace_id != self.workspace_id:
            raise AppError(
                code="FORBIDDEN",
                message="You do not have permission to update this GitHub MCP tool.",
                status_code=403,
            )

        if payload.enabled and row.permission != "read" and integration.readonly_mode:
            raise AppError(
                code="MCP_READONLY_MODE_ACTIVE",
                message=(
                    f"Cannot enable write/admin tool '{row.tool_name}' while server read-only mode is enabled. "
                    "Turn off read-only mode first if you explicitly intend to allow write tools."
                ),
                status_code=400,
            )

        row.enabled = payload.enabled
        row.updated_at = datetime.now(UTC)
        self.db.commit()
        self.db.refresh(row)
        return self._to_tool_response(row)

    def bulk_update_tools(self, payload: GitHubBulkToolsRequest) -> GitHubIntegrationDetailResponse:
        integration = self._require_integration()
        now = datetime.now(UTC)

        if payload.readonly_mode is not None:
            integration.readonly_mode = payload.readonly_mode

        tools = self._list_tool_rows(integration.id)
        for row in tools:
            if payload.action == "enable_readonly":
                row.enabled = row.permission == "read"
            else:
                row.enabled = False
            row.updated_at = now

        if payload.action == "enable_readonly":
            integration.readonly_mode = True
        integration.updated_at = now
        self.db.commit()
        return self.get_github_detail()

    def update_settings(self, payload: GitHubSettingsUpdateRequest) -> GitHubIntegrationDetailResponse:
        integration = self._require_integration()
        now = datetime.now(UTC)
        integration.readonly_mode = payload.readonly_mode
        if payload.readonly_mode:
            for row in self._list_tool_rows(integration.id):
                if row.permission != "read":
                    row.enabled = False
                    row.updated_at = now
        integration.updated_at = now
        self.db.commit()
        return self.get_github_detail()

    def disconnect(self) -> GitHubIntegrationSummary:
        row = self._get_integration()
        if row is not None:
            if row.user_id != self.user_id or row.workspace_id != self.workspace_id:
                raise AppError(
                    code="FORBIDDEN",
                    message="You do not have permission to disconnect this integration.",
                    status_code=403,
                )
            # Delete child records explicitly before the integration row so cleanup is
            # deterministic across both PostgreSQL and SQLite regardless of session state.
            self.db.execute(
                delete(McpActivityLog).where(McpActivityLog.integration_id == row.id)
            )
            self.db.execute(
                delete(McpDiscoveredTool).where(McpDiscoveredTool.integration_id == row.id)
            )
            self.db.execute(
                delete(McpCredential).where(McpCredential.integration_id == row.id)
            )
            self.db.delete(row)
            self.db.commit()
        return self._to_summary(None)
