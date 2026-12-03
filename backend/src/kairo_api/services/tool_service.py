from __future__ import annotations

from datetime import UTC, datetime
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.orm import Session

from kairo_api.ai.search import (
    VALID_SEARCH_MODES,
    DuckDuckGoSearchProvider,
    GoogleSearchGroundingProvider,
    SearchMode,
    SearchProviderError,
    SearchService,
    is_grounding_supported_model,
)
from kairo_api.ai.tools import (
    ToolExecutionContext,
    ToolExecutionTrace,
    WorkspaceToolSpec,
    execute_tool,
    get_tool_spec,
    list_tool_specs,
)
from kairo_api.config import get_settings
from kairo_api.errors import AppError
from kairo_api.models import ProviderCredential, WorkspaceTool
from kairo_api.schemas import WorkspaceToolResponse, WorkspaceToolUpdate
from kairo_api.security import decrypt_secret


def _normalize_web_search_config(raw: dict | None) -> dict:
    cfg = dict(raw or {})
    mode = str(cfg.get("search_mode") or "automatic").strip().lower()
    if mode not in VALID_SEARCH_MODES:
        mode = "automatic"
    fallback_enabled = cfg.get("fallback_enabled")
    return {
        **cfg,
        "search_mode": mode,
        "fallback_enabled": True if fallback_enabled is None else bool(fallback_enabled),
    }


