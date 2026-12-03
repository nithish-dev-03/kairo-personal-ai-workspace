from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response, status
from sqlalchemy.orm import Session

from kairo_api.auth import CurrentUser
from kairo_api.db import get_db
from kairo_api.routes.chat import _build_chat_dependencies
from kairo_api.routes.core import _resolve_embedder
from kairo_api.routes.tools import extract_client_ip
from kairo_api.schemas import (
    Page,
    WorkflowApprovalRequest,
    WorkflowCreate,
    WorkflowResponse,
    WorkflowRunRequest,
    WorkflowRunResponse,
    WorkflowUpdate,
)
from kairo_api.services.workflow_service import WorkflowService

workflows_router = APIRouter(prefix="/api/v1/workflows", tags=["workflows"])
DbSession = Annotated[Session, Depends(get_db)]


def get_workflow_read_service(db: DbSession, user: CurrentUser) -> WorkflowService:
    return WorkflowService(db=db, workspace_id=user.workspace_id, user_id=user.id)


def get_workflow_run_service(db: DbSession, user: CurrentUser) -> WorkflowService:
    provider, embedder, provider_service = _build_chat_dependencies(db, user)
    cred = provider_service.get_credential()
    model_resolver = (
        provider_service.resolve_model
        if cred and cred.encrypted_api_key
        else None
    )
    resolved_embedder = embedder or _resolve_embedder(db, user)
    return WorkflowService(
        db=db,
        workspace_id=user.workspace_id,
        user_id=user.id,
        provider=provider,
        embedder=resolved_embedder,
        model_resolver=model_resolver,
    )


WorkflowReadDependency = Annotated[WorkflowService, Depends(get_workflow_read_service)]
WorkflowRunDependency = Annotated[WorkflowService, Depends(get_workflow_run_service)]


@workflows_router.get("", response_model=Page)
def list_workflows(
    service: WorkflowReadDependency,
    offset: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=100),
) -> Page:
    items, total = service.list_workflows(offset=offset, limit=limit)
    return Page(
        items=[WorkflowResponse.model_validate(item) for item in items],
        total=total,
    )


@workflows_router.post("", response_model=WorkflowResponse, status_code=status.HTTP_201_CREATED)
def create_workflow(
    payload: WorkflowCreate,
    service: WorkflowReadDependency,
) -> WorkflowResponse:
    return WorkflowResponse.model_validate(service.create_workflow(payload))


@workflows_router.get("/{workflow_id}", response_model=WorkflowResponse)
def get_workflow(
    workflow_id: str,
    service: WorkflowReadDependency,
) -> WorkflowResponse:
    return WorkflowResponse.model_validate(service.get_workflow(workflow_id))


@workflows_router.patch("/{workflow_id}", response_model=WorkflowResponse)
def update_workflow(
    workflow_id: str,
    payload: WorkflowUpdate,
    service: WorkflowReadDependency,
) -> WorkflowResponse:
    return WorkflowResponse.model_validate(service.update_workflow(workflow_id, payload))


@workflows_router.delete("/{workflow_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_workflow(
    workflow_id: str,
    service: WorkflowReadDependency,
) -> Response:
    service.delete_workflow(workflow_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@workflows_router.get("/{workflow_id}/runs", response_model=list[WorkflowRunResponse])
def list_workflow_runs(
    workflow_id: str,
    service: WorkflowReadDependency,
    limit: int = Query(20, ge=1, le=50),
) -> list[WorkflowRunResponse]:
    runs = service.list_runs(workflow_id, limit=limit)
    return [WorkflowRunResponse.model_validate(run) for run in runs]


@workflows_router.post("/{workflow_id}/run", response_model=WorkflowRunResponse)
def run_workflow(
    workflow_id: str,
    payload: WorkflowRunRequest,
    request: Request,
    service: WorkflowRunDependency,
) -> WorkflowRunResponse:
    run = service.run_workflow(
        workflow_id,
        payload,
        client_ip=extract_client_ip(request),
    )
    return WorkflowRunResponse.model_validate(run)


@workflows_router.post("/{workflow_id}/runs/{run_id}/approve", response_model=WorkflowRunResponse)
def approve_workflow_run(
    workflow_id: str,
    run_id: str,
    payload: WorkflowApprovalRequest,
    request: Request,
    service: WorkflowRunDependency,
) -> WorkflowRunResponse:
    run = service.approve_run(
        workflow_id,
        run_id,
        payload,
        client_ip=extract_client_ip(request),
    )
    return WorkflowRunResponse.model_validate(run)
