from typing import Annotated

from fastapi import APIRouter, Depends, Request
from sqlalchemy.orm import Session

from kairo_api.ai.tools import ToolExecutionContext
from kairo_api.auth import CurrentUser
from kairo_api.db import get_db
from kairo_api.schemas import (
    ToolTestRequest,
    ToolTestResponse,
    WorkspaceToolResponse,
    WorkspaceToolUpdate,
)
from kairo_api.services import ToolService

tools_router = APIRouter(prefix="/api/v1/tools", tags=["tools"])
DbSession = Annotated[Session, Depends(get_db)]


def extract_client_ip(request: Request) -> str | None:
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        first = forwarded.split(",", 1)[0].strip()
        if first:
            return first
    real_ip = request.headers.get("x-real-ip")
    if real_ip:
        return real_ip.strip()
    return request.client.host if request.client else None


def get_tool_service(db: DbSession, user: CurrentUser) -> ToolService:
    return ToolService(db=db, workspace_id=user.workspace_id, user_id=user.id)


ToolServiceDependency = Annotated[ToolService, Depends(get_tool_service)]


@tools_router.get("", response_model=list[WorkspaceToolResponse])
def list_tools(service: ToolServiceDependency) -> list[WorkspaceToolResponse]:
    return service.list_tools()


@tools_router.patch("/{tool_id}", response_model=WorkspaceToolResponse)
def update_tool(
    tool_id: str,
    payload: WorkspaceToolUpdate,
    service: ToolServiceDependency,
) -> WorkspaceToolResponse:
    return service.update_tool(tool_id, payload)


@tools_router.post("/{tool_id}/test", response_model=ToolTestResponse)
def test_tool(
    tool_id: str,
    payload: ToolTestRequest,
    request: Request,
    user: CurrentUser,
    service: ToolServiceDependency,
) -> ToolTestResponse:
    ctx = ToolExecutionContext(
        workspace_id=user.workspace_id,
        user_id=user.id,
        client_ip=extract_client_ip(request),
        client_timezone=payload.client_timezone,
        client_location=payload.client_location,
    )
    trace = service.test_tool(tool_id, args=payload.args, context=ctx)
    return ToolTestResponse(
        tool_id=tool_id,
        tool_name=trace.tool_name,
        arguments_summary=trace.arguments_summary,
        duration_ms=trace.duration_ms,
        result=trace.result,
    )
