"""Centralized hybrid RBAC service: seeding, permission resolution, role management, bootstrap, and auditing."""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from kairo_api.config import get_settings
from kairo_api.errors import AppError
from kairo_api.logging_config import request_id_ctx
from kairo_api.models import (
    AuditLog,
    Permission,
    PermissionScope,
    PlatformRole,
    PlatformSetting,
    RefreshToken,
    Role,
    RolePermission,
    User,
    UserRole,
    Workspace,
    WorkspaceRole,
)

# Canonical permission definitions grouped by scope.
PLATFORM_PERMISSION_DEFS: tuple[tuple[str, str, str, bool], ...] = (
    ("users.read", "Read Users", "View user account metadata and workspace summary", False),
    ("users.update", "Update Users", "Update permitted user account metadata", False),
    ("users.suspend", "Suspend & Revoke Sessions", "Suspend or reactivate users and revoke sessions", False),
    ("roles.read", "Read Roles", "View platform and workspace roles and permission sets", False),
    ("roles.create", "Create Roles", "Create custom roles within actor delegation authority", False),
    ("roles.update", "Update Roles", "Edit custom role metadata and active state", False),
    ("roles.delete", "Delete Roles", "Delete unassigned custom roles", True),
    ("roles.assign", "Assign Roles", "Assign or remove eligible platform/workspace roles", False),
    ("permissions.read", "Read Permissions", "View permission catalog across scopes", False),
    ("permissions.manage", "Manage Permissions", "Configure permissions on custom roles", True),
    ("admins.manage", "Manage Administrators", "Manage Admin/Owner role assignments and protected accounts", True),
    ("audit.read", "Read Audit Logs", "View append-only security and admin audit trail", False),
    ("analytics.read", "Read Platform Analytics", "View aggregate platform telemetry and role distribution", False),
    ("platform.settings.manage", "Manage Platform Settings", "Configure platform-wide registration and security policy", True),
)

WORKSPACE_PERMISSION_DEFS: tuple[tuple[str, str, str, bool], ...] = (
    ("workspace.read", "Read Workspace", "Access workspace overview and metadata", False),
    ("workspace.update", "Update Workspace", "Update workspace title, slug, and settings", False),
    ("workspace.members.read", "Read Workspace Members", "View members inside the workspace", False),
    ("workspace.members.manage", "Manage Workspace Members", "Invite or update workspace member roles", True),
    ("workspace.roles.manage", "Manage Workspace Roles", "Create or edit workspace-scoped custom roles", True),
    ("tasks.read", "Read Tasks", "View workspace tasks", False),
    ("tasks.write", "Write Tasks", "Create, update, and delete workspace tasks", False),
    ("memories.read", "Read Memories", "View semantic/episodic memories in workspace", False),
    ("memories.write", "Write Memories", "Create, update, consolidate, and delete memories", False),
    ("knowledge.read", "Read Knowledge Base", "Search and read knowledge collections and chunks", False),
    ("knowledge.write", "Write Knowledge Base", "Upload and manage knowledge documents", False),
    ("assistant.use", "Use AI Assistant", "Send prompts, stream AI responses, and manage conversations", False),
    ("workflows.read", "Read Workflows", "View workflows and run logs", False),
    ("workflows.write", "Write Workflows", "Create, edit, execute, and approve workflows", False),
    ("tools.manage", "Manage Workspace Tools", "Configure workspace AI tool settings", False),
    ("integrations.manage", "Manage Integrations", "Connect and manage external MCP integrations", True),
)

