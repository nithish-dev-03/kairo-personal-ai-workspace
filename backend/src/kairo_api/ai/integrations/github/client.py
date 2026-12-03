from __future__ import annotations

import asyncio
import concurrent.futures
import logging
import re
from collections.abc import Coroutine
from dataclasses import dataclass, field
from typing import Any

import httpx
import httpx2
import mcp.types as mt
from mcp import ClientSession
from mcp.client.streamable_http import streamable_http_client
from mcp.shared._httpx_utils import create_mcp_http_client

from kairo_api.config import get_settings
from kairo_api.errors import AppError

logger = logging.getLogger("kairo_api.integrations.github.client")

TRUSTED_GITHUB_MCP_ENDPOINT = "https://api.githubcopilot.com/mcp/"
GITHUB_USER_API_URL = "https://api.github.com/user"

_SECRET_RE = re.compile(
    r"(?:gh[pousr]_[A-Za-z0-9_]{8,}|github_pat_[A-Za-z0-9_]{10,}|Bearer\s+[A-Za-z0-9._\-+=]+)",
    re.IGNORECASE,
)


def redact_secrets(text: str) -> str:
    """Strip any GitHub PAT/OAuth bearer token patterns from error strings or logs."""
    return _SECRET_RE.sub("[REDACTED]", text or "")


def validate_trusted_github_endpoint(endpoint: str) -> str:
    clean = endpoint.strip()
    if not clean.startswith("https://api.githubcopilot.com/mcp"):
        raise AppError(
            code="UNTRUSTED_MCP_ENDPOINT",
            message="Only GitHub's official remote MCP endpoint is permitted.",
            status_code=400,
        )
    return clean


def _run_async[T](coro: Coroutine[Any, Any, T]) -> T:
    """Run an async MCP coroutine safely from sync FastAPI routes or worker threads."""
    try:
        asyncio.get_running_loop()
    except RuntimeError:
        return asyncio.run(coro)

    with concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
        future = pool.submit(asyncio.run, coro)
        return future.result()


@dataclass(slots=True)
class GitHubAccountInfo:
    login: str
    display_name: str
    avatar_url: str | None = None
    scopes: list[str] = field(default_factory=list)


@dataclass(slots=True)
class DiscoveredMcpToolDef:
    name: str
    description: str
    input_schema: dict[str, Any]
    annotations: dict[str, Any] = field(default_factory=dict)


@dataclass(slots=True)
class GitHubMcpServerInfo:
    server_name: str
    server_version: str
    protocol_version: str


@dataclass(slots=True)
class GitHubMcpCallResult:
    is_error: bool
    text: str
    structured_content: dict[str, Any] | list[Any] | None = None


def _extract_http_status(exc: Exception) -> int | None:
    for candidate in (exc, getattr(exc, "__cause__", None), getattr(exc, "__context__", None)):
        if candidate is None:
            continue
        status = getattr(candidate, "status_code", None) or getattr(candidate, "code", None)
        if isinstance(status, int):
            return status
        response = getattr(candidate, "response", None)
        if response is not None and isinstance(getattr(response, "status_code", None), int):
            return int(response.status_code)
    # Inspect ExceptionGroup / BaseExceptionGroup sub-exceptions created by AnyIO TaskGroups
    sub_excs = getattr(exc, "exceptions", None)
    if isinstance(sub_excs, (list, tuple)):
        for sub in sub_excs:
            if isinstance(sub, Exception):
                nested = _extract_http_status(sub)
                if nested is not None:
                    return nested
    return None


def _contains_exception_type(exc: BaseException, target_types: tuple[type[BaseException], ...]) -> bool:
    if isinstance(exc, target_types):
        return True
    sub_excs = getattr(exc, "exceptions", None)
    if isinstance(sub_excs, (list, tuple)):
        return any(_contains_exception_type(sub, target_types) for sub in sub_excs)
    cause = getattr(exc, "__cause__", None) or getattr(exc, "__context__", None)
    if isinstance(cause, BaseException):
        return _contains_exception_type(cause, target_types)
    return False


