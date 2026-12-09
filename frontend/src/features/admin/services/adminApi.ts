import { apiRequest } from '@/services/apiClient';
import type { PlatformRole } from '@/types';
import type {
  AdminAnalyticsData,
  AdminAuditLogItem,
  AdminOverviewData,
  AdminPaginatedResponse,
  AdminPermissionItem,
  AdminPlatformSettings,
  AdminRoleItem,
  AdminScope,
  AdminUserDetail,
  AdminUserRoleAssignment,
  AdminUserSummary,
} from '../types/admin';

export async function fetchAdminOverview(): Promise<AdminOverviewData> {
  return apiRequest<AdminOverviewData>('/admin/overview');
}

export async function fetchAdminAnalytics(): Promise<AdminAnalyticsData> {
  return apiRequest<AdminAnalyticsData>('/admin/analytics');
}

export async function fetchAdminUsers(params: {
  offset?: number;
  limit?: number;
  search?: string;
  status?: 'active' | 'suspended' | '';
  platform_role?: PlatformRole | '';
  sort_by?: 'created_at' | 'name' | 'email' | 'last_login_at';
  sort_dir?: 'asc' | 'desc';
}): Promise<AdminPaginatedResponse<AdminUserSummary>> {
  const qs = new URLSearchParams();
  if (params.offset !== undefined) qs.set('offset', String(params.offset));
  if (params.limit !== undefined) qs.set('limit', String(params.limit));
  if (params.search?.trim()) qs.set('search', params.search.trim());
  if (params.status) qs.set('status', params.status);
  if (params.platform_role) qs.set('platform_role', params.platform_role);
  if (params.sort_by) qs.set('sort_by', params.sort_by);
  if (params.sort_dir) qs.set('sort_dir', params.sort_dir);
  const query = qs.toString();
  return apiRequest<AdminPaginatedResponse<AdminUserSummary>>(
    `/admin/users${query ? `?${query}` : ''}`,
  );
}

export async function fetchAdminUserDetail(userId: string): Promise<AdminUserDetail> {
  return apiRequest<AdminUserDetail>(`/admin/users/${encodeURIComponent(userId)}`);
}

export async function updateAdminUserMetadata(
  userId: string,
  payload: { name?: string; is_verified?: boolean; workspace_name?: string },
): Promise<AdminUserDetail> {
  return apiRequest<AdminUserDetail>(`/admin/users/${encodeURIComponent(userId)}`, {
    method: 'PATCH',
    body: payload,
  });
}

export async function updateAdminUserStatus(
  userId: string,
  payload: { is_active: boolean; reason: string },
): Promise<AdminUserDetail> {
  return apiRequest<AdminUserDetail>(`/admin/users/${encodeURIComponent(userId)}/status`, {
    method: 'PATCH',
    body: payload,
  });
}

export async function fetchAdminUserRoles(
  userId: string,
): Promise<AdminUserRoleAssignment[]> {
  return apiRequest<AdminUserRoleAssignment[]>(
    `/admin/users/${encodeURIComponent(userId)}/roles`,
  );
}

export async function assignAdminUserRoles(
  userId: string,
  payload: {
    platform_role_slugs?: string[];
    workspace_role_slug?: string;
    workspace_id?: string;
    expires_at?: string | null;
  },
): Promise<AdminUserDetail> {
  return apiRequest<AdminUserDetail>(`/admin/users/${encodeURIComponent(userId)}/roles`, {
    method: 'PUT',
    body: payload,
  });
}

export async function revokeAdminUserSessions(
  userId: string,
): Promise<{ user_id: string; revoked_refresh_tokens: number; auth_version: number }> {
  return apiRequest(`/admin/users/${encodeURIComponent(userId)}/revoke-sessions`, {
    method: 'POST',
  });
}

export async function fetchAdminRoles(): Promise<AdminRoleItem[]> {
  return apiRequest<AdminRoleItem[]>('/admin/roles');
}

export async function fetchAdminRole(roleId: string): Promise<AdminRoleItem> {
  return apiRequest<AdminRoleItem>(`/admin/roles/${encodeURIComponent(roleId)}`);
}

export async function createAdminRole(payload: {
  name: string;
  slug?: string;
  description?: string;
  scope: AdminScope;
  permission_slugs: string[];
}): Promise<AdminRoleItem> {
  return apiRequest<AdminRoleItem>('/admin/roles', {
    method: 'POST',
    body: payload,
  });
}

export async function updateAdminRole(
  roleId: string,
  payload: {
    name?: string;
    description?: string;
    is_active?: boolean;
    expected_version?: number;
  },
): Promise<AdminRoleItem> {
  return apiRequest<AdminRoleItem>(`/admin/roles/${encodeURIComponent(roleId)}`, {
    method: 'PATCH',
    body: payload,
  });
}

export async function updateAdminRolePermissions(
  roleId: string,
  permissionSlugs: string[],
): Promise<AdminRoleItem> {
  return apiRequest<AdminRoleItem>(
    `/admin/roles/${encodeURIComponent(roleId)}/permissions`,
    {
      method: 'PUT',
      body: { permission_slugs: permissionSlugs },
    },
  );
}

export async function deleteAdminRole(roleId: string): Promise<void> {
  return apiRequest<void>(`/admin/roles/${encodeURIComponent(roleId)}`, {
    method: 'DELETE',
  });
}

export async function fetchAdminPermissions(): Promise<AdminPermissionItem[]> {
  return apiRequest<AdminPermissionItem[]>('/admin/permissions');
}

export async function fetchAdminAuditLogs(params: {
  offset?: number;
  limit?: number;
  actor_user_id?: string;
  target_user_id?: string;
  action?: string;
  resource_type?: string;
  search?: string;
}): Promise<AdminPaginatedResponse<AdminAuditLogItem>> {
  const qs = new URLSearchParams();
  if (params.offset !== undefined) qs.set('offset', String(params.offset));
  if (params.limit !== undefined) qs.set('limit', String(params.limit));
  if (params.actor_user_id?.trim()) qs.set('actor_user_id', params.actor_user_id.trim());
  if (params.target_user_id?.trim()) qs.set('target_user_id', params.target_user_id.trim());
  if (params.action?.trim()) qs.set('action', params.action.trim());
  if (params.resource_type?.trim()) qs.set('resource_type', params.resource_type.trim());
  if (params.search?.trim()) qs.set('search', params.search.trim());
  const query = qs.toString();
  return apiRequest<AdminPaginatedResponse<AdminAuditLogItem>>(
    `/admin/audit-logs${query ? `?${query}` : ''}`,
  );
}

export async function fetchAdminPlatformSettings(): Promise<AdminPlatformSettings> {
  return apiRequest<AdminPlatformSettings>('/admin/settings');
}

export async function updateAdminPlatformSettings(payload: {
  allow_public_registration?: boolean;
  require_verified_owner_bootstrap?: boolean;
  audit_retention_days?: number;
}): Promise<AdminPlatformSettings> {
  return apiRequest<AdminPlatformSettings>('/admin/settings', {
    method: 'PUT',
    body: payload,
  });
}
