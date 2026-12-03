from __future__ import annotations

import hashlib
import json
import re
import threading
import time
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import uuid4

import jsonschema
import jwt
from jwt import InvalidTokenError
from sqlalchemy import select
from sqlalchemy.orm import Session

from kairo_api.ai.integrations.github.client import GitHubMcpClient, redact_secrets
from kairo_api.ai.integrations.github.oauth import refresh_oauth_token
from kairo_api.ai.integrations.github.schemas import PermissionLevel
from kairo_api.ai.search.base import sanitize_web_text
from kairo_api.ai.tools.registry import (
    ToolExecutionContext,
    ToolExecutionTrace,
    WorkspaceToolSpec,
)
from kairo_api.config import get_settings
from kairo_api.errors import AppError
from kairo_api.models import (
    McpActivityLog,
    McpCredential,
    McpDiscoveredTool,
    McpIntegration,
)
from kairo_api.security import decrypt_secret, encrypt_secret

_NON_IDENT_RE = re.compile(r"[^a-zA-Z0-9_]")
_USED_CONFIRM_LOCK = threading.Lock()
_USED_CONFIRM_NONCES: dict[str, float] = {}

_ADMIN_KEYWORDS = (
    "delete",
    "remove",
    "destroy",
    "dismiss",
    "revoke",
    "secret",
    "branch_protection",
    "ruleset",
    "transfer_",
)
_WRITE_PREFIXES = (
    "create_",
    "update_",
    "edit_",
    "add_",
    "merge_",
    "push_",
    "fork_",
    "close_",
    "reopen_",
    "assign_",
    "unassign_",
    "label_",
    "trigger_",
    "rerun_",
    "cancel_",
    "dispatch_",
    "submit_",
    "review_",
    "comment_",
    "write_",
    "modify_",
    "patch_",
    "post_",
    "request_",
    "approve_",
    "set_",
    "star_",
    "follow_",
)
_READ_PREFIXES = (
    "get_",
    "list_",
    "search_",
    "read_",
    "fetch_",
    "find_",
    "view_",
    "show_",
    "check_",
    "download_",
)


def gemini_function_name(tool_name: str) -> str:
    """Return a deterministic Gemini-compatible function identifier <= 64 chars."""
    sanitized = _NON_IDENT_RE.sub("_", tool_name.strip()).strip("_") or "tool"
    candidate = f"github__{sanitized}"
    if len(candidate) <= 64:
        return candidate
    digest = hashlib.sha256(tool_name.encode("utf-8")).hexdigest()[:8]
    return f"github__{sanitized[:47]}_{digest}"


def classify_permission(
    tool_name: str,
    annotations: dict[str, Any] | None = None,
) -> PermissionLevel:
    """Classify a GitHub MCP tool into read, write, or admin using hints + conservative prefixes."""
    ann = dict(annotations or {})
    lower = tool_name.strip().lower()

    if ann.get("destructive_hint") is True or ann.get("destructiveHint") is True:
        return "admin"
    if any(kw in lower for kw in _ADMIN_KEYWORDS):
        return "admin"
    if lower.startswith(_WRITE_PREFIXES):
        return "write"
    if ann.get("read_only_hint") is True or ann.get("readOnlyHint") is True:
        return "read"
    if lower.startswith(_READ_PREFIXES):
        return "read"
    return "write"


def classify_category(tool_name: str, description: str = "") -> str:
    """Group GitHub MCP tools into clear Integration Detail UI categories."""
    text = f"{tool_name} {description}".lower()
    if any(k in text for k in ("pull_request", "pull request", "pr_", "_pr", "merge")):
        return "Pull Requests"
    if any(k in text for k in ("issue", "comment", "label", "assign")):
        return "Issues"
    if any(k in text for k in ("search_code", "code_search", "code scanning", "grep")):
        return "Code Search"
    if any(k in text for k in ("workflow", "action", "job", "artifact", "run_id")):
        return "Actions and Workflows"
    if any(k in text for k in ("branch", "commit", "tag", "ref", "diff")):
        return "Branches and Commits"
    if any(k in text for k in ("repo", "file", "contents", "release", "fork", "tree")):
        return "Repositories"
    return "Other"