SYSTEM_ROLE_DEFS: tuple[tuple[str, str, str, PermissionScope, tuple[str, ...]], ...] = (
    (
        "platform_owner",
        "Platform Owner",
        "Full Kairo platform administration, security governance, and Owner authority.",
        PermissionScope.PLATFORM,
        tuple(slug for slug, _, _, _ in PLATFORM_PERMISSION_DEFS),
    ),
    (
        "platform_admin",
        "Platform Admin",
        "Manage ordinary user metadata, account status, analytics, and delegated custom roles.",
        PermissionScope.PLATFORM,
        (
            "users.read",
            "users.update",
            "users.suspend",
            "roles.read",
            "roles.create",
            "roles.update",
            "roles.assign",
            "permissions.read",
            "analytics.read",
        ),
    ),
    (
        "platform_user",
        "Platform User",
        "Standard Kairo workspace account with no platform administration privileges.",
        PermissionScope.PLATFORM,
        (),
    ),
    (
        "workspace_owner",
        "Workspace Owner",
        "Full ownership and administrative authority within a specific workspace.",
        PermissionScope.WORKSPACE,
        tuple(slug for slug, _, _, _ in WORKSPACE_PERMISSION_DEFS),
    ),
    (
        "workspace_admin",
        "Workspace Admin",
        "Workspace management across resources and members without workspace ownership transfer.",
        PermissionScope.WORKSPACE,
        tuple(
            slug
            for slug, _, _, _ in WORKSPACE_PERMISSION_DEFS
            if slug != "workspace.roles.manage"
        ),
    ),
    (
        "workspace_member",
        "Workspace Member",
        "Standard workspace contributor with access to assistant, memory, knowledge, tasks, and workflows.",
        PermissionScope.WORKSPACE,
        (
            "workspace.read",
            "tasks.read",
            "tasks.write",
            "memories.read",
            "memories.write",
            "knowledge.read",
            "knowledge.write",
            "assistant.use",
            "workflows.read",
            "workflows.write",
        ),
    ),
    (
        "workspace_viewer",
        "Workspace Viewer",
        "Read-only workspace access.",
        PermissionScope.WORKSPACE,
        (
            "workspace.read",
            "tasks.read",
            "memories.read",
            "knowledge.read",
            "workflows.read",
        ),
    ),
)

WORKSPACE_ROLE_TO_SLUG: dict[WorkspaceRole, str] = {
    WorkspaceRole.OWNER: "workspace_owner",
    WorkspaceRole.ADMIN: "workspace_admin",
    WorkspaceRole.MEMBER: "workspace_member",
    WorkspaceRole.VIEWER: "workspace_viewer",
}

PLATFORM_ROLE_TO_SLUG: dict[PlatformRole, str] = {
    PlatformRole.OWNER: "platform_owner",
    PlatformRole.ADMIN: "platform_admin",
    PlatformRole.USER: "platform_user",
}

SLUG_TO_PLATFORM_ROLE: dict[str, PlatformRole] = {
    "platform_owner": PlatformRole.OWNER,
    "platform_admin": PlatformRole.ADMIN,
    "platform_user": PlatformRole.USER,
}

_SENSITIVE_AUDIT_KEYS = {
    "password",
    "password_hash",
    "token",
    "access_token",
    "refresh_token",
    "reset_token",
    "api_key",
    "encrypted_api_key",
    "encrypted_access_token",
    "encrypted_refresh_token",
    "secret",
    "client_secret",
    "authorization",
    "cookie",
    "messages",
    "content",
    "source_content",
}

_SYSTEM_ROLE_SLUGS = {row[0] for row in SYSTEM_ROLE_DEFS}


def slugify_role_name(name: str) -> str:
    cleaned = re.sub(r"[^a-z0-9]+", "_", name.strip().lower()).strip("_")
    return cleaned[:90] or "custom_role"


def sanitize_audit_value(value: Any) -> Any:
    """Recursively strip or redact secret and private-content keys before storing audit logs."""
    if value is None:
        return None
    if isinstance(value, dict):
        sanitized: dict[str, Any] = {}
        for k, v in value.items():
            key_lower = str(k).lower()
            if key_lower in _SENSITIVE_AUDIT_KEYS or any(
                frag in key_lower for frag in ("password", "secret", "token", "api_key", "credential")
            ):
                sanitized[str(k)] = "[REDACTED]"
            else:
                sanitized[str(k)] = sanitize_audit_value(v)
        return sanitized
    if isinstance(value, list):
        return [sanitize_audit_value(item) for item in value[:50]]
    if isinstance(value, (str, int, float, bool)):
        return value
    return str(value)


def record_audit_log(
    db: Session,
    *,
    actor_user_id: str | None,
    action: str,
    resource_type: str,
    resource_id: str | None = None,
    target_user_id: str | None = None,
    old_values: dict[str, Any] | None = None,
    new_values: dict[str, Any] | None = None,
    scope: str = PermissionScope.PLATFORM.value,
    scope_id: str | None = None,
    ip_address: str | None = None,
    user_agent: str | None = None,
) -> AuditLog:
    entry = AuditLog(
        actor_user_id=actor_user_id,
        target_user_id=target_user_id,
        action=action,
        resource_type=resource_type,
        resource_id=resource_id,
        old_values=sanitize_audit_value(old_values) if old_values is not None else None,
        new_values=sanitize_audit_value(new_values) if new_values is not None else None,
        scope=scope,
        scope_id=scope_id,
        request_id=request_id_ctx.get(),
        ip_address=ip_address[:64] if ip_address else None,
        user_agent=user_agent[:300] if user_agent else None,
    )
    db.add(entry)
    return entry


