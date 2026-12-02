from __future__ import annotations

from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from kairo_api.ai.tools import (
    ToolExecutionContext,
    ToolExecutionTrace,
    WorkspaceToolSpec,
    execute_tool,
    get_tool_spec,
    list_tool_specs,
)
from kairo_api.errors import AppError
from kairo_api.models import WorkspaceTool
from kairo_api.schemas import WorkspaceToolResponse, WorkspaceToolUpdate


class ToolService:
    """Manages per-user tool enablement, config, and execution."""

    def __init__(self, db: Session, workspace_id: str, user_id: str):
        self.db = db
        self.workspace_id = workspace_id
        self.user_id = user_id

    def _stored_by_key(self) -> dict[str, WorkspaceTool]:
        rows = self.db.scalars(
            select(WorkspaceTool).where(
                WorkspaceTool.workspace_id == self.workspace_id,
                WorkspaceTool.user_id == self.user_id,
            )
        ).all()
        return {row.tool_key: row for row in rows}

    def list_tools(self) -> list[WorkspaceToolResponse]:
        stored = self._stored_by_key()
        results: list[WorkspaceToolResponse] = []
        for spec in list_tool_specs():
            row = stored.get(spec.id)
            enabled = row.enabled if row is not None else spec.default_enabled
            config = dict(row.config or {}) if row is not None else {}
            results.append(
                WorkspaceToolResponse(
                    id=spec.id,
                    name=spec.name,
                    description=spec.description,
                    category=spec.category,
                    enabled=enabled,
                    parameters_schema=spec.parameters_schema,
                    config=config,
                )
            )
        return results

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

        row = self.db.scalar(
            select(WorkspaceTool).where(
                WorkspaceTool.workspace_id == self.workspace_id,
                WorkspaceTool.user_id == self.user_id,
                WorkspaceTool.tool_key == tool_id,
            )
        )
        if row is None:
            row = WorkspaceTool(
                workspace_id=self.workspace_id,
                user_id=self.user_id,
                tool_key=tool_id,
                enabled=payload.enabled if payload.enabled is not None else spec.default_enabled,
                config=dict(payload.config or {}),
            )
            self.db.add(row)
        else:
            if payload.enabled is not None:
                row.enabled = payload.enabled
            if payload.config is not None:
                row.config = dict(payload.config)
            row.updated_at = datetime.now(UTC)

        self.db.commit()
        self.db.refresh(row)
        return WorkspaceToolResponse(
            id=spec.id,
            name=spec.name,
            description=spec.description,
            category=spec.category,
            enabled=row.enabled,
            parameters_schema=spec.parameters_schema,
            config=dict(row.config or {}),
        )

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
        return execute_tool(tool_id, context, args)
