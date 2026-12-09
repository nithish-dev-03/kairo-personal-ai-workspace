import type { PlatformRole, WorkspaceRole } from '@/types';

export type AdminScope = 'PLATFORM' | 'WORKSPACE';

export interface AdminPermissionItem {
  id: string;
  name: string;
  slug: string;
  description: string;
  scope: AdminScope;
  is_protected: boolean;
  created_at: string;
}

export interface AdminRoleItem {
  id: string;
  name: string;
  slug: string;
  description: string;
  scope: AdminScope;
  workspace_id: string | null;
  is_system: boolean;
  is_active: boolean;
  created_by: string | null;
  version: number;
  permissions: string[];
  assignment_count: number;
  created_at: string;
  updated_at: string;
}

export interface AdminUserRoleAssignment {
  assignment_id: string;
  role_id: string;
  role_slug: string;
  role_name: string;
  scope: AdminScope;
  scope_id: string | null;
  is_system: boolean;
  assigned_by: string | null;
  assigned_at: string;
  expires_at: string | null;
}

export interface AdminUserSummary {
  id: string;
  email: string;
  name: string;
  platform_role: PlatformRole;
  platform_roles: string[];
  workspace_id: string;
  workspace_name: string;
  workspace_slug: string;
  workspace_role: WorkspaceRole;
  is_active: boolean;
  is_verified: boolean;
  suspended_at: string | null;
  suspended_reason: string | null;
  created_at: string;
  last_login_at: string | null;
}

export interface AdminUserDetail extends AdminUserSummary {
  permissions: string[];
  role_assignments: AdminUserRoleAssignment[];
}

export interface AdminAuditLogItem {
  id: string;
  actor_user_id: string | null;
  actor_email: string | null;
  target_user_id: string | null;
  target_email: string | null;
  action: string;
  resource_type: string;
  resource_id: string | null;
  old_values: Record<string, unknown> | null;
  new_values: Record<string, unknown> | null;
  scope: string;
  scope_id: string | null;
  request_id: string | null;
  ip_address: string | null;
  created_at: string;
}

export interface AdminOverviewData {
  total_users: number;
  active_users: number;
  suspended_users: number;
  total_workspaces: number;
  total_roles: number;
  custom_roles: number;
  audit_events_24h: number;
  aggregate_conversations: number;
  aggregate_tasks: number;
  aggregate_memories: number;
  aggregate_documents: number;
  registrations_by_day: Array<{ date: string; count: number }>;
  platform_role_distribution: Array<{ role: string; count: number }>;
  custom_role_distribution: Array<{ role: string; count: number }>;
  recent_audit_logs: AdminAuditLogItem[];
  database_ready: boolean;
}

export interface AdminAnalyticsData {
  total_users: number;
  active_users: number;
  suspended_users: number;
  verified_users: number;
  total_workspaces: number;
  registrations_by_day: Array<{ date: string; count: number }>;
  platform_role_distribution: Array<{ role: string; count: number }>;
  audit_actions_distribution: Array<{ role: string; count: number }>;
  workspace_resource_totals: Record<string, number>;
}

export interface AdminPlatformSettings {
  allow_public_registration: boolean;
  require_verified_owner_bootstrap: boolean;
  audit_retention_days: number;
  updated_by: string | null;
  updated_at: string;
}

export interface AdminPaginatedResponse<T> {
  items: T[];
  total: number;
}