def ensure_rbac_seeded(db: Session, *, commit: bool = False) -> None:
    """Idempotently seed canonical permissions, system roles, role_permissions, and default settings."""
    existing_perms = {
        p.slug: p for p in db.scalars(select(Permission)).all()
    }
    created_any = False

    for slug, name, desc, is_protected in PLATFORM_PERMISSION_DEFS:
        if slug not in existing_perms:
            perm = Permission(
                slug=slug,
                name=name,
                description=desc,
                scope=PermissionScope.PLATFORM,
                is_protected=is_protected,
            )
            db.add(perm)
            existing_perms[slug] = perm
            created_any = True

    for slug, name, desc, is_protected in WORKSPACE_PERMISSION_DEFS:
        if slug not in existing_perms:
            perm = Permission(
                slug=slug,
                name=name,
                description=desc,
                scope=PermissionScope.WORKSPACE,
                is_protected=is_protected,
            )
            db.add(perm)
            existing_perms[slug] = perm
            created_any = True

    if created_any:
        db.flush()

    existing_roles = {
        r.slug: r for r in db.scalars(select(Role)).all()
    }
    role_created = False
    for slug, name, desc, scope, _perm_slugs in SYSTEM_ROLE_DEFS:
        if slug not in existing_roles:
            role = Role(
                slug=slug,
                name=name,
                description=desc,
                scope=scope,
                is_system=True,
                is_active=True,
                version=1,
            )
            db.add(role)
            existing_roles[slug] = role
            role_created = True

    if role_created:
        db.flush()

    existing_rp = {
        (rp.role_id, rp.permission_id)
        for rp in db.scalars(select(RolePermission)).all()
    }
    rp_added = False
    for slug, _name, _desc, _scope, perm_slugs in SYSTEM_ROLE_DEFS:
        role = existing_roles[slug]
        for perm_slug in perm_slugs:
            perm = existing_perms[perm_slug]
            key = (role.id, perm.id)
            if key not in existing_rp:
                db.add(RolePermission(role_id=role.id, permission_id=perm.id))
                existing_rp.add(key)
                rp_added = True

    setting = db.get(PlatformSetting, "default")
    if setting is None:
        db.add(PlatformSetting(id="default"))
        rp_added = True

    if created_any or role_created or rp_added:
        db.flush()
        if commit:
            db.commit()


def ensure_rbac_seeded_if_needed(db: Session) -> None:
    count = db.scalar(
        select(func.count()).select_from(Role).where(Role.is_system.is_(True))
    ) or 0
    if count < len(SYSTEM_ROLE_DEFS):
        ensure_rbac_seeded(db)


def make_scope_key(scope: PermissionScope, scope_id: str | None) -> str:
    if scope == PermissionScope.PLATFORM:
        return "PLATFORM"
    if not scope_id:
        raise AppError(
            code="INVALID_SCOPE",
            message="Workspace-scoped role assignment requires a workspace scope_id",
            status_code=422,
        )
    return f"WORKSPACE:{scope_id}"


def assign_user_role_record(
    db: Session,
    *,
    user_id: str,
    role: Role,
    scope: PermissionScope,
    scope_id: str | None,
    assigned_by: str | None,
    expires_at: datetime | None = None,
) -> UserRole:
    if role.scope != scope:
        raise AppError(
            code="SCOPE_MISMATCH",
            message=f"Role '{role.slug}' is scoped to {role.scope.value}, not {scope.value}",
            status_code=422,
        )
    scope_key = make_scope_key(scope, scope_id)
    existing = db.scalar(
        select(UserRole).where(
            UserRole.user_id == user_id,
            UserRole.role_id == role.id,
            UserRole.scope_key == scope_key,
        )
    )
    if existing is not None:
        if expires_at is not None:
            existing.expires_at = expires_at
        return existing
    ur = UserRole(
        user_id=user_id,
        role_id=role.id,
        scope=scope,
        scope_id=scope_id if scope == PermissionScope.WORKSPACE else None,
        scope_key=scope_key,
        assigned_by=assigned_by,
        expires_at=expires_at,
    )
    db.add(ur)
    db.flush()
    return ur


def get_active_user_role_rows(
    db: Session,
    user_id: str,
    *,
    scope: PermissionScope | None = None,
    scope_id: str | None = None,
) -> list[tuple[UserRole, Role]]:
    now = datetime.now(UTC)
    stmt = (
        select(UserRole, Role)
        .join(Role, UserRole.role_id == Role.id)
        .where(
            UserRole.user_id == user_id,
            Role.is_active.is_(True),
        )
    )
    if scope is not None:
        stmt = stmt.where(UserRole.scope == scope)
    if scope_id is not None:
        stmt = stmt.where(UserRole.scope_id == scope_id)

    rows = db.execute(stmt).all()
    active: list[tuple[UserRole, Role]] = []
    for ur, role in rows:
        exp = ur.expires_at
        if exp is not None:
            if exp.tzinfo is None:
                exp = exp.replace(tzinfo=UTC)
            if exp <= now:
                continue
        active.append((ur, role))
    return active


