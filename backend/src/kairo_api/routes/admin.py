"""Platform Administration API routes under /api/v1/admin."""

from __future__ import annotations

from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response, status
from sqlalchemy.orm import Session

from kairo_api.auth import require_any_permission, require_permission
from kairo_api.db import get_db
from kairo_api.models import PlatformRole, User
from kairo_api.schemas import (
    AdminAnalyticsResponse,
    AdminOverviewResponse,
    AdminPermissionResponse,
    AdminPlatformSettingResponse,
    AdminPlatformSettingUpdateRequest,
    AdminRevokeSessionsResponse,
    AdminRoleCreateRequest,
    AdminRolePermissionsRequest,
    AdminRoleResponse,
    AdminRoleUpdateRequest,
    AdminUserDetailResponse,
    AdminUserRoleAssignRequest,
    AdminUserRoleSummary,
    AdminUserStatusRequest,
    AdminUserUpdateRequest,
    Page,
)
from kairo_api.services.admin_service import AdminService
from kairo_api.services.rbac_service import resolve_effective_platform_permissions

admin_router = APIRouter(prefix="/api/v1/admin", tags=["admin"])
DbSession = Annotated[Session, Depends(get_db)]


def _client_meta(request: Request) -> tuple[str | None, str | None]:
    ip = request.client.host if request.client else None
    ua = request.headers.get("User-Agent")
    return ip, ua


@admin_router.get("/overview", response_model=AdminOverviewResponse)
def get_admin_overview(
    actor: Annotated[User, Depends(require_any_permission("analytics.read", "users.read"))],
    db: DbSession,
) -> AdminOverviewResponse:
    perms = resolve_effective_platform_permissions(db, actor)
    return AdminService(db).get_overview(include_audit_logs="audit.read" in perms)


@admin_router.get("/analytics", response_model=AdminAnalyticsResponse)
def get_admin_analytics(
    actor: Annotated[User, Depends(require_permission("analytics.read"))],
    db: DbSession,
) -> AdminAnalyticsResponse:
    return AdminService(db).get_analytics()


@admin_router.get("/users", response_model=Page)
def list_admin_users(
    actor: Annotated[User, Depends(require_permission("users.read"))],
    db: DbSession,
    offset: Annotated[int, Query(ge=0)] = 0,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    search: Annotated[str | None, Query(max_length=200)] = None,
    status_filter: Annotated[str | None, Query(alias="status")] = None,
    platform_role: Annotated[PlatformRole | None, Query()] = None,
    created_from: Annotated[datetime | None, Query()] = None,
    created_to: Annotated[datetime | None, Query()] = None,
    sort_by: Annotated[str, Query()] = "created_at",
    sort_dir: Annotated[str, Query()] = "desc",
) -> Page:
    items, total = AdminService(db).list_users(
        offset=offset,
        limit=limit,
        search=search,
        status=status_filter,
        platform_role=platform_role,
        created_from=created_from,
        created_to=created_to,
        sort_by=sort_by,
        sort_dir=sort_dir,
    )
    return Page(items=items, total=total)


@admin_router.get("/users/{user_id}", response_model=AdminUserDetailResponse)
def get_admin_user_detail(
    user_id: str,
    actor: Annotated[User, Depends(require_permission("users.read"))],
    db: DbSession,
) -> AdminUserDetailResponse:
    return AdminService(db).get_user_detail(user_id)


@admin_router.patch("/users/{user_id}", response_model=AdminUserDetailResponse)
def update_admin_user_metadata(
    user_id: str,
    payload: AdminUserUpdateRequest,
    request: Request,
    actor: Annotated[User, Depends(require_permission("users.update"))],
    db: DbSession,
) -> AdminUserDetailResponse:
    ip, ua = _client_meta(request)
    return AdminService(db).update_user_metadata(
        actor=actor,
        target_user_id=user_id,
        payload=payload,
        ip_address=ip,
        user_agent=ua,
    )


@admin_router.patch("/users/{user_id}/status", response_model=AdminUserDetailResponse)
def update_admin_user_status(
    user_id: str,
    payload: AdminUserStatusRequest,
    request: Request,
    actor: Annotated[User, Depends(require_permission("users.suspend"))],
    db: DbSession,
) -> AdminUserDetailResponse:
    ip, ua = _client_meta(request)
    return AdminService(db).update_user_status(
        actor=actor,
        target_user_id=user_id,
        payload=payload,
        ip_address=ip,
        user_agent=ua,
    )


@admin_router.get("/users/{user_id}/roles", response_model=list[AdminUserRoleSummary])
def get_admin_user_roles(
    user_id: str,
    actor: Annotated[User, Depends(require_any_permission("roles.read", "users.read"))],
    db: DbSession,
) -> list[AdminUserRoleSummary]:
    return AdminService(db).get_user_detail(user_id).role_assignments


@admin_router.put("/users/{user_id}/roles", response_model=AdminUserDetailResponse)
def put_admin_user_roles(
    user_id: str,
    payload: AdminUserRoleAssignRequest,
    request: Request,
    actor: Annotated[User, Depends(require_permission("roles.assign"))],
    db: DbSession,
) -> AdminUserDetailResponse:
    ip, ua = _client_meta(request)
    return AdminService(db).assign_user_roles(
        actor=actor,
        target_user_id=user_id,
        payload=payload,
        ip_address=ip,
        user_agent=ua,
    )