class ToolService:
    """Manages per-user tool enablement, config, and execution."""

    def __init__(self, db: Session, workspace_id: str, user_id: str):
        self.db = db
        self.workspace_id = workspace_id
        self.user_id = user_id

    def _get_gemini_credential(self) -> ProviderCredential | None:
        return self.db.scalar(
            select(ProviderCredential).where(
                ProviderCredential.user_id == self.user_id,
                ProviderCredential.provider == "gemini",
            )
        )

    def _web_search_metadata(self, config: dict) -> dict:
        cred = self._get_gemini_credential()
        has_key = bool(cred and cred.encrypted_api_key)
        selected_model = cred.selected_model if cred else ""
        model_supported = bool(selected_model and is_grounding_supported_model(selected_model))
        fallback_enabled = bool(config.get("fallback_enabled", True))
        search_mode = str(config.get("search_mode", "automatic"))

        if not has_key:
            note = (
                "Connect a Gemini API key in Settings to enable Google Search grounding. "
                + (
                    "DuckDuckGo fallback is active."
                    if fallback_enabled
                    else "DuckDuckGo fallback is disabled."
                )
            )
        elif selected_model and not model_supported:
            note = (
                f"Selected model '{selected_model}' does not support Google Search grounding. "
                + (
                    "DuckDuckGo fallback will handle web search."
                    if fallback_enabled
                    else "Switch to a Gemini 2.0/2.5/3 model or enable DuckDuckGo fallback."
                )
            )
        else:
            note = "Google Search grounding is ready via your Gemini provider."

        return {
            "primary_provider": "google_search",
            "fallback_provider": "duckduckgo",
            "search_mode": search_mode,
            "fallback_enabled": fallback_enabled,
            "google_grounding_available": has_key and (not selected_model or model_supported),
            "gemini_configured": has_key,
            "selected_model": selected_model,
            "selected_model_supports_grounding": model_supported if selected_model else has_key,
            "status_note": note,
        }

    def _stored_by_key(self) -> dict[str, WorkspaceTool]:
        rows = self.db.scalars(
            select(WorkspaceTool).where(
                WorkspaceTool.workspace_id == self.workspace_id,
                WorkspaceTool.user_id == self.user_id,
            )
        ).all()
        return {row.tool_key: row for row in rows}

    def _to_response(
        self,
        spec: WorkspaceToolSpec,
        *,
        enabled: bool,
        raw_config: dict | None,
    ) -> WorkspaceToolResponse:
        config = (
            _normalize_web_search_config(raw_config)
            if spec.id == "web_search"
            else dict(raw_config or {})
        )
        metadata = self._web_search_metadata(config) if spec.id == "web_search" else {}
        return WorkspaceToolResponse(
            id=spec.id,
            name=spec.name,
            description=spec.description,
            category=spec.category,
            enabled=enabled,
            parameters_schema=spec.parameters_schema,
            config=config,
            metadata=metadata,
        )

    def list_tools(self) -> list[WorkspaceToolResponse]:
        stored = self._stored_by_key()
        results: list[WorkspaceToolResponse] = []
        for spec in list_tool_specs():
            row = stored.get(spec.id)
            enabled = row.enabled if row is not None else spec.default_enabled
            results.append(
                self._to_response(
                    spec,
                    enabled=enabled,
                    raw_config=row.config if row is not None else None,
                )
            )
        return results

    def get_web_search_settings(self) -> tuple[SearchMode, bool]:
        row = self.db.scalar(
            select(WorkspaceTool).where(
                WorkspaceTool.workspace_id == self.workspace_id,
                WorkspaceTool.user_id == self.user_id,
                WorkspaceTool.tool_key == "web_search",
            )
        )
        cfg = _normalize_web_search_config(row.config if row is not None else None)
        mode = cfg["search_mode"]
        resolved_mode: SearchMode = mode if mode in VALID_SEARCH_MODES else "automatic"  # type: ignore[assignment]
        return resolved_mode, bool(cfg["fallback_enabled"])

    def build_search_service(self, *, fallback_enabled: bool | None = None) -> SearchService:
        _, stored_fallback = self.get_web_search_settings()
        effective_fallback = stored_fallback if fallback_enabled is None else fallback_enabled
        google_provider: GoogleSearchGroundingProvider | None = None

        settings = get_settings()
        cred = self._get_gemini_credential()
        if (
            cred is not None
            and cred.encrypted_api_key
            and settings.environment != "test"
        ):
            google_provider = GoogleSearchGroundingProvider(
                api_key=decrypt_secret(cred.encrypted_api_key)
            )

        return SearchService(
            google_provider=google_provider,
            duckduckgo_provider=DuckDuckGoSearchProvider(),
            fallback_enabled=effective_fallback,
        )

    def update_tool(
        self,
        tool_id: str,
        payload: WorkspaceToolUpdate,
    ) -> WorkspaceToolResponse:
        spec = get_tool_spec(tool_id)
        if spec is None:
            raise AppError(
                code="TOOL_NOT_FOUND",
                message=f"Tool '{tool_id}' was not found",
                status_code=404,
            )

        next_config: dict | None = dict(payload.config) if payload.config is not None else None
        if tool_id == "web_search" and next_config is not None:
            if "search_mode" in next_config:
                raw_mode = str(next_config["search_mode"]).strip().lower()
                if raw_mode not in VALID_SEARCH_MODES:
                    raise AppError(
                        code="INVALID_TOOL_CONFIG",
                        message=f"Invalid search_mode '{next_config['search_mode']}'. Must be automatic, always, or manual.",
                        status_code=400,
                    )
                next_config["search_mode"] = raw_mode
            if "fallback_enabled" in next_config:
                next_config["fallback_enabled"] = bool(next_config["fallback_enabled"])

        row = self.db.scalar(
            select(WorkspaceTool).where(
                WorkspaceTool.workspace_id == self.workspace_id,
                WorkspaceTool.user_id == self.user_id,
                WorkspaceTool.tool_key == tool_id,
            )
        )
        if row is None:
            merged_cfg = next_config if next_config is not None else {}
            if tool_id == "web_search":
                merged_cfg = _normalize_web_search_config(merged_cfg)
            row = WorkspaceTool(
                workspace_id=self.workspace_id,
                user_id=self.user_id,
                tool_key=tool_id,
                enabled=payload.enabled if payload.enabled is not None else spec.default_enabled,
                config=merged_cfg,
            )
            self.db.add(row)
        else:
            if payload.enabled is not None:
                row.enabled = payload.enabled
            if next_config is not None:
                merged = {**(row.config or {}), **next_config}
                row.config = (
                    _normalize_web_search_config(merged)
                    if tool_id == "web_search"
                    else merged
                )
            row.updated_at = datetime.now(UTC)

        self.db.commit()
        self.db.refresh(row)
        return self._to_response(spec, enabled=row.enabled, raw_config=row.config)

    def get_enabled_specs(
        self,
        requested_ids: list[str] | None = None,
    ) -> list[WorkspaceToolSpec]:
        if requested_ids is not None:
            allowed = set(requested_ids)
            return [spec for spec in list_tool_specs() if spec.id in allowed]

        stored = self._stored_by_key()
        enabled_specs: list[WorkspaceToolSpec] = []
        for spec in list_tool_specs():
            row = stored.get(spec.id)
            if row.enabled if row is not None else spec.default_enabled:
                enabled_specs.append(spec)
        return enabled_specs

    def test_tool(
        self,
        tool_id: str,
        *,
        args: dict,
        context: ToolExecutionContext,
    ) -> ToolExecutionTrace:
        if get_tool_spec(tool_id) is None:
            raise AppError(
                code="TOOL_NOT_FOUND",
                message=f"Tool '{tool_id}' was not found",
                status_code=404,
            )

        if tool_id == "web_search":
            cred = self._get_gemini_credential()
            model = cred.selected_model if cred and cred.selected_model else "gemini-2.5-flash"
            query = str((args or {}).get("query") or "")
            try:
                max_results = int((args or {}).get("max_results", 5))
            except (TypeError, ValueError):
                max_results = 5
            region = str((args or {}).get("region") or "wt-wt")

            search_service = self.build_search_service()
            try:
                response = search_service.search(
                    query=query,
                    model=model,
                    max_results=max_results,
                    region=region,
                    context=context,
                )
                return ToolExecutionTrace(
                    id=f"tc-{uuid4().hex[:8]}",
                    tool_name="web_search",
                    arguments_summary=f'query="{query.strip()}"',
                    duration_ms=1,
                    result=response.to_tool_payload(query.strip()),
                )
            except SearchProviderError as exc:
                return ToolExecutionTrace(
                    id=f"tc-{uuid4().hex[:8]}",
                    tool_name="web_search",
                    arguments_summary=f'query="{query.strip()}"',
                    duration_ms=1,
                    result={
                        "error": exc.message,
                        "code": exc.code,
                        "recoverable": exc.recoverable,
                        "results": [],
                    },
                )

        return execute_tool(tool_id, context, args)