def get_role_permission_slugs(db: Session, role_ids: list[str]) -> set[str]:
    if not role_ids:
        return set()
    rows = db.scalars(
        select(Permission.slug)
        .join(RolePermission, RolePermission.permission_id == Permission.id)
        .where(RolePermission.role_id.in_(role_ids))
    ).all()
    return set(rows)


def resolve_effective_platform_permissions(db: Session, user: User) -> set[str]:
    """Server-authoritative resolution of a user's platform permissions."""
    if not user.is_active or user.suspended_at is not None:
        return set()
    ensure_rbac_seeded_if_needed(db)
    active_roles = get_active_user_role_rows(db, user.id, scope=PermissionScope.PLATFORM)
    role_ids = [role.id for _, role in active_roles]

    # Ensure primary system platform_role column always contributes its base system role
    base_slug = PLATFORM_ROLE_TO_SLUG.get(user.platform_role, "platform_user")
    base_role = db.scalar(select(Role).where(Role.slug == base_slug, Role.is_active.is_(True)))
    if base_role is not None and base_role.id not in role_ids:
        role_ids.append(base_role.id)

    return get_role_permission_slugs(db, role_ids)


def resolve_effective_workspace_permissions(
    db: Session,
    user: User,
    workspace_id: str,
) -> set[str]:
    """Server-authoritative resolution of a user's permissions within a specific workspace."""
    if not user.is_active or user.suspended_at is not None:
        return set()
    ensure_rbac_seeded_if_needed(db)
    active_roles = get_active_user_role_rows(
        db,
        user.id,
        scope=PermissionScope.WORKSPACE,
        scope_id=workspace_id,
    )
    role_ids = [role.id for _, role in active_roles]

    # Fallback/ownership verification: workspace owner always has workspace_owner role in their own workspace
    ws = db.get(Workspace, workspace_id)
    if ws is not None and ws.owner_id == user.id:
        owner_role = db.scalar(
            select(Role).where(Role.slug == "workspace_owner", Role.is_active.is_(True))
        )
        if owner_role is not None and owner_role.id not in role_ids:
            role_ids.append(owner_role.id)
    elif not role_ids and user.workspace_id == workspace_id:
        ws_slug = WORKSPACE_ROLE_TO_SLUG.get(user.role, "workspace_member")
        ws_role = db.scalar(select(Role).where(Role.slug == ws_slug, Role.is_active.is_(True)))
        if ws_role is not None:
            role_ids.append(ws_role.id)

    return get_role_permission_slugs(db, role_ids)


@dataclass(frozen=True)
class UserRbacSummary:
    platform_role: PlatformRole
    platform_role_slugs: list[str]
    workspace_role: WorkspaceRole
    permissions: list[str]


def resolve_user_rbac_summary(db: Session, user: User) -> UserRbacSummary:
    ensure_rbac_seeded_if_needed(db)
    platform_rows = get_active_user_role_rows(db, user.id, scope=PermissionScope.PLATFORM)
    platform_slugs = [role.slug for _, role in platform_rows]
    base_slug = PLATFORM_ROLE_TO_SLUG.get(user.platform_role, "platform_user")
    if base_slug not in platform_slugs:
        platform_slugs.insert(0, base_slug)

    ws_rows = get_active_user_role_rows(
        db, user.id, scope=PermissionScope.WORKSPACE, scope_id=user.workspace_id
    )
    ws_slugs = {role.slug for _, role in ws_rows}
    if "workspace_owner" in ws_slugs:
        ws_role = WorkspaceRole.OWNER
    elif "workspace_admin" in ws_slugs:
        ws_role = WorkspaceRole.ADMIN
    elif "workspace_viewer" in ws_slugs:
        ws_role = WorkspaceRole.VIEWER
    elif "workspace_member" in ws_slugs:
        ws_role = WorkspaceRole.MEMBER
    else:
        ws = db.get(Workspace, user.workspace_id)
        ws_role = WorkspaceRole.OWNER if (ws is not None and ws.owner_id == user.id) else user.role

    plat_perms = resolve_effective_platform_permissions(db, user)
    ws_perms = resolve_effective_workspace_permissions(db, user, user.workspace_id)
    all_perms = sorted(plat_perms | ws_perms)

    return UserRbacSummary(
        platform_role=user.platform_role,
        platform_role_slugs=sorted(set(platform_slugs)),
        workspace_role=ws_role,
        permissions=all_perms,
    )


