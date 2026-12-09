"""Platform administration service implementing metadata-only user management, RBAC CRUD, and audit views."""

from __future__ import annotations

from collections import Counter
from datetime import UTC, datetime, timedelta

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from kairo_api.db import check_db_ready
from kairo_api.errors import AppError
from kairo_api.models import (
    AuditLog,
    Conversation,
    Document,
    Memory,
    Permission,
    PermissionScope,
    PlatformRole,
    PlatformSetting,
    Role,
    RolePermission,
    Task,
    User,
    UserRole,
    Workspace,
)
from kairo_api.schemas import (
    AdminAnalyticsResponse,
    AdminAuditLogResponse,
    AdminOverviewRegistrationBucket,
    AdminOverviewResponse,
    AdminOverviewRoleBucket,
    AdminPermissionResponse,
    AdminPlatformSettingResponse,
    AdminPlatformSettingUpdateRequest,
    AdminRevokeSessionsResponse,
    AdminRoleCreateRequest,
    AdminRoleResponse,
    AdminRoleUpdateRequest,
    AdminUserDetailResponse,
    AdminUserRoleAssignRequest,
    AdminUserRoleSummary,
    AdminUserStatusRequest,
    AdminUserSummaryResponse,
    AdminUserUpdateRequest,
)
from kairo_api.services.rbac_service import (
    assign_user_role_record,
    count_other_active_platform_owners,
    ensure_rbac_seeded_if_needed,
    get_active_user_role_rows,
    record_audit_log,
    resolve_effective_platform_permissions,
    resolve_user_rbac_summary,
    revoke_user_sessions,
    slugify_role_name,
)


