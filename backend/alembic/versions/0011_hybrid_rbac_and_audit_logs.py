"""Add hybrid RBAC tables, user platform_role/suspension/auth_version columns, and audit logs.

Revision ID: 0011_hybrid_rbac
Revises: 0010_user_role_enum
Create Date: 2026-12-09 19:00:00.000000
"""

from collections.abc import Sequence
from datetime import UTC, datetime
from uuid import uuid4

import sqlalchemy as sa

from alembic import op

revision: str = "0011_hybrid_rbac"
down_revision: str | Sequence[str] | None = "0010_user_role_enum"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_PLATFORM_PERMS = (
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

_WORKSPACE_PERMS = (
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


def upgrade() -> None:
    with op.batch_alter_table("users") as batch_op:
        batch_op.add_column(
            sa.Column("platform_role", sa.String(length=40), nullable=False, server_default="USER")
        )
        batch_op.add_column(
            sa.Column("auth_version", sa.Integer(), nullable=False, server_default="1")
        )
        batch_op.add_column(sa.Column("suspended_at", sa.DateTime(timezone=True), nullable=True))
        batch_op.add_column(sa.Column("suspended_reason", sa.Text(), nullable=True))
        batch_op.add_column(sa.Column("suspended_by", sa.String(length=36), nullable=True))

    op.create_table(
        "roles",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("name", sa.String(length=100), nullable=False),
        sa.Column("slug", sa.String(length=100), nullable=False, unique=True),
        sa.Column("description", sa.Text(), nullable=False, server_default=""),
        sa.Column("scope", sa.String(length=20), nullable=False),
        sa.Column(
            "workspace_id",
            sa.String(length=36),
            sa.ForeignKey("workspaces.id", ondelete="CASCADE"),
            nullable=True,
        ),
        sa.Column("is_system", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column(
            "created_by",
            sa.String(length=36),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_roles_slug", "roles", ["slug"], unique=True)
    op.create_index("ix_roles_scope", "roles", ["scope"])
    op.create_index("ix_roles_workspace_id", "roles", ["workspace_id"])

    op.create_table(
        "permissions",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("slug", sa.String(length=120), nullable=False, unique=True),
        sa.Column("description", sa.Text(), nullable=False, server_default=""),
        sa.Column("scope", sa.String(length=20), nullable=False),
        sa.Column("is_protected", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_permissions_slug", "permissions", ["slug"], unique=True)
    op.create_index("ix_permissions_scope", "permissions", ["scope"])

    op.create_table(
        "role_permissions",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column(
            "role_id",
            sa.String(length=36),
            sa.ForeignKey("roles.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "permission_id",
            sa.String(length=36),
            sa.ForeignKey("permissions.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("role_id", "permission_id", name="uq_role_permission"),
    )
    op.create_index("ix_role_permissions_role_id", "role_permissions", ["role_id"])
    op.create_index("ix_role_permissions_permission_id", "role_permissions", ["permission_id"])

    op.create_table(
        "user_roles",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column(
            "user_id",
            sa.String(length=36),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "role_id",
            sa.String(length=36),
            sa.ForeignKey("roles.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("scope", sa.String(length=20), nullable=False),
        sa.Column("scope_id", sa.String(length=36), nullable=True),
        sa.Column("scope_key", sa.String(length=60), nullable=False, server_default="PLATFORM"),
        sa.Column(
            "assigned_by",
            sa.String(length=36),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("assigned_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint("user_id", "role_id", "scope_key", name="uq_user_roles_user_role_scope"),
    )
    op.create_index("ix_user_roles_user_id", "user_roles", ["user_id"])
    op.create_index("ix_user_roles_role_id", "user_roles", ["role_id"])
    op.create_index("ix_user_roles_scope", "user_roles", ["scope"])
    op.create_index("ix_user_roles_scope_id", "user_roles", ["scope_id"])
    op.create_index("ix_user_roles_scope_lookup", "user_roles", ["user_id", "scope", "scope_id"])

    op.create_table(
        "audit_logs",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("actor_user_id", sa.String(length=36), nullable=True),
        sa.Column("target_user_id", sa.String(length=36), nullable=True),
        sa.Column("action", sa.String(length=100), nullable=False),
        sa.Column("resource_type", sa.String(length=60), nullable=False),
        sa.Column("resource_id", sa.String(length=64), nullable=True),
        sa.Column("old_values", sa.JSON(), nullable=True),
        sa.Column("new_values", sa.JSON(), nullable=True),
        sa.Column("scope", sa.String(length=20), nullable=False, server_default="PLATFORM"),
        sa.Column("scope_id", sa.String(length=36), nullable=True),
        sa.Column("request_id", sa.String(length=64), nullable=True),
        sa.Column("ip_address", sa.String(length=64), nullable=True),
        sa.Column("user_agent", sa.String(length=300), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_audit_logs_actor_user_id", "audit_logs", ["actor_user_id"])
    op.create_index("ix_audit_logs_target_user_id", "audit_logs", ["target_user_id"])
    op.create_index("ix_audit_logs_action", "audit_logs", ["action"])
    op.create_index("ix_audit_logs_resource_type", "audit_logs", ["resource_type"])
    op.create_index("ix_audit_logs_resource_id", "audit_logs", ["resource_id"])
    op.create_index("ix_audit_logs_scope", "audit_logs", ["scope"])
    op.create_index("ix_audit_logs_created_at", "audit_logs", ["created_at"])
    op.create_index("ix_audit_logs_actor_created", "audit_logs", ["actor_user_id", "created_at"])
    op.create_index("ix_audit_logs_target_created", "audit_logs", ["target_user_id", "created_at"])

    op.create_table(
        "platform_settings",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column(
            "allow_public_registration",
            sa.Boolean(),
            nullable=False,
            server_default=sa.true(),
        ),
        sa.Column(
            "require_verified_owner_bootstrap",
            sa.Boolean(),
            nullable=False,
            server_default=sa.true(),
        ),
        sa.Column("audit_retention_days", sa.Integer(), nullable=False, server_default="90"),
        sa.Column("updated_by", sa.String(length=36), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )

    # Seed permissions, system roles, default settings, and backfill existing user assignments safely.
    conn = op.get_bind()
    now = datetime.now(UTC)

    perm_ids: dict[str, str] = {}
    for slug, name, desc, is_protected in _PLATFORM_PERMS:
        pid = str(uuid4())
        perm_ids[slug] = pid
        conn.execute(
            sa.text(
                "INSERT INTO permissions (id, name, slug, description, scope, is_protected, created_at) "
                "VALUES (:id, :name, :slug, :desc, 'PLATFORM', :prot, :ts)"
            ),
            {"id": pid, "name": name, "slug": slug, "desc": desc, "prot": is_protected, "ts": now},
        )
    for slug, name, desc, is_protected in _WORKSPACE_PERMS:
        pid = str(uuid4())
        perm_ids[slug] = pid
        conn.execute(
            sa.text(
                "INSERT INTO permissions (id, name, slug, description, scope, is_protected, created_at) "
                "VALUES (:id, :name, :slug, :desc, 'WORKSPACE', :prot, :ts)"
            ),
            {"id": pid, "name": name, "slug": slug, "desc": desc, "prot": is_protected, "ts": now},
        )

    role_specs = (
        ("platform_owner", "Platform Owner", "Full Kairo platform administration and Owner authority.", "PLATFORM", [p[0] for p in _PLATFORM_PERMS]),
        ("platform_admin", "Platform Admin", "Manage user metadata, account status, analytics, and delegated custom roles.", "PLATFORM", ["users.read", "users.update", "users.suspend", "roles.read", "roles.create", "roles.update", "roles.assign", "permissions.read", "analytics.read"]),
        ("platform_user", "Platform User", "Standard Kairo workspace account with no platform administration privileges.", "PLATFORM", []),
        ("workspace_owner", "Workspace Owner", "Full ownership and administrative authority within a specific workspace.", "WORKSPACE", [p[0] for p in _WORKSPACE_PERMS]),
        ("workspace_admin", "Workspace Admin", "Workspace management across resources and members.", "WORKSPACE", [p[0] for p in _WORKSPACE_PERMS if p[0] != "workspace.roles.manage"]),
        ("workspace_member", "Workspace Member", "Standard workspace contributor.", "WORKSPACE", ["workspace.read", "tasks.read", "tasks.write", "memories.read", "memories.write", "knowledge.read", "knowledge.write", "assistant.use", "workflows.read", "workflows.write"]),
        ("workspace_viewer", "Workspace Viewer", "Read-only workspace access.", "WORKSPACE", ["workspace.read", "tasks.read", "memories.read", "knowledge.read", "workflows.read"]),
    )
    role_ids: dict[str, str] = {}
    for slug, name, desc, scope, pslugs in role_specs:
        rid = str(uuid4())
        role_ids[slug] = rid
        conn.execute(
            sa.text(
                "INSERT INTO roles (id, name, slug, description, scope, workspace_id, is_system, is_active, created_by, version, created_at, updated_at) "
                "VALUES (:id, :name, :slug, :desc, :scope, NULL, :is_sys, :is_act, NULL, 1, :ts, :ts)"
            ),
            {"id": rid, "name": name, "slug": slug, "desc": desc, "scope": scope, "is_sys": True, "is_act": True, "ts": now},
        )
        for pslug in pslugs:
            conn.execute(
                sa.text(
                    "INSERT INTO role_permissions (id, role_id, permission_id, created_at) "
                    "VALUES (:id, :rid, :pid, :ts)"
                ),
                {"id": str(uuid4()), "rid": rid, "pid": perm_ids[pslug], "ts": now},
            )

    conn.execute(
        sa.text(
            "INSERT INTO platform_settings (id, allow_public_registration, require_verified_owner_bootstrap, audit_retention_days, updated_by, updated_at) "
            "VALUES ('default', :reg, :ver, 90, NULL, :ts)"
        ),
        {"reg": True, "ver": True, "ts": now},
    )

    # Backfill existing users: always platform_user (USER), plus workspace role for their workspace.
    users_rows = conn.execute(sa.text("SELECT id, workspace_id, role FROM users")).fetchall()
    workspaces_rows = conn.execute(sa.text("SELECT id, owner_id FROM workspaces")).fetchall()
    owner_by_ws = {str(w[0]): str(w[1]) for w in workspaces_rows}

    ws_role_map = {
        "Owner": "workspace_owner",
        "Admin": "workspace_admin",
        "Member": "workspace_member",
        "Viewer": "workspace_viewer",
    }
    for uid, ws_id, old_role in users_rows:
        conn.execute(
            sa.text(
                "INSERT INTO user_roles (id, user_id, role_id, scope, scope_id, scope_key, assigned_by, assigned_at, expires_at) "
                "VALUES (:id, :uid, :rid, 'PLATFORM', NULL, 'PLATFORM', NULL, :ts, NULL)"
            ),
            {"id": str(uuid4()), "uid": uid, "rid": role_ids["platform_user"], "ts": now},
        )
        is_ws_owner = owner_by_ws.get(str(ws_id)) == str(uid)
        ws_slug = "workspace_owner" if is_ws_owner else ws_role_map.get(str(old_role), "workspace_member")
        if is_ws_owner and old_role != "Owner":
            conn.execute(
                sa.text("UPDATE users SET role = 'Owner' WHERE id = :uid"),
                {"uid": uid},
            )
        if ws_id:
            conn.execute(
                sa.text(
                    "INSERT INTO user_roles (id, user_id, role_id, scope, scope_id, scope_key, assigned_by, assigned_at, expires_at) "
                    "VALUES (:id, :uid, :rid, 'WORKSPACE', :ws_id, :skey, NULL, :ts, NULL)"
                ),
                {
                    "id": str(uuid4()),
                    "uid": uid,
                    "rid": role_ids[ws_slug],
                    "ws_id": ws_id,
                    "skey": f"WORKSPACE:{ws_id}",
                    "ts": now,
                },
            )


def downgrade() -> None:
    op.drop_table("platform_settings")
    op.drop_index("ix_audit_logs_target_created", table_name="audit_logs")
    op.drop_index("ix_audit_logs_actor_created", table_name="audit_logs")
    op.drop_index("ix_audit_logs_created_at", table_name="audit_logs")
    op.drop_index("ix_audit_logs_scope", table_name="audit_logs")
    op.drop_index("ix_audit_logs_resource_id", table_name="audit_logs")
    op.drop_index("ix_audit_logs_resource_type", table_name="audit_logs")
    op.drop_index("ix_audit_logs_action", table_name="audit_logs")
    op.drop_index("ix_audit_logs_target_user_id", table_name="audit_logs")
    op.drop_index("ix_audit_logs_actor_user_id", table_name="audit_logs")
    op.drop_table("audit_logs")

    op.drop_index("ix_user_roles_scope_lookup", table_name="user_roles")
    op.drop_index("ix_user_roles_scope_id", table_name="user_roles")
    op.drop_index("ix_user_roles_scope", table_name="user_roles")
    op.drop_index("ix_user_roles_role_id", table_name="user_roles")
    op.drop_index("ix_user_roles_user_id", table_name="user_roles")
    op.drop_table("user_roles")

    op.drop_index("ix_role_permissions_permission_id", table_name="role_permissions")
    op.drop_index("ix_role_permissions_role_id", table_name="role_permissions")
    op.drop_table("role_permissions")

    op.drop_index("ix_permissions_scope", table_name="permissions")
    op.drop_index("ix_permissions_slug", table_name="permissions")
    op.drop_table("permissions")

    op.drop_index("ix_roles_workspace_id", table_name="roles")
    op.drop_index("ix_roles_scope", table_name="roles")
    op.drop_index("ix_roles_slug", table_name="roles")
    op.drop_table("roles")

    with op.batch_alter_table("users") as batch_op:
        batch_op.drop_column("suspended_by")
        batch_op.drop_column("suspended_reason")
        batch_op.drop_column("suspended_at")
        batch_op.drop_column("auth_version")
        batch_op.drop_column("platform_role")