def revoke_user_sessions(db: Session, user: User) -> int:
    """Bump user.auth_version (invalidating existing JWTs) and revoke active refresh tokens."""
    user.auth_version = int(getattr(user, "auth_version", 1) or 1) + 1
    now = datetime.now(UTC)
    tokens = db.scalars(
        select(RefreshToken).where(
            RefreshToken.user_id == user.id,
            RefreshToken.revoked_at.is_(None),
        )
    ).all()
    for tok in tokens:
        tok.revoked_at = now
    db.flush()
    return len(tokens)


def count_other_active_platform_owners(db: Session, *, exclude_user_id: str) -> int:
    """Count active platform Owners excluding a target user (locked row scan on PG)."""
    stmt = (
        select(User.id)
        .where(
            User.platform_role == PlatformRole.OWNER,
            User.is_active.is_(True),
            User.suspended_at.is_(None),
            User.id != exclude_user_id,
        )
        .with_for_update()
    )
    return len(db.scalars(stmt).all())


def bootstrap_platform_owner(
    db: Session,
    *,
    email: str,
    confirm_production: bool = False,
) -> tuple[User, bool]:
    """
    Securely promote a verified existing user account to Platform Owner.

    Returns `(user, changed)` idempotently. Never exposed over HTTP.
    """
    settings = get_settings()
    if settings.environment == "production" and not confirm_production:
        raise AppError(
            code="PRODUCTION_CONFIRMATION_REQUIRED",
            message="Pass --confirm-production to bootstrap a platform Owner in production",
            status_code=400,
        )

    ensure_rbac_seeded(db)
    normalized_email = email.strip().lower()
    user = db.scalar(select(User).where(User.email == normalized_email))
    if user is None:
        raise AppError(
            code="USER_NOT_FOUND",
            message=f"No existing account found for email '{normalized_email}'. Register/create the account first.",
            status_code=404,
        )

    platform_setting = db.get(PlatformSetting, "default")
    require_verified = (
        platform_setting.require_verified_owner_bootstrap if platform_setting else True
    )
    if require_verified and not user.is_verified:
        raise AppError(
            code="USER_NOT_VERIFIED",
            message="Account must be verified before being bootstrapped as platform Owner",
            status_code=400,
        )
    if not user.is_active or user.suspended_at is not None:
        raise AppError(
            code="USER_INACTIVE",
            message="Suspended or inactive accounts cannot be bootstrapped as platform Owner",
            status_code=400,
        )

    owner_role = db.scalar(select(Role).where(Role.slug == "platform_owner"))
    if owner_role is None:
        raise AppError(
            code="RBAC_NOT_SEEDED",
            message="System role platform_owner is missing",
            status_code=500,
        )

    existing_assignment = db.scalar(
        select(UserRole).where(
            UserRole.user_id == user.id,
            UserRole.role_id == owner_role.id,
            UserRole.scope_key == "PLATFORM",
        )
    )
    if user.platform_role == PlatformRole.OWNER and existing_assignment is not None:
        return user, False

    old_role = user.platform_role.value
    user.platform_role = PlatformRole.OWNER
    assign_user_role_record(
        db,
        user_id=user.id,
        role=owner_role,
        scope=PermissionScope.PLATFORM,
        scope_id=None,
        assigned_by=user.id,
    )
    # Remove subordinate system platform_user/platform_admin role link if desired? Keeping or replacing:
    # Keep role table clean by removing platform_user / platform_admin system assignments when promoted.
    subordinate_roles = db.scalars(
        select(Role).where(Role.slug.in_(["platform_user", "platform_admin"]))
    ).all()
    if subordinate_roles:
        sub_ids = [r.id for r in subordinate_roles]
        old_links = db.scalars(
            select(UserRole).where(
                UserRole.user_id == user.id,
                UserRole.scope == PermissionScope.PLATFORM,
                UserRole.role_id.in_(sub_ids),
            )
        ).all()
        for link in old_links:
            db.delete(link)

    user.auth_version = int(getattr(user, "auth_version", 1) or 1) + 1
    record_audit_log(
        db,
        actor_user_id=None,
        target_user_id=user.id,
        action="OWNER_BOOTSTRAPPED",
        resource_type="user",
        resource_id=user.id,
        old_values={"platform_role": old_role},
        new_values={"platform_role": PlatformRole.OWNER.value},
        scope=PermissionScope.PLATFORM.value,
    )
    db.commit()
    db.refresh(user)
    return user, True