def sanitize_schema_for_gemini(schema: dict[str, Any] | None) -> dict[str, Any]:
    """Strip JSON Schema meta-keywords rejected by Gemini FunctionDeclaration while keeping shapes."""
    if not isinstance(schema, dict) or not schema:
        return {"type": "object", "properties": {}}

    blocked_keys = {"$schema", "$id", "$defs", "definitions", "additionalProperties", "default", "title"}

    def _clean(node: Any) -> Any:
        if isinstance(node, list):
            return [_clean(item) for item in node]
        if not isinstance(node, dict):
            return node
        out: dict[str, Any] = {}
        for k, v in node.items():
            if k in blocked_keys:
                continue
            if k in ("anyOf", "oneOf") and isinstance(v, list) and v:
                # Pick first non-null branch for Gemini schema compatibility
                non_null = [b for b in v if not (isinstance(b, dict) and b.get("type") == "null")]
                chosen = non_null[0] if non_null else v[0]
                if isinstance(chosen, dict):
                    cleaned_branch = _clean(chosen)
                    if isinstance(cleaned_branch, dict):
                        out.update(cleaned_branch)
                continue
            if k == "type" and isinstance(v, list):
                non_null_types = [t for t in v if t != "null"]
                out[k] = non_null_types[0] if non_null_types else "string"
                continue
            out[k] = _clean(v)
        return out

    cleaned = _clean(schema)
    if not isinstance(cleaned, dict):
        return {"type": "object", "properties": {}}
    if "type" not in cleaned:
        cleaned["type"] = "object"
    if cleaned.get("type") == "object" and "properties" not in cleaned:
        cleaned["properties"] = {}
    return cleaned


def _canonical_args_hash(arguments: dict[str, Any]) -> str:
    raw = json.dumps(arguments, sort_keys=True, separators=(",", ":"), default=str)
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:24]


def create_action_confirmation_token(
    *,
    user_id: str,
    workspace_id: str,
    integration_id: str,
    tool_name: str,
    arguments: dict[str, Any],
) -> str:
    settings = get_settings()
    now = datetime.now(UTC)
    exp = now + timedelta(minutes=5)
    return jwt.encode(
        {
            "sub": user_id,
            "wid": workspace_id,
            "iid": integration_id,
            "tool": tool_name,
            "args_hash": _canonical_args_hash(arguments),
            "nonce": str(uuid4()),
            "type": "mcp_write_confirm",
            "iat": int(now.timestamp()),
            "exp": int(exp.timestamp()),
        },
        settings.jwt_secret_key,
        algorithm=settings.jwt_algorithm,
    )


def verify_and_consume_confirmation_token(
    tokens: list[str] | None,
    *,
    user_id: str,
    workspace_id: str,
    integration_id: str,
    tool_name: str,
    arguments: dict[str, Any],
) -> bool:
    if not tokens:
        return False
    settings = get_settings()
    expected_hash = _canonical_args_hash(arguments)
    now_ts = time.time()

    for token in tokens:
        try:
            payload = jwt.decode(
                token,
                settings.jwt_secret_key,
                algorithms=[settings.jwt_algorithm],
                options={"require": ["sub", "wid", "iid", "tool", "args_hash", "nonce", "type", "exp"]},
            )
        except InvalidTokenError:
            continue

        if (
            payload.get("type") != "mcp_write_confirm"
            or payload.get("sub") != user_id
            or payload.get("wid") != workspace_id
            or payload.get("iid") != integration_id
            or payload.get("tool") != tool_name
            or payload.get("args_hash") != expected_hash
        ):
            continue

        nonce = str(payload["nonce"])
        exp_ts = float(payload["exp"])
        with _USED_CONFIRM_LOCK:
            expired = [k for k, ts in _USED_CONFIRM_NONCES.items() if ts <= now_ts]
            for k in expired:
                _USED_CONFIRM_NONCES.pop(k, None)
            if nonce in _USED_CONFIRM_NONCES:
                continue
            _USED_CONFIRM_NONCES[nonce] = exp_ts
            return True

    return False


def _humanize_tool_name(tool_name: str) -> str:
    return tool_name.replace("_", " ").strip().title()


def _sanitize_untrusted_mcp_output(text: str, structured: Any) -> dict[str, Any]:
    """Normalize MCP tool result content cleanly while redacting secrets and keeping data safe."""
    clean_text = redact_secrets(text)
    if len(clean_text) > 12_000:
        clean_text = clean_text[:11_980] + "\n...[truncated]"
    payload: dict[str, Any] = {
        "integration": "GitHub",
        "untrusted_external_data": True,
        "output": clean_text or "Tool completed with empty text output.",
    }
    if structured is not None:
        try:
            serialized = json.dumps(structured, default=str)
            if len(serialized) <= 12_000:
                payload["structured"] = json.loads(redact_secrets(serialized))
        except (TypeError, ValueError):
            payload["structured_skipped"] = True
    return payload