class AdminService:
    """Server-authoritative platform administration operations with metadata-only user views."""

    def __init__(self, db: Session):
        self.db = db
        ensure_rbac_seeded_if_needed(self.db)

    def _serialize_user_summary(self, user: User) -> AdminUserSummaryResponse:
        summary = resolve_user_rbac_summary(self.db, user)
        return AdminUserSummaryResponse(
            id=user.id,
            email=user.email,
            name=user.name,
            platform_role=summary.platform_role,
            platform_roles=summary.platform_role_slugs,
            workspace_id=user.workspace_id,
            workspace_name=user.workspace_name,
            workspace_slug=user.workspace_slug,
            workspace_role=summary.workspace_role,
            is_active=user.is_active,
            is_verified=user.is_verified,
            suspended_at=user.suspended_at,
            suspended_reason=user.suspended_reason,
            created_at=user.created_at,
            last_login_at=user.last_login_at,
        )

    def _serialize_role(self, role: Role) -> AdminRoleResponse:
        perm_slugs = sorted(
            self.db.scalars(
                select(Permission.slug)
                .join(RolePermission, RolePermission.permission_id == Permission.id)
                .where(RolePermission.role_id == role.id)
            ).all()
        )
        assignment_count = (
            self.db.scalar(
                select(func.count(func.distinct(UserRole.user_id))).where(
                    UserRole.role_id == role.id
                )
            )
            or 0
        )
        return AdminRoleResponse(
            id=role.id,
            name=role.name,
            slug=role.slug,
            description=role.description,
            scope=role.scope.value,  # type: ignore[arg-type]
            workspace_id=role.workspace_id,
            is_system=role.is_system,
            is_active=role.is_active,
            created_by=role.created_by,
            version=role.version,
            permissions=perm_slugs,
            assignment_count=int(assignment_count),
            created_at=role.created_at,
            updated_at=role.updated_at,
        )

    def _serialize_audit_log(
        self,
        log: AuditLog,
        email_map: dict[str, str],
    ) -> AdminAuditLogResponse:
        return AdminAuditLogResponse(
            id=log.id,
            actor_user_id=log.actor_user_id,
            actor_email=email_map.get(log.actor_user_id) if log.actor_user_id else None,
            target_user_id=log.target_user_id,
            target_email=email_map.get(log.target_user_id) if log.target_user_id else None,
            action=log.action,
            resource_type=log.resource_type,
            resource_id=log.resource_id,
            old_values=log.old_values,
            new_values=log.new_values,
            scope=log.scope,
            scope_id=log.scope_id,
            request_id=log.request_id,
            ip_address=log.ip_address,
            created_at=log.created_at,
        )

    def _build_email_map(self, logs: list[AuditLog]) -> dict[str, str]:
        ids = {
            uid
            for log in logs
            for uid in (log.actor_user_id, log.target_user_id)
            if uid
        }
        if not ids:
            return {}
        rows = self.db.execute(
            select(User.id, User.email).where(User.id.in_(ids))
        ).all()
        return {str(uid): str(email) for uid, email in rows}

    def get_overview(self, *, include_audit_logs: bool) -> AdminOverviewResponse:
        now = datetime.now(UTC)
        total_users = int(self.db.scalar(select(func.count()).select_from(User)) or 0)
        active_users = int(
            self.db.scalar(
                select(func.count())
                .select_from(User)
                .where(User.is_active.is_(True), User.suspended_at.is_(None))
            )
            or 0
        )
        suspended_users = max(0, total_users - active_users)
        total_workspaces = int(
            self.db.scalar(select(func.count()).select_from(Workspace)) or 0
        )
        total_roles = int(self.db.scalar(select(func.count()).select_from(Role)) or 0)
        custom_roles = int(
            self.db.scalar(
                select(func.count()).select_from(Role).where(Role.is_system.is_(False))
            )
            or 0
        )
        since_24h = now - timedelta(hours=24)
        audit_events_24h = int(
            self.db.scalar(
                select(func.count())
                .select_from(AuditLog)
                .where(AuditLog.created_at >= since_24h)
            )
            or 0
        )

        # Aggregate feature counts only — never expose individual user content.
        agg_convs = int(self.db.scalar(select(func.count()).select_from(Conversation)) or 0)
        agg_tasks = int(self.db.scalar(select(func.count()).select_from(Task)) or 0)
        agg_memories = int(self.db.scalar(select(func.count()).select_from(Memory)) or 0)
        agg_docs = int(self.db.scalar(select(func.count()).select_from(Document)) or 0)

        # 14-day registration series
        start_day = (now - timedelta(days=13)).date()
        reg_counts: Counter[str] = Counter()
        for created_at in self.db.scalars(select(User.created_at)).all():
            if created_at is not None:
                d = created_at.date()
                if d >= start_day:
                    reg_counts[d.isoformat()] += 1
        registrations_by_day = [
            AdminOverviewRegistrationBucket(
                date=(start_day + timedelta(days=i)).isoformat(),
                count=reg_counts[(start_day + timedelta(days=i)).isoformat()],
            )
            for i in range(14)
        ]

        role_dist_rows = self.db.execute(
            select(User.platform_role, func.count()).group_by(User.platform_role)
        ).all()
        platform_role_distribution = [
            AdminOverviewRoleBucket(
                role=role.value if hasattr(role, "value") else str(role),
                count=int(cnt),
            )
            for role, cnt in role_dist_rows
        ]

        custom_rows = self.db.execute(
            select(Role.name, func.count(func.distinct(UserRole.user_id)))
            .outerjoin(UserRole, UserRole.role_id == Role.id)
            .where(Role.is_system.is_(False))
            .group_by(Role.id, Role.name)
        ).all()
        custom_role_distribution = [
            AdminOverviewRoleBucket(role=str(name), count=int(cnt))
            for name, cnt in custom_rows
        ]

        recent_logs: list[AdminAuditLogResponse] = []
        if include_audit_logs:
            logs = list(
                self.db.scalars(
                    select(AuditLog).order_by(AuditLog.created_at.desc()).limit(8)
                ).all()
            )
            email_map = self._build_email_map(logs)
            recent_logs = [self._serialize_audit_log(log, email_map) for log in logs]

        return AdminOverviewResponse(
            total_users=total_users,
            active_users=active_users,
            suspended_users=suspended_users,
            total_workspaces=total_workspaces,
            total_roles=total_roles,
            custom_roles=custom_roles,
            audit_events_24h=audit_events_24h,
            aggregate_conversations=agg_convs,
            aggregate_tasks=agg_tasks,
            aggregate_memories=agg_memories,
            aggregate_documents=agg_docs,
            registrations_by_day=registrations_by_day,
            platform_role_distribution=platform_role_distribution,
            custom_role_distribution=custom_role_distribution,
            recent_audit_logs=recent_logs,
            database_ready=check_db_ready(),
        )

    def get_analytics(self) -> AdminAnalyticsResponse:
        overview = self.get_overview(include_audit_logs=False)
        verified_users = int(
            self.db.scalar(
                select(func.count()).select_from(User).where(User.is_verified.is_(True))
            )
            or 0
        )
        action_rows = self.db.execute(
            select(AuditLog.action, func.count())
            .group_by(AuditLog.action)
            .order_by(func.count().desc())
            .limit(10)
        ).all()
        audit_actions_distribution = [
            AdminOverviewRoleBucket(role=str(action), count=int(cnt))
            for action, cnt in action_rows
        ]
        return AdminAnalyticsResponse(
            total_users=overview.total_users,
            active_users=overview.active_users,
            suspended_users=overview.suspended_users,
            verified_users=verified_users,
            total_workspaces=overview.total_workspaces,
            registrations_by_day=overview.registrations_by_day,
            platform_role_distribution=overview.platform_role_distribution,
            audit_actions_distribution=audit_actions_distribution,
            workspace_resource_totals={
                "conversations": overview.aggregate_conversations,
                "tasks": overview.aggregate_tasks,
                "memories": overview.aggregate_memories,
                "documents": overview.aggregate_documents,
            },
        )

    def list_users(
        self,
        *,
        offset: int = 0,
        limit: int = 20,
        search: str | None = None,
        status: str | None = None,
        platform_role: PlatformRole | None = None,
        created_from: datetime | None = None,
        created_to: datetime | None = None,
        sort_by: str = "created_at",
        sort_dir: str = "desc",
    ) -> tuple[list[AdminUserSummaryResponse], int]:
        stmt = select(User)
        count_stmt = select(func.count()).select_from(User)

        filters = []
        if search and search.strip():
            term = f"%{search.strip().lower()}%"
            filters.append(
                or_(
                    func.lower(User.email).like(term),
                    func.lower(User.name).like(term),
                    func.lower(User.workspace_name).like(term),
                )
            )
        if status == "active":
            filters.append(User.is_active.is_(True))
            filters.append(User.suspended_at.is_(None))
        elif status == "suspended":
            filters.append(or_(User.is_active.is_(False), User.suspended_at.is_not(None)))
        if platform_role is not None:
            filters.append(User.platform_role == platform_role)
        if created_from is not None:
            filters.append(User.created_at >= created_from)
        if created_to is not None:
            filters.append(User.created_at <= created_to)

        for cond in filters:
            stmt = stmt.where(cond)
            count_stmt = count_stmt.where(cond)

        sort_map = {
            "created_at": User.created_at,
            "name": User.name,
            "email": User.email,
            "last_login_at": User.last_login_at,
        }
        sort_col = sort_map.get(sort_by, User.created_at)
        stmt = stmt.order_by(sort_col.asc() if sort_dir == "asc" else sort_col.desc())
        stmt = stmt.offset(offset).limit(limit)

        users = list(self.db.scalars(stmt).all())
        total = int(self.db.scalar(count_stmt) or 0)
        return [self._serialize_user_summary(u) for u in users], total

    def get_user_detail(self, user_id: str) -> AdminUserDetailResponse:
        user = self.db.get(User, user_id)
        if user is None:
            raise AppError(code="USER_NOT_FOUND", message="User not found", status_code=404)

        summary = self._serialize_user_summary(user)
        rbac = resolve_user_rbac_summary(self.db, user)
        active_rows = get_active_user_role_rows(self.db, user.id)
        assignments = [
            AdminUserRoleSummary(
                assignment_id=ur.id,
                role_id=role.id,
                role_slug=role.slug,
                role_name=role.name,
                scope=ur.scope.value,  # type: ignore[arg-type]
                scope_id=ur.scope_id,
                is_system=role.is_system,
                assigned_by=ur.assigned_by,
                assigned_at=ur.assigned_at,
                expires_at=ur.expires_at,
            )
            for ur, role in active_rows
        ]
        return AdminUserDetailResponse(
            **summary.model_dump(),
            permissions=rbac.permissions,
            role_assignments=assignments,
        )

    def _require_target_user(self, user_id: str) -> User:
        user = self.db.get(User, user_id)
        if user is None:
            raise AppError(code="USER_NOT_FOUND", message="User not found", status_code=404)
        return user

    def _ensure_actor_can_manage_target(self, actor: User, target: User) -> None:
        if target.platform_role == PlatformRole.OWNER and actor.platform_role != PlatformRole.OWNER:
            raise AppError(
                code="OWNER_PROTECTED",
                message="Only a Platform Owner can modify or suspend an Owner account",
                status_code=403,
            )
        if (
            target.platform_role == PlatformRole.ADMIN
            and target.id != actor.id
            and actor.platform_role != PlatformRole.OWNER
        ):
            actor_perms = resolve_effective_platform_permissions(self.db, actor)
            if "admins.manage" not in actor_perms:
                raise AppError(
                    code="ADMIN_PROTECTED",
                    message="Managing another Admin requires admins.manage authority",
                    status_code=403,
                )

    def update_user_metadata(
        self,
        *,
        actor: User,
        target_user_id: str,
        payload: AdminUserUpdateRequest,
        ip_address: str | None = None,
        user_agent: str | None = None,
    ) -> AdminUserDetailResponse:
        target = self._require_target_user(target_user_id)
        self._ensure_actor_can_manage_target(actor, target)

        changes = payload.model_dump(exclude_unset=True)
        old_values: dict[str, object] = {}
        new_values: dict[str, object] = {}

        if "name" in changes and changes["name"] is not None:
            old_values["name"] = target.name
            target.name = changes["name"].strip()
            new_values["name"] = target.name
        if "is_verified" in changes and changes["is_verified"] is not None:
            old_values["is_verified"] = target.is_verified
            target.is_verified = bool(changes["is_verified"])
            new_values["is_verified"] = target.is_verified
        if "workspace_name" in changes and changes["workspace_name"] is not None:
            old_values["workspace_name"] = target.workspace_name
            target.workspace_name = changes["workspace_name"].strip()
            new_values["workspace_name"] = target.workspace_name
            ws = self.db.get(Workspace, target.workspace_id)
            if ws is not None:
                ws.name = target.workspace_name

        if new_values:
            record_audit_log(
                self.db,
                actor_user_id=actor.id,
                target_user_id=target.id,
                action="USER_METADATA_UPDATED",
                resource_type="user",
                resource_id=target.id,
                old_values=old_values,
                new_values=new_values,
                ip_address=ip_address,
                user_agent=user_agent,
            )
            self.db.commit()
            self.db.refresh(target)

        return self.get_user_detail(target.id)

    def update_user_status(
        self,
        *,
        actor: User,
        target_user_id: str,
        payload: AdminUserStatusRequest,
        ip_address: str | None = None,
        user_agent: str | None = None,
    ) -> AdminUserDetailResponse:
        if actor.id == target_user_id:
            raise AppError(
                code="SELF_ACTION_FORBIDDEN",
                message="You cannot suspend or alter your own account active status",
                status_code=403,
            )

        target = self._require_target_user(target_user_id)
        self._ensure_actor_can_manage_target(actor, target)

        if not payload.is_active and target.platform_role == PlatformRole.OWNER:
            remaining = count_other_active_platform_owners(self.db, exclude_user_id=target.id)
            if remaining < 1:
                raise AppError(
                    code="LAST_OWNER_PROTECTED",
                    message="Cannot suspend the last active Platform Owner",
                    status_code=409,
                )

        old_values = {
            "is_active": target.is_active,
            "suspended_at": target.suspended_at.isoformat() if target.suspended_at else None,
        }
        if payload.is_active:
            target.is_active = True
            target.suspended_at = None
            target.suspended_reason = None
            target.suspended_by = None
            action = "USER_REACTIVATED"
        else:
            target.is_active = False
            target.suspended_at = datetime.now(UTC)
            target.suspended_reason = payload.reason.strip()
            target.suspended_by = actor.id
            revoke_user_sessions(self.db, target)
            action = "USER_SUSPENDED"

        record_audit_log(
            self.db,
            actor_user_id=actor.id,
            target_user_id=target.id,
            action=action,
            resource_type="user",
            resource_id=target.id,
            old_values=old_values,
            new_values={
                "is_active": target.is_active,
                "reason": payload.reason.strip(),
            },
            ip_address=ip_address,
            user_agent=user_agent,
        )
        self.db.commit()
        self.db.refresh(target)
        return self.get_user_detail(target.id)

    def revoke_sessions(
        self,
        *,
        actor: User,
        target_user_id: str,
        ip_address: str | None = None,
        user_agent: str | None = None,
    ) -> AdminRevokeSessionsResponse:
        target = self._require_target_user(target_user_id)
        if target.id != actor.id:
            self._ensure_actor_can_manage_target(actor, target)

        revoked_count = revoke_user_sessions(self.db, target)
        record_audit_log(
            self.db,
            actor_user_id=actor.id,
            target_user_id=target.id,
            action="USER_SESSIONS_REVOKED",
            resource_type="user_session",
            resource_id=target.id,
            new_values={
                "revoked_refresh_tokens": revoked_count,
                "auth_version": target.auth_version,
            },
            ip_address=ip_address,
            user_agent=user_agent,
        )
        self.db.commit()
        return AdminRevokeSessionsResponse(
            user_id=target.id,
            revoked_refresh_tokens=revoked_count,
            auth_version=target.auth_version,
        )

    def assign_user_roles(
        self,
        *,
        actor: User,
        target_user_id: str,
        payload: AdminUserRoleAssignRequest,
        ip_address: str | None = None,
        user_agent: str | None = None,
    ) -> AdminUserDetailResponse:
        target = self._require_target_user(target_user_id)
        actor_perms = resolve_effective_platform_permissions(self.db, actor)

        if target.id == actor.id and payload.platform_role_slugs is not None:
            raise AppError(
                code="SELF_ESCALATION_FORBIDDEN",
                message="You cannot modify your own platform role assignments",
                status_code=403,
            )

        self._ensure_actor_can_manage_target(actor, target)

        old_summary = resolve_user_rbac_summary(self.db, target)
        old_snapshot = {
            "platform_role": old_summary.platform_role.value,
            "platform_roles": old_summary.platform_role_slugs,
            "workspace_role": old_summary.workspace_role.value,
        }

        if payload.platform_role_slugs is not None:
            requested_slugs = list(dict.fromkeys(payload.platform_role_slugs or ["platform_user"]))
            roles = list(
                self.db.scalars(
                    select(Role).where(Role.slug.in_(requested_slugs))
                ).all()
            )
            found_map = {r.slug: r for r in roles}
            missing = [s for s in requested_slugs if s not in found_map]
            if missing:
                raise AppError(
                    code="ROLE_NOT_FOUND",
                    message=f"Unknown role(s): {', '.join(missing)}",
                    status_code=404,
                )

            for r in roles:
                if r.scope != PermissionScope.PLATFORM:
                    raise AppError(
                        code="SCOPE_MISMATCH",
                        message=f"Role '{r.slug}' is not a PLATFORM role",
                        status_code=422,
                    )
                if not r.is_active:
                    raise AppError(
                        code="ROLE_INACTIVE",
                        message=f"Role '{r.slug}' is inactive and cannot be assigned",
                        status_code=422,
                    )

            # Privilege checks on requested roles
            has_admins_manage = (
                actor.platform_role == PlatformRole.OWNER and "admins.manage" in actor_perms
            )
            for r in roles:
                if r.slug in ("platform_owner", "platform_admin") and not has_admins_manage:
                    raise AppError(
                        code="PRIVILEGE_ESCALATION_FORBIDDEN",
                        message=f"Only a Platform Owner with admins.manage can assign '{r.slug}'",
                        status_code=403,
                    )
                role_perms = set(
                    self.db.scalars(
                        select(Permission.slug)
                        .join(RolePermission, RolePermission.permission_id == Permission.id)
                        .where(RolePermission.role_id == r.id)
                    ).all()
                )
                if not has_admins_manage and not role_perms.issubset(actor_perms):
                    raise AppError(
                        code="PRIVILEGE_ESCALATION_FORBIDDEN",
                        message=f"Cannot assign role '{r.slug}' granting permissions beyond your authority",
                        status_code=403,
                    )

            if "platform_owner" in found_map:
                next_primary = PlatformRole.OWNER
            elif "platform_admin" in found_map:
                next_primary = PlatformRole.ADMIN
            else:
                next_primary = PlatformRole.USER

            # Last Owner protection when demoting from OWNER
            if (
                target.platform_role == PlatformRole.OWNER
                and next_primary != PlatformRole.OWNER
            ):
                remaining = count_other_active_platform_owners(
                    self.db, exclude_user_id=target.id
                )
                if remaining < 1:
                    raise AppError(
                        code="LAST_OWNER_PROTECTED",
                        message="Cannot demote the last active Platform Owner",
                        status_code=409,
                    )

            # Replace PLATFORM user_role links transactionally
            existing_platform_links = self.db.scalars(
                select(UserRole).where(
                    UserRole.user_id == target.id,
                    UserRole.scope == PermissionScope.PLATFORM,
                )
            ).all()
            for link in existing_platform_links:
                self.db.delete(link)
            self.db.flush()

            for slug in requested_slugs:
                assign_user_role_record(
                    self.db,
                    user_id=target.id,
                    role=found_map[slug],
                    scope=PermissionScope.PLATFORM,
                    scope_id=None,
                    assigned_by=actor.id,
                    expires_at=payload.expires_at,
                )

            target.platform_role = next_primary

        if payload.workspace_role_slug is not None:
            ws_id = payload.workspace_id or target.workspace_id
            ws_role_obj = self.db.scalar(
                select(Role).where(Role.slug == payload.workspace_role_slug)
            )
            if ws_role_obj is None:
                raise AppError(
                    code="ROLE_NOT_FOUND",
                    message=f"Workspace role '{payload.workspace_role_slug}' not found",
                    status_code=404,
                )
            if ws_role_obj.scope != PermissionScope.WORKSPACE:
                raise AppError(
                    code="SCOPE_MISMATCH",
                    message=f"Role '{ws_role_obj.slug}' is not a WORKSPACE role",
                    status_code=422,
                )
            if not ws_role_obj.is_active:
                raise AppError(
                    code="ROLE_INACTIVE",
                    message=f"Role '{ws_role_obj.slug}' is inactive",
                    status_code=422,
                )
            ws = self.db.get(Workspace, ws_id)
            if ws is None:
                raise AppError(code="WORKSPACE_NOT_FOUND", message="Workspace not found", status_code=404)

            existing_ws_links = self.db.scalars(
                select(UserRole).where(
                    UserRole.user_id == target.id,
                    UserRole.scope == PermissionScope.WORKSPACE,
                    UserRole.scope_id == ws_id,
                )
            ).all()
            for link in existing_ws_links:
                self.db.delete(link)
            self.db.flush()

            assign_user_role_record(
                self.db,
                user_id=target.id,
                role=ws_role_obj,
                scope=PermissionScope.WORKSPACE,
                scope_id=ws_id,
                assigned_by=actor.id,
                expires_at=payload.expires_at,
            )
            ws_enum_map = {
                "workspace_owner": "Owner",
                "workspace_admin": "Admin",
                "workspace_member": "Member",
                "workspace_viewer": "Viewer",
            }
            if ws_id == target.workspace_id and ws_role_obj.slug in ws_enum_map:
                from kairo_api.models import WorkspaceRole

                target.role = WorkspaceRole(ws_enum_map[ws_role_obj.slug])

        # Invalidate active JWTs immediately so role changes take effect without stale privileges
        revoke_user_sessions(self.db, target)
        self.db.flush()
        new_summary = resolve_user_rbac_summary(self.db, target)
        record_audit_log(
            self.db,
            actor_user_id=actor.id,
            target_user_id=target.id,
            action="USER_ROLES_UPDATED",
            resource_type="user_roles",
            resource_id=target.id,
            old_values=old_snapshot,
            new_values={
                "platform_role": new_summary.platform_role.value,
                "platform_roles": new_summary.platform_role_slugs,
                "workspace_role": new_summary.workspace_role.value,
            },
            ip_address=ip_address,
            user_agent=user_agent,
        )
        self.db.commit()
        self.db.refresh(target)
        return self.get_user_detail(target.id)

    def list_roles(self) -> list[AdminRoleResponse]:
        roles = list(
            self.db.scalars(
                select(Role).order_by(Role.scope.asc(), Role.is_system.desc(), Role.name.asc())
            ).all()
        )
        return [self._serialize_role(r) for r in roles]

    def get_role(self, role_id: str) -> AdminRoleResponse:
        role = self.db.get(Role, role_id)
        if role is None:
            raise AppError(code="ROLE_NOT_FOUND", message="Role not found", status_code=404)
        return self._serialize_role(role)

    def _validate_permissions_for_role(
        self,
        *,
        actor: User,
        target_scope: PermissionScope,
        permission_slugs: list[str],
    ) -> list[Permission]:
        clean_slugs = list(dict.fromkeys(permission_slugs))
        if not clean_slugs:
            return []
        perms = list(
            self.db.scalars(
                select(Permission).where(Permission.slug.in_(clean_slugs))
            ).all()
        )
        perm_map = {p.slug: p for p in perms}
        missing = [s for s in clean_slugs if s not in perm_map]
        if missing:
            raise AppError(
                code="PERMISSION_NOT_FOUND",
                message=f"Unknown permission(s): {', '.join(missing)}",
                status_code=404,
            )

        for perm in perms:
            if perm.scope != target_scope:
                raise AppError(
                    code="SCOPE_MISMATCH",
                    message=f"Permission '{perm.slug}' belongs to {perm.scope.value}, not {target_scope.value}",
                    status_code=422,
                )

        if target_scope == PermissionScope.PLATFORM:
            actor_perms = resolve_effective_platform_permissions(self.db, actor)
            is_owner = actor.platform_role == PlatformRole.OWNER and "admins.manage" in actor_perms
            for perm in perms:
                if perm.is_protected and not is_owner:
                    raise AppError(
                        code="PROTECTED_PERMISSION_FORBIDDEN",
                        message=f"Permission '{perm.slug}' is protected and can only be delegated by a Platform Owner",
                        status_code=403,
                    )
                if not is_owner and perm.slug not in actor_perms:
                    raise AppError(
                        code="PRIVILEGE_ESCALATION_FORBIDDEN",
                        message=f"You cannot grant permission '{perm.slug}' because you do not hold it",
                        status_code=403,
                    )
        return perms

    def create_role(
        self,
        *,
        actor: User,
        payload: AdminRoleCreateRequest,
        ip_address: str | None = None,
        user_agent: str | None = None,
    ) -> AdminRoleResponse:
        target_scope = PermissionScope(payload.scope)
        if (
            target_scope == PermissionScope.WORKSPACE
            and payload.workspace_id
            and self.db.get(Workspace, payload.workspace_id) is None
        ):
            raise AppError(code="WORKSPACE_NOT_FOUND", message="Workspace not found", status_code=404)

        slug = payload.slug or slugify_role_name(payload.name)
        existing = self.db.scalar(select(Role).where(Role.slug == slug))
        if existing is not None:
            raise AppError(
                code="ROLE_ALREADY_EXISTS",
                message=f"A role with slug '{slug}' already exists",
                status_code=409,
            )

        perms = self._validate_permissions_for_role(
            actor=actor,
            target_scope=target_scope,
            permission_slugs=payload.permission_slugs,
        )

        role = Role(
            name=payload.name.strip(),
            slug=slug,
            description=payload.description.strip(),
            scope=target_scope,
            workspace_id=payload.workspace_id if target_scope == PermissionScope.WORKSPACE else None,
            is_system=False,
            is_active=True,
            created_by=actor.id,
            version=1,
        )
        self.db.add(role)
        self.db.flush()

        for perm in perms:
            self.db.add(RolePermission(role_id=role.id, permission_id=perm.id))

        record_audit_log(
            self.db,
            actor_user_id=actor.id,
            action="ROLE_CREATED",
            resource_type="role",
            resource_id=role.id,
            new_values={
                "slug": role.slug,
                "scope": role.scope.value,
                "permissions": [p.slug for p in perms],
            },
            ip_address=ip_address,
            user_agent=user_agent,
        )
        self.db.commit()
        self.db.refresh(role)
        return self._serialize_role(role)

    def _bump_assigned_users_auth_version(self, role_id: str) -> None:
        assigned_user_ids = list(
            self.db.scalars(
                select(func.distinct(UserRole.user_id)).where(UserRole.role_id == role_id)
            ).all()
        )
        if not assigned_user_ids:
            return
        users = self.db.scalars(select(User).where(User.id.in_(assigned_user_ids))).all()
        for u in users:
            u.auth_version = int(getattr(u, "auth_version", 1) or 1) + 1

    def update_role(
        self,
        *,
        actor: User,
        role_id: str,
        payload: AdminRoleUpdateRequest,
        ip_address: str | None = None,
        user_agent: str | None = None,
    ) -> AdminRoleResponse:
        role = self.db.get(Role, role_id)
        if role is None:
            raise AppError(code="ROLE_NOT_FOUND", message="Role not found", status_code=404)
        if role.is_system:
            raise AppError(
                code="SYSTEM_ROLE_PROTECTED",
                message="Protected system roles cannot be modified",
                status_code=403,
            )
        if payload.expected_version is not None and role.version != payload.expected_version:
            raise AppError(
                code="VERSION_CONFLICT",
                message="Role was modified concurrently; refresh and try again",
                status_code=409,
            )

        changes = payload.model_dump(exclude_unset=True, exclude={"expected_version"})
        old_values = {"name": role.name, "description": role.description, "is_active": role.is_active}
        if "name" in changes and changes["name"] is not None:
            role.name = changes["name"].strip()
        if "description" in changes and changes["description"] is not None:
            role.description = changes["description"].strip()
        if "is_active" in changes and changes["is_active"] is not None:
            role.is_active = bool(changes["is_active"])
            self._bump_assigned_users_auth_version(role.id)

        role.version += 1
        record_audit_log(
            self.db,
            actor_user_id=actor.id,
            action="ROLE_UPDATED",
            resource_type="role",
            resource_id=role.id,
            old_values=old_values,
            new_values={"name": role.name, "description": role.description, "is_active": role.is_active},
            ip_address=ip_address,
            user_agent=user_agent,
        )
        self.db.commit()
        self.db.refresh(role)
        return self._serialize_role(role)

    def update_role_permissions(
        self,
        *,
        actor: User,
        role_id: str,
        permission_slugs: list[str],
        ip_address: str | None = None,
        user_agent: str | None = None,
    ) -> AdminRoleResponse:
        role = self.db.get(Role, role_id)
        if role is None:
            raise AppError(code="ROLE_NOT_FOUND", message="Role not found", status_code=404)
        if role.is_system:
            raise AppError(
                code="SYSTEM_ROLE_PROTECTED",
                message="Permissions of protected system roles cannot be modified",
                status_code=403,
            )

        perms = self._validate_permissions_for_role(
            actor=actor,
            target_scope=role.scope,
            permission_slugs=permission_slugs,
        )

        old_slugs = sorted(
            self.db.scalars(
                select(Permission.slug)
                .join(RolePermission, RolePermission.permission_id == Permission.id)
                .where(RolePermission.role_id == role.id)
            ).all()
        )
        existing_links = self.db.scalars(
            select(RolePermission).where(RolePermission.role_id == role.id)
        ).all()
        for link in existing_links:
            self.db.delete(link)
        self.db.flush()

        for perm in perms:
            self.db.add(RolePermission(role_id=role.id, permission_id=perm.id))

        role.version += 1
        self._bump_assigned_users_auth_version(role.id)
        record_audit_log(
            self.db,
            actor_user_id=actor.id,
            action="ROLE_PERMISSIONS_UPDATED",
            resource_type="role",
            resource_id=role.id,
            old_values={"permissions": old_slugs},
            new_values={"permissions": sorted(p.slug for p in perms)},
            ip_address=ip_address,
            user_agent=user_agent,
        )
        self.db.commit()
        self.db.refresh(role)
        return self._serialize_role(role)

    def delete_role(
        self,
        *,
        actor: User,
        role_id: str,
        ip_address: str | None = None,
        user_agent: str | None = None,
    ) -> None:
        role = self.db.get(Role, role_id)
        if role is None:
            raise AppError(code="ROLE_NOT_FOUND", message="Role not found", status_code=404)
        if role.is_system:
            raise AppError(
                code="SYSTEM_ROLE_PROTECTED",
                message="Protected system roles cannot be deleted",
                status_code=403,
            )

        assigned_count = int(
            self.db.scalar(
                select(func.count()).select_from(UserRole).where(UserRole.role_id == role.id)
            )
            or 0
        )
        if assigned_count > 0:
            raise AppError(
                code="ROLE_IN_USE",
                message="Cannot delete a role currently assigned to users; unassign or deactivate it first",
                status_code=409,
            )

        snapshot = {"slug": role.slug, "name": role.name, "scope": role.scope.value}
        self.db.delete(role)
        record_audit_log(
            self.db,
            actor_user_id=actor.id,
            action="ROLE_DELETED",
            resource_type="role",
            resource_id=role_id,
            old_values=snapshot,
            ip_address=ip_address,
            user_agent=user_agent,
        )
        self.db.commit()

    def list_permissions(self) -> list[AdminPermissionResponse]:
        perms = list(
            self.db.scalars(
                select(Permission).order_by(Permission.scope.asc(), Permission.slug.asc())
            ).all()
        )
        return [
            AdminPermissionResponse(
                id=p.id,
                name=p.name,
                slug=p.slug,
                description=p.description,
                scope=p.scope.value,  # type: ignore[arg-type]
                is_protected=p.is_protected,
                created_at=p.created_at,
            )
            for p in perms
        ]

    def list_audit_logs(
        self,
        *,
        offset: int = 0,
        limit: int = 30,
        actor_user_id: str | None = None,
        target_user_id: str | None = None,
        action: str | None = None,
        resource_type: str | None = None,
        date_from: datetime | None = None,
        date_to: datetime | None = None,
        search: str | None = None,
    ) -> tuple[list[AdminAuditLogResponse], int]:
        stmt = select(AuditLog)
        count_stmt = select(func.count()).select_from(AuditLog)

        filters = []
        if actor_user_id:
            filters.append(AuditLog.actor_user_id == actor_user_id)
        if target_user_id:
            filters.append(AuditLog.target_user_id == target_user_id)
        if action:
            filters.append(func.lower(AuditLog.action) == action.strip().lower())
        if resource_type:
            filters.append(func.lower(AuditLog.resource_type) == resource_type.strip().lower())
        if date_from is not None:
            filters.append(AuditLog.created_at >= date_from)
        if date_to is not None:
            filters.append(AuditLog.created_at <= date_to)
        if search and search.strip():
            term = f"%{search.strip().lower()}%"
            filters.append(
                or_(
                    func.lower(AuditLog.action).like(term),
                    func.lower(AuditLog.resource_type).like(term),
                    func.lower(AuditLog.resource_id).like(term),
                )
            )

        for cond in filters:
            stmt = stmt.where(cond)
            count_stmt = count_stmt.where(cond)

        stmt = stmt.order_by(AuditLog.created_at.desc()).offset(offset).limit(limit)
        logs = list(self.db.scalars(stmt).all())
        total = int(self.db.scalar(count_stmt) or 0)
        email_map = self._build_email_map(logs)
        return [self._serialize_audit_log(log, email_map) for log in logs], total

    def get_platform_settings(self) -> AdminPlatformSettingResponse:
        setting = self.db.get(PlatformSetting, "default")
        if setting is None:
            setting = PlatformSetting(id="default")
            self.db.add(setting)
            self.db.commit()
            self.db.refresh(setting)
        return AdminPlatformSettingResponse.model_validate(setting)

    def update_platform_settings(
        self,
        *,
        actor: User,
        payload: AdminPlatformSettingUpdateRequest,
        ip_address: str | None = None,
        user_agent: str | None = None,
    ) -> AdminPlatformSettingResponse:
        setting = self.db.get(PlatformSetting, "default")
        if setting is None:
            setting = PlatformSetting(id="default")
            self.db.add(setting)
            self.db.flush()

        changes = payload.model_dump(exclude_unset=True)
        old_values = {
            "allow_public_registration": setting.allow_public_registration,
            "require_verified_owner_bootstrap": setting.require_verified_owner_bootstrap,
            "audit_retention_days": setting.audit_retention_days,
        }
        for k, v in changes.items():
            if v is not None:
                setattr(setting, k, v)
        setting.updated_by = actor.id

        record_audit_log(
            self.db,
            actor_user_id=actor.id,
            action="PLATFORM_SETTINGS_UPDATED",
            resource_type="platform_settings",
            resource_id="default",
            old_values=old_values,
            new_values={
                "allow_public_registration": setting.allow_public_registration,
                "require_verified_owner_bootstrap": setting.require_verified_owner_bootstrap,
                "audit_retention_days": setting.audit_retention_days,
            },
            ip_address=ip_address,
            user_agent=user_agent,
        )
        self.db.commit()
        self.db.refresh(setting)
        return AdminPlatformSettingResponse.model_validate(setting)
