import type { BackendUser } from '@/services/authApi';

/**
 * Presentation-only RBAC permission helpers.
 * Authoritative enforcement always resides on the backend API.
 */

export const PLATFORM_ADMIN_ENTRY_PERMISSIONS = [
  'users.read',
  'roles.read',
  'audit.read',
  'analytics.read',
  'platform.settings.manage',
] as const;

export function getUserPermissions(user: BackendUser | null | undefined): string[] {
  if (!user) return [];
  return Array.isArray(user.permissions) ? user.permissions : [];
}

export function hasPlatformPermission(
  user: BackendUser | null | undefined,
  permission: string,
): boolean {
  if (!user || user.is_active === false || Boolean(user.suspended_at)) {
    return false;
  }
  return getUserPermissions(user).includes(permission);
}

export function hasAnyPlatformPermission(
  user: BackendUser | null | undefined,
  permissions: readonly string[],
): boolean {
  if (!user || user.is_active === false || Boolean(user.suspended_at)) {
    return false;
  }
  const owned = new Set(getUserPermissions(user));
  if (permissions.some((p) => owned.has(p))) {
    return true;
  }
  return user.platform_role === 'OWNER' || user.platform_role === 'ADMIN';
}

export function hasPlatformAdminAccess(user: BackendUser | null | undefined): boolean {
  return hasAnyPlatformPermission(user, PLATFORM_ADMIN_ENTRY_PERMISSIONS);
}