def _map_mcp_exception(exc: Exception, *, phase: str) -> AppError:
    if isinstance(exc, AppError):
        return exc

    status_code = _extract_http_status(exc)
    raw_msg = redact_secrets(str(exc)).lower()

    if status_code in (401, 403) or "401" in raw_msg or "unauthorized" in raw_msg or "bad credentials" in raw_msg:
        return AppError(
            code="GITHUB_AUTH_REQUIRED",
            message="GitHub rejected the credential. Reconnect or update your GitHub authorization.",
            status_code=401,
        )

    if _contains_exception_type(
        exc,
        (TimeoutError, httpx.TimeoutException, httpx2.TimeoutException),
    ) or "timeout" in raw_msg or "timed out" in raw_msg:
        return AppError(
            code="MCP_TIMEOUT",
            message=f"GitHub MCP timed out during {phase}. Please retry.",
            status_code=504,
        )

    code = "MCP_INIT_FAILED" if phase in ("handshake", "discovery") else "MCP_TOOL_EXECUTION_FAILED"
    return AppError(
        code=code,
        message=f"GitHub MCP {phase} failed. Verify your token permissions and connectivity.",
        status_code=502,
    )


class GitHubMcpClient:
    """
    Manages remote Streamable HTTP MCP sessions against GitHub's official server
    using the official `mcp` Python SDK.
    """

    def __init__(self, *, endpoint: str | None = None, timeout_seconds: float | None = None):
        settings = get_settings()
        self.endpoint = validate_trusted_github_endpoint(
            endpoint or settings.github_mcp_endpoint or TRUSTED_GITHUB_MCP_ENDPOINT
        )
        self.timeout_seconds = float(timeout_seconds or settings.mcp_request_timeout_seconds)

    def verify_github_account(self, token: str) -> GitHubAccountInfo:
        """Verify token authenticity against GitHub REST /user before initializing MCP."""
        clean_token = token.strip()
        if not clean_token:
            raise AppError(
                code="GITHUB_AUTH_REQUIRED",
                message="GitHub access token cannot be empty.",
                status_code=400,
            )

        headers = {
            "Authorization": f"Bearer {clean_token}",
            "Accept": "application/vnd.github+json",
            "User-Agent": "Kairo-Workspace/0.2",
        }
        try:
            with httpx.Client(timeout=min(self.timeout_seconds, 15.0)) as client:
                resp = client.get(GITHUB_USER_API_URL, headers=headers)
        except httpx.TimeoutException as exc:
            raise AppError(
                code="GITHUB_TIMEOUT",
                message="Timed out contacting GitHub to verify your account.",
                status_code=504,
            ) from exc
        except httpx.HTTPError as exc:
            logger.warning(
                "GitHub user verification transport failure: %s",
                redact_secrets(str(exc)),
            )
            raise AppError(
                code="GITHUB_UNREACHABLE",
                message="Unable to reach GitHub authentication API.",
                status_code=502,
            ) from exc

        if resp.status_code in (401, 403):
            raise AppError(
                code="GITHUB_INVALID_CREDENTIALS",
                message="GitHub rejected the supplied token or required permissions are missing.",
                status_code=401,
            )
        if resp.status_code >= 400:
            raise AppError(
                code="GITHUB_VERIFICATION_FAILED",
                message="GitHub returned an unexpected error while verifying the account.",
                status_code=502,
            )

        payload = resp.json()
        login = str(payload.get("login") or "").strip()
        if not login:
            raise AppError(
                code="GITHUB_VERIFICATION_FAILED",
                message="GitHub account response did not include a valid username.",
                status_code=502,
            )

        display_name = str(payload.get("name") or login).strip()
        avatar_url = str(payload.get("avatar_url") or "").strip() or None
        raw_scopes = resp.headers.get("x-oauth-scopes", "")
        scopes = [s.strip() for s in raw_scopes.split(",") if s.strip()]
        return GitHubAccountInfo(
            login=login,
            display_name=display_name,
            avatar_url=avatar_url,
            scopes=scopes,
        )

    def _build_mcp_headers(self, token: str, *, readonly: bool) -> dict[str, str]:
        headers = {
            "Authorization": f"Bearer {token.strip()}",
            "Accept": "application/json, text/event-stream",
            "User-Agent": "Kairo-Workspace/0.2",
        }
        if readonly:
            headers["X-MCP-Readonly"] = "true"
        return headers

    async def _initialize_and_list_async(
        self,
        token: str,
        *,
        readonly: bool,
    ) -> tuple[GitHubMcpServerInfo, list[DiscoveredMcpToolDef]]:
        timeout = httpx2.Timeout(min(self.timeout_seconds, 15.0), read=self.timeout_seconds)
        headers = self._build_mcp_headers(token, readonly=readonly)
        discovered: list[DiscoveredMcpToolDef] = []

        async with (
            create_mcp_http_client(headers=headers, timeout=timeout) as http_client,
            streamable_http_client(
                self.endpoint,
                http_client=http_client,
                terminate_on_close=True,
            ) as (read_stream, write_stream),
            ClientSession(
                read_stream,
                write_stream,
                read_timeout_seconds=self.timeout_seconds,
            ) as session,
        ):
                    init_res = await session.initialize()
                    server_info_obj = getattr(init_res, "server_info", None)
                    server_name = str(getattr(server_info_obj, "name", "") or "GitHub MCP")
                    server_version = str(getattr(server_info_obj, "version", "") or "")
                    protocol_version = str(getattr(init_res, "protocol_version", "") or "")

                    cursor: str | None = None
                    for _ in range(10):
                        params = (
                            mt.PaginatedRequestParams(cursor=cursor)
                            if cursor is not None
                            else None
                        )
                        list_res = await session.list_tools(params=params)
                        for tool in getattr(list_res, "tools", []) or []:
                            ann_obj = getattr(tool, "annotations", None)
                            annotations: dict[str, Any] = {}
                            if ann_obj is not None:
                                if hasattr(ann_obj, "model_dump"):
                                    annotations = ann_obj.model_dump(exclude_none=True)
                                elif isinstance(ann_obj, dict):
                                    annotations = dict(ann_obj)
                            input_schema = getattr(tool, "input_schema", None) or {
                                "type": "object",
                                "properties": {},
                            }
                            discovered.append(
                                DiscoveredMcpToolDef(
                                    name=str(getattr(tool, "name", "")),
                                    description=str(getattr(tool, "description", "") or ""),
                                    input_schema=dict(input_schema),
                                    annotations=annotations,
                                )
                            )
                        next_cursor = getattr(list_res, "next_cursor", None)
                        if not next_cursor:
                            break
                        cursor = str(next_cursor)

                    return (
                        GitHubMcpServerInfo(
                            server_name=server_name,
                            server_version=server_version,
                            protocol_version=protocol_version,
                        ),
                        discovered,
                    )

    def initialize_and_list_tools(
        self,
        token: str,
        *,
        readonly: bool = False,
    ) -> tuple[GitHubMcpServerInfo, list[DiscoveredMcpToolDef]]:
        """Initialize the remote MCP session and discover tools via `tools/list`."""
        try:
            return _run_async(self._initialize_and_list_async(token, readonly=readonly))
        except Exception as exc:
            logger.warning(
                "GitHub MCP discovery failed: %s",
                redact_secrets(str(exc)),
            )
            raise _map_mcp_exception(exc, phase="discovery") from exc

    async def _call_tool_async(
        self,
        token: str,
        *,
        tool_name: str,
        arguments: dict[str, Any],
        readonly: bool,
    ) -> GitHubMcpCallResult:
        timeout = httpx2.Timeout(min(self.timeout_seconds, 15.0), read=self.timeout_seconds)
        headers = self._build_mcp_headers(token, readonly=readonly)

        async with (
            create_mcp_http_client(headers=headers, timeout=timeout) as http_client,
            streamable_http_client(
                self.endpoint,
                http_client=http_client,
                terminate_on_close=True,
            ) as (read_stream, write_stream),
            ClientSession(
                read_stream,
                write_stream,
                read_timeout_seconds=self.timeout_seconds,
            ) as session,
        ):
                    await session.initialize()
                    result = await session.call_tool(tool_name, arguments)

        text_parts: list[str] = []
        for item in getattr(result, "content", []) or []:
            item_text = getattr(item, "text", None)
            if isinstance(item_text, str) and item_text.strip():
                text_parts.append(item_text.strip())
            elif getattr(item, "type", None) == "resource":
                res_obj = getattr(item, "resource", None)
                res_text = getattr(res_obj, "text", None)
                if isinstance(res_text, str) and res_text.strip():
                    text_parts.append(res_text.strip())

        structured = getattr(result, "structured_content", None)
        return GitHubMcpCallResult(
            is_error=bool(getattr(result, "is_error", False)),
            text="\n\n".join(text_parts).strip(),
            structured_content=structured,
        )

    def call_tool(
        self,
        token: str,
        *,
        tool_name: str,
        arguments: dict[str, Any],
        readonly: bool = True,
    ) -> GitHubMcpCallResult:
        """Execute a verified GitHub MCP tool over Streamable HTTP."""
        try:
            return _run_async(
                self._call_tool_async(
                    token,
                    tool_name=tool_name,
                    arguments=arguments,
                    readonly=readonly,
                )
            )
        except Exception as exc:
            logger.warning(
                "GitHub MCP tool execution failed: %s",
                redact_secrets(str(exc)),
            )
            raise _map_mcp_exception(exc, phase="tool execution") from exc
