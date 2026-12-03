from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy.orm import Session

from kairo_api.ai.integrations.github import GitHubIntegrationService
from kairo_api.ai.integrations.github.schemas import (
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
from kairo_api.auth import CurrentUser
from kairo_api.config import get_settings
from kairo_api.db import get_db
from kairo_api.middleware import rate_limiter

integrations_router = APIRouter(prefix="/api/v1/integrations", tags=["integrations"])
DbSession = Annotated[Session, Depends(get_db)]


def get_github_integration_service(
    db: DbSession,
    user: CurrentUser,
) -> GitHubIntegrationService:
    return GitHubIntegrationService(
        db=db,
        workspace_id=user.workspace_id,
        user_id=user.id,
    )


GitHubIntegrationDependency = Annotated[
    GitHubIntegrationService,
    Depends(get_github_integration_service),
]


def _enforce_integration_rate_limit(request: Request, user: CurrentUser) -> None:
    _ = request
    settings = get_settings()
    rate_limiter.check(f"integrations:{user.id}", settings.rate_limit_auth_per_minute)


@integrations_router.get("", response_model=IntegrationsOverviewResponse)
def get_integrations_overview(
    service: GitHubIntegrationDependency,
) -> IntegrationsOverviewResponse:
    return service.get_overview()


@integrations_router.get("/github", response_model=GitHubIntegrationDetailResponse)
def get_github_integration(
    service: GitHubIntegrationDependency,
) -> GitHubIntegrationDetailResponse:
    return service.get_github_detail()


@integrations_router.post("/github/connect", response_model=GitHubIntegrationDetailResponse)
def connect_github_pat(
    payload: GitHubConnectPatRequest,
    request: Request,
    user: CurrentUser,
    service: GitHubIntegrationDependency,
) -> GitHubIntegrationDetailResponse:
    _enforce_integration_rate_limit(request, user)
    return service.connect_with_pat(payload)


@integrations_router.get("/github/oauth/authorize", response_model=GitHubOAuthAuthorizeResponse)
def authorize_github_oauth(
    service: GitHubIntegrationDependency,
    return_to: str | None = Query(default=None, max_length=500),
) -> GitHubOAuthAuthorizeResponse:
    return service.start_oauth(return_to=return_to)


@integrations_router.get("/github/oauth/callback", response_model=GitHubIntegrationDetailResponse)
def callback_github_oauth(
    request: Request,
    user: CurrentUser,
    service: GitHubIntegrationDependency,
    code: str = Query(min_length=4, max_length=500),
    state: str = Query(min_length=16, max_length=4000),
    readonly_mode: bool = Query(default=True),
) -> GitHubIntegrationDetailResponse:
    _enforce_integration_rate_limit(request, user)
    detail, _return_to = service.complete_oauth(
        code=code,
        state=state,
        readonly_mode=readonly_mode,
    )
    return detail


@integrations_router.post("/github/verify", response_model=GitHubVerifyResponse)
def verify_github_integration(
    request: Request,
    user: CurrentUser,
    service: GitHubIntegrationDependency,
) -> GitHubVerifyResponse:
    _enforce_integration_rate_limit(request, user)
    return service.verify_and_discover(refresh_tools=False)


@integrations_router.post("/github/discover-tools", response_model=GitHubVerifyResponse)
def discover_github_tools(
    request: Request,
    user: CurrentUser,
    service: GitHubIntegrationDependency,
) -> GitHubVerifyResponse:
    _enforce_integration_rate_limit(request, user)
    return service.verify_and_discover(refresh_tools=True)


@integrations_router.get("/github/tools", response_model=list[GitHubToolResponse])
def list_github_tools(
    service: GitHubIntegrationDependency,
) -> list[GitHubToolResponse]:
    return service.list_tools()


@integrations_router.patch("/github/tools/{tool_id}", response_model=GitHubToolResponse)
def update_github_tool(
    tool_id: str,
    payload: GitHubToolUpdateRequest,
    service: GitHubIntegrationDependency,
) -> GitHubToolResponse:
    return service.update_tool(tool_id, payload)


@integrations_router.post("/github/tools/bulk", response_model=GitHubIntegrationDetailResponse)
def bulk_update_github_tools(
    payload: GitHubBulkToolsRequest,
    service: GitHubIntegrationDependency,
) -> GitHubIntegrationDetailResponse:
    return service.bulk_update_tools(payload)


@integrations_router.patch("/github/settings", response_model=GitHubIntegrationDetailResponse)
def update_github_settings(
    payload: GitHubSettingsUpdateRequest,
    service: GitHubIntegrationDependency,
) -> GitHubIntegrationDetailResponse:
    return service.update_settings(payload)


@integrations_router.post("/github/disconnect", response_model=GitHubIntegrationSummary)
@integrations_router.delete("/github", response_model=GitHubIntegrationSummary)
def disconnect_github_integration(
    service: GitHubIntegrationDependency,
) -> GitHubIntegrationSummary:
    return service.disconnect()