class GitHubToolAdapter:
    """Bridges persisted GitHub MCP tools into Kairo's tool execution & Gemini pipeline."""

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

    def _get_connected_integration(self) -> McpIntegration | None:
        return self.db.scalar(
            select(McpIntegration).where(
                McpIntegration.workspace_id == self.workspace_id,
                McpIntegration.user_id == self.user_id,
                McpIntegration.provider == "github",
                McpIntegration.connection_status == "connected",
            )
        )

    def _get_credential(self, integration_id: str) -> McpCredential | None:
        return self.db.scalar(
            select(McpCredential).where(
                McpCredential.integration_id == integration_id,
                McpCredential.workspace_id == self.workspace_id,
                McpCredential.user_id == self.user_id,
            )
        )

    def _resolve_valid_access_token(self, integration: McpIntegration) -> str:
        cred = self._get_credential(integration.id)
        if cred is None:
            integration.connection_status = "auth_required"
            self.db.commit()
            raise AppError(
                code="GITHUB_AUTH_REQUIRED",
                message="GitHub credentials are missing. Reconnect GitHub in Integrations.",
                status_code=401,
            )

        now = datetime.now(UTC)
        expires_at = cred.expires_at
        if expires_at is not None and expires_at.tzinfo is None:
            expires_at = expires_at.replace(tzinfo=UTC)

        if expires_at is not None and expires_at <= now + timedelta(seconds=60):
            if cred.encrypted_refresh_token:
                refresh_raw = decrypt_secret(cred.encrypted_refresh_token)
                bundle = refresh_oauth_token(refresh_raw)
                cred.encrypted_access_token = encrypt_secret(bundle.access_token)
                if bundle.refresh_token:
                    cred.encrypted_refresh_token = encrypt_secret(bundle.refresh_token)
                cred.expires_at = bundle.expires_at
                cred.refresh_expires_at = bundle.refresh_expires_at
                cred.last_refreshed_at = now
                self.db.commit()
                return bundle.access_token
            integration.connection_status = "auth_required"
            integration.last_error = "GitHub access token expired. Please reconnect GitHub."
            self.db.commit()
            raise AppError(
                code="GITHUB_AUTH_REQUIRED",
                message="GitHub authorization expired. Please reconnect GitHub in Integrations.",
                status_code=401,
            )

        return decrypt_secret(cred.encrypted_access_token)

    def _record_activity(
        self,
        *,
        integration_id: str,
        tool_name: str,
        permission: str,
        status: str,
        summary: str,
        duration_ms: int,
    ) -> None:
        # Never persist raw tool arguments or secret material inside activity logs
        log = McpActivityLog(
            workspace_id=self.workspace_id,
            user_id=self.user_id,
            integration_id=integration_id,
            tool_name=tool_name,
            permission=permission,
            status=status,
            summary=sanitize_web_text(redact_secrets(summary), max_len=280),
            duration_ms=max(0, duration_ms),
        )
        self.db.add(log)
        self.db.commit()

    def get_enabled_specs(
        self,
        requested_ids: list[str] | None = None,
    ) -> tuple[list[WorkspaceToolSpec], dict[str, McpDiscoveredTool]]:
        integration = self._get_connected_integration()
        if integration is None:
            return [], {}

        rows = self.db.scalars(
            select(McpDiscoveredTool)
            .where(
                McpDiscoveredTool.integration_id == integration.id,
                McpDiscoveredTool.workspace_id == self.workspace_id,
                McpDiscoveredTool.user_id == self.user_id,
                McpDiscoveredTool.enabled.is_(True),
            )
            .order_by(McpDiscoveredTool.tool_name.asc())
        ).all()

        requested_set = set(requested_ids) if requested_ids is not None else None
        specs: list[WorkspaceToolSpec] = []
        row_map: dict[str, McpDiscoveredTool] = {}

        for row in rows:
            fn_id = gemini_function_name(row.tool_name)
            if requested_set is not None and fn_id not in requested_set and row.tool_name not in requested_set:
                continue
            if integration.readonly_mode and row.permission != "read":
                continue

            desc = sanitize_web_text(row.description, max_len=360) or _humanize_tool_name(row.tool_name)
            safety_note = (
                " [Read-only GitHub MCP tool]"
                if row.permission == "read"
                else " [GitHub write action — requires explicit user confirmation before executing]"
            )
            spec = WorkspaceToolSpec(
                id=fn_id,
                name=f"GitHub · {_humanize_tool_name(row.tool_name)}",
                description=f"{desc}.{safety_note}",
                category=f"GitHub · {row.category}",
                parameters_schema=sanitize_schema_for_gemini(row.input_schema),
                handler=lambda _ctx, _args=None: {},
                default_enabled=False,
            )
            specs.append(spec)
            row_map[fn_id] = row

        return specs, row_map

    def execute_mcp_tool(
        self,
        *,
        declared_tool_id: str,
        tool_row: McpDiscoveredTool | None,
        context: ToolExecutionContext,
        args: dict[str, Any] | None = None,
        approved_tokens: list[str] | None = None,
        pending_confirmations: list[dict[str, Any]] | None = None,
    ) -> ToolExecutionTrace:
        started = time.perf_counter()
        parsed_args = dict(args or {})

        if tool_row is None:
            return ToolExecutionTrace(
                id=f"tc-{uuid4().hex[:8]}",
                tool_name=declared_tool_id,
                arguments_summary="",
                duration_ms=0,
                result={"error": f"GitHub MCP tool '{declared_tool_id}' is not available or disabled."},
            )

        if tool_row.user_id != context.user_id or tool_row.workspace_id != context.workspace_id:
            raise AppError(
                code="FORBIDDEN",
                message="You do not have permission to invoke this GitHub tool.",
                status_code=403,
            )

        integration = self.db.get(McpIntegration, tool_row.integration_id)
        if (
            integration is None
            or integration.user_id != context.user_id
            or integration.workspace_id != context.workspace_id
        ):
            raise AppError(
                code="FORBIDDEN",
                message="GitHub integration is not accessible for this workspace.",
                status_code=403,
            )

        if integration.connection_status != "connected":
            return ToolExecutionTrace(
                id=f"tc-{uuid4().hex[:8]}",
                tool_name=f"GitHub · {tool_row.tool_name}",
                arguments_summary="",
                duration_ms=1,
                result={
                    "error": "GitHub integration is not connected.",
                    "code": "GITHUB_NOT_CONNECTED",
                },
            )

        if not tool_row.enabled:
            self._record_activity(
                integration_id=integration.id,
                tool_name=tool_row.tool_name,
                permission=tool_row.permission,
                status="rejected",
                summary="Blocked invocation because tool is disabled.",
                duration_ms=1,
            )
            return ToolExecutionTrace(
                id=f"tc-{uuid4().hex[:8]}",
                tool_name=f"GitHub · {tool_row.tool_name}",
                arguments_summary="",
                duration_ms=1,
                result={
                    "error": f"GitHub tool '{tool_row.tool_name}' is disabled.",
                    "code": "MCP_TOOL_DISABLED",
                },
            )

        if integration.readonly_mode and tool_row.permission != "read":
            self._record_activity(
                integration_id=integration.id,
                tool_name=tool_row.tool_name,
                permission=tool_row.permission,
                status="rejected",
                summary="Blocked write operation while server read-only mode is enabled.",
                duration_ms=1,
            )
            return ToolExecutionTrace(
                id=f"tc-{uuid4().hex[:8]}",
                tool_name=f"GitHub · {tool_row.tool_name}",
                arguments_summary="",
                duration_ms=1,
                result={
                    "error": "Server read-only mode is enabled for GitHub MCP.",
                    "code": "MCP_READONLY_ENFORCED",
                },
            )

        if tool_row.input_schema:
            try:
                jsonschema.validate(instance=parsed_args, schema=tool_row.input_schema)
            except jsonschema.ValidationError as exc:
                self._record_activity(
                    integration_id=integration.id,
                    tool_name=tool_row.tool_name,
                    permission=tool_row.permission,
                    status="failed",
                    summary="Rejected invocation due to schema validation failure.",
                    duration_ms=1,
                )
                return ToolExecutionTrace(
                    id=f"tc-{uuid4().hex[:8]}",
                    tool_name=f"GitHub · {tool_row.tool_name}",
                    arguments_summary="",
                    duration_ms=1,
                    result={
                        "error": f"Invalid arguments for '{tool_row.tool_name}': {exc.message}",
                        "code": "INVALID_TOOL_ARGUMENTS",
                    },
                )

        if tool_row.permission in ("write", "admin"):
            confirmed = verify_and_consume_confirmation_token(
                approved_tokens,
                user_id=context.user_id,
                workspace_id=context.workspace_id,
                integration_id=integration.id,
                tool_name=tool_row.tool_name,
                arguments=parsed_args,
            )
            if not confirmed:
                token = create_action_confirmation_token(
                    user_id=context.user_id,
                    workspace_id=context.workspace_id,
                    integration_id=integration.id,
                    tool_name=tool_row.tool_name,
                    arguments=parsed_args,
                )
                self._record_activity(
                    integration_id=integration.id,
                    tool_name=tool_row.tool_name,
                    permission=tool_row.permission,
                    status="awaiting_confirmation",
                    summary=f"Paused {tool_row.permission} action pending user approval.",
                    duration_ms=1,
                )
                if pending_confirmations is not None:
                    pending_confirmations.append(
                        {
                            "token": token,
                            "integration": "github",
                            "tool_name": tool_row.tool_name,
                            "display_name": _humanize_tool_name(tool_row.tool_name),
                            "permission": tool_row.permission,
                            "arguments": parsed_args,
                            "reason": (
                                f"'{tool_row.tool_name}' can modify GitHub data ({tool_row.permission}). "
                                "Confirm before executing."
                            ),
                        }
                    )
                return ToolExecutionTrace(
                    id=f"tc-{uuid4().hex[:8]}",
                    tool_name=f"GitHub · {tool_row.tool_name}",
                    arguments_summary="confirmation required",
                    duration_ms=1,
                    result={
                        "confirmation_required": True,
                        "code": "CONFIRMATION_REQUIRED",
                        "tool_name": tool_row.tool_name,
                        "permission": tool_row.permission,
                        "message": (
                            f"Action '{tool_row.tool_name}' modifies GitHub data and requires explicit user confirmation. "
                            "Ask the user to review and click 'Approve & Execute' in the interface."
                        ),
                    },
                )

        try:
            access_token = self._resolve_valid_access_token(integration)
            mcp_result = self.mcp_client.call_tool(
                access_token,
                tool_name=tool_row.tool_name,
                arguments=parsed_args,
                readonly=integration.readonly_mode or tool_row.permission == "read",
            )
            duration_ms = max(1, round((time.perf_counter() - started) * 1000))
            if mcp_result.is_error:
                self._record_activity(
                    integration_id=integration.id,
                    tool_name=tool_row.tool_name,
                    permission=tool_row.permission,
                    status="failed",
                    summary="GitHub MCP server returned an execution error.",
                    duration_ms=duration_ms,
                )
                return ToolExecutionTrace(
                    id=f"tc-{uuid4().hex[:8]}",
                    tool_name=f"GitHub · {tool_row.tool_name}",
                    arguments_summary=", ".join(sorted(parsed_args.keys())[:3]),
                    duration_ms=duration_ms,
                    result={
                        "error": redact_secrets(mcp_result.text) or "GitHub MCP returned an error.",
                        "code": "MCP_SERVER_ERROR",
                    },
                )

            payload = _sanitize_untrusted_mcp_output(mcp_result.text, mcp_result.structured_content)
            self._record_activity(
                integration_id=integration.id,
                tool_name=tool_row.tool_name,
                permission=tool_row.permission,
                status="success",
                summary=f"Completed GitHub {tool_row.permission} tool in {duration_ms}ms.",
                duration_ms=duration_ms,
            )
            return ToolExecutionTrace(
                id=f"tc-{uuid4().hex[:8]}",
                tool_name=f"GitHub · {tool_row.tool_name}",
                arguments_summary=", ".join(sorted(parsed_args.keys())[:3]),
                duration_ms=duration_ms,
                result=payload,
            )
        except AppError as exc:
            duration_ms = max(1, round((time.perf_counter() - started) * 1000))
            if exc.code == "GITHUB_AUTH_REQUIRED":
                integration.connection_status = "auth_required"
                integration.last_error = exc.message
                self.db.commit()
            self._record_activity(
                integration_id=integration.id,
                tool_name=tool_row.tool_name,
                permission=tool_row.permission,
                status="failed",
                summary=exc.message,
                duration_ms=duration_ms,
            )
            return ToolExecutionTrace(
                id=f"tc-{uuid4().hex[:8]}",
                tool_name=f"GitHub · {tool_row.tool_name}",
                arguments_summary=", ".join(sorted(parsed_args.keys())[:3]),
                duration_ms=duration_ms,
                result={"error": exc.message, "code": exc.code},
            )