@admin_router.post("/users/{user_id}/roles", response_model=AdminUserDetailResponse)
def post_admin_user_roles(
    user_id: str,
    payload: AdminUserRoleAssignRequest,
    request: Request,
    actor: Annotated[User, Depends(require_permission("roles.assign"))],
    db: DbSession,
) -> AdminUserDetailResponse:
    ip, ua = _client_meta(request)
    return AdminService(db).assign_user_roles(
        actor=actor,
        target_user_id=user_id,
        payload=payload,
        ip_address=ip,
        user_agent=ua,
    )


@admin_router.post("/users/{user_id}/revoke-sessions", response_model=AdminRevokeSessionsResponse)
def revoke_admin_user_sessions(
    user_id: str,
    request: Request,
    actor: Annotated[User, Depends(require_permission("users.suspend"))],
    db: DbSession,
) -> AdminRevokeSessionsResponse:
    ip, ua = _client_meta(request)
    return AdminService(db).revoke_sessions(
        actor=actor,
        target_user_id=user_id,
        ip_address=ip,
        user_agent=ua,
    )


@admin_router.get("/roles", response_model=list[AdminRoleResponse])
def list_admin_roles(
    actor: Annotated[User, Depends(require_permission("roles.read"))],
    db: DbSession,
) -> list[AdminRoleResponse]:
    return AdminService(db).list_roles()


@admin_router.get("/roles/{role_id}", response_model=AdminRoleResponse)
def get_admin_role(
    role_id: str,
    actor: Annotated[User, Depends(require_permission("roles.read"))],
    db: DbSession,
) -> AdminRoleResponse:
    return AdminService(db).get_role(role_id)


@admin_router.post("/roles", response_model=AdminRoleResponse, status_code=status.HTTP_201_CREATED)
def create_admin_role(
    payload: AdminRoleCreateRequest,
    request: Request,
    actor: Annotated[User, Depends(require_permission("roles.create"))],
    db: DbSession,
) -> AdminRoleResponse:
    ip, ua = _client_meta(request)
    return AdminService(db).create_role(
        actor=actor,
        payload=payload,
        ip_address=ip,
        user_agent=ua,
    )


@admin_router.patch("/roles/{role_id}", response_model=AdminRoleResponse)
def update_admin_role(
    role_id: str,
    payload: AdminRoleUpdateRequest,
    request: Request,
    actor: Annotated[User, Depends(require_permission("roles.update"))],
    db: DbSession,
) -> AdminRoleResponse:
    ip, ua = _client_meta(request)
    return AdminService(db).update_role(
        actor=actor,
        role_id=role_id,
        payload=payload,
        ip_address=ip,
        user_agent=ua,
    )


@admin_router.delete("/roles/{role_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_admin_role(
    role_id: str,
    request: Request,
    actor: Annotated[User, Depends(require_permission("roles.delete"))],
    db: DbSession,
) -> Response:
    ip, ua = _client_meta(request)
    AdminService(db).delete_role(
        actor=actor,
        role_id=role_id,
        ip_address=ip,
        user_agent=ua,
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@admin_router.get("/permissions", response_model=list[AdminPermissionResponse])
def list_admin_permissions(
    actor: Annotated[User, Depends(require_any_permission("permissions.read", "roles.read"))],
    db: DbSession,
) -> list[AdminPermissionResponse]:
    return AdminService(db).list_permissions()


@admin_router.put("/roles/{role_id}/permissions", response_model=AdminRoleResponse)
def update_admin_role_permissions(
    role_id: str,
    payload: AdminRolePermissionsRequest,
    request: Request,
    actor: Annotated[User, Depends(require_permission("permissions.manage"))],
    db: DbSession,
) -> AdminRoleResponse:
    ip, ua = _client_meta(request)
    return AdminService(db).update_role_permissions(
        actor=actor,
        role_id=role_id,
        permission_slugs=payload.permission_slugs,
        ip_address=ip,
        user_agent=ua,
    )


@admin_router.get("/audit-logs", response_model=Page)
def list_admin_audit_logs(
    actor: Annotated[User, Depends(require_permission("audit.read"))],
    db: DbSession,
    offset: Annotated[int, Query(ge=0)] = 0,
    limit: Annotated[int, Query(ge=1, le=100)] = 30,
    actor_user_id: Annotated[str | None, Query()] = None,
    target_user_id: Annotated[str | None, Query()] = None,
    action: Annotated[str | None, Query()] = None,
    resource_type: Annotated[str | None, Query()] = None,
    date_from: Annotated[datetime | None, Query()] = None,
    date_to: Annotated[datetime | None, Query()] = None,
    search: Annotated[str | None, Query(max_length=200)] = None,
) -> Page:
    items, total = AdminService(db).list_audit_logs(
        offset=offset,
        limit=limit,
        actor_user_id=actor_user_id,
        target_user_id=target_user_id,
        action=action,
        resource_type=resource_type,
        date_from=date_from,
        date_to=date_to,
        search=search,
    )
    return Page(items=items, total=total)


@admin_router.get("/settings", response_model=AdminPlatformSettingResponse)
def get_admin_platform_settings(
    actor: Annotated[User, Depends(require_permission("platform.settings.manage"))],
    db: DbSession,
) -> AdminPlatformSettingResponse:
    return AdminService(db).get_platform_settings()


@admin_router.put("/settings", response_model=AdminPlatformSettingResponse)
def update_admin_platform_settings(
    payload: AdminPlatformSettingUpdateRequest,
    request: Request,
    actor: Annotated[User, Depends(require_permission("platform.settings.manage"))],
    db: DbSession,
) -> AdminPlatformSettingResponse:
    ip, ua = _client_meta(request)
    return AdminService(db).update_platform_settings(
        actor=actor,
        payload=payload,
        ip_address=ip,
        user_agent=ua,
    )
