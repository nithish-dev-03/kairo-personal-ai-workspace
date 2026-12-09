import { useMemo } from 'react';
import {
  Activity,
  FileSearch,
  KeyRound,
  LayoutDashboard,
  Settings,
  ShieldCheck,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { useAuthStore } from '@/store/useAuthStore';
import {
  getUserPermissions,
  hasAnyPlatformPermission,
  hasPlatformAdminAccess,
  hasPlatformPermission,
} from '../utils/permissions';

export interface AdminNavItem {
  id: string;
  label: string;
  to: string;
  icon: LucideIcon;
  requiredPermissions: readonly string[];
  end?: boolean;
}

export const ADMIN_NAV_ITEMS: AdminNavItem[] = [
  {
    id: 'overview',
    label: 'Overview',
    to: '/admin',
    icon: LayoutDashboard,
    requiredPermissions: ['analytics.read', 'users.read'],
    end: true,
  },
  {
    id: 'users',
    label: 'User Management',
    to: '/admin/users',
    icon: Users,
    requiredPermissions: ['users.read'],
  },
  {
    id: 'roles',
    label: 'Roles & Permissions',
    to: '/admin/roles',
    icon: ShieldCheck,
    requiredPermissions: ['roles.read'],
  },
  {
    id: 'access',
    label: 'Access Control',
    to: '/admin/access',
    icon: KeyRound,
    requiredPermissions: ['roles.read', 'permissions.read'],
  },
  {
    id: 'audit',
    label: 'Audit Logs',
    to: '/admin/audit-logs',
    icon: FileSearch,
    requiredPermissions: ['audit.read'],
  },
  {
    id: 'analytics',
    label: 'Platform Analytics',
    to: '/admin/analytics',
    icon: Activity,
    requiredPermissions: ['analytics.read'],
  },
  {
    id: 'settings',
    label: 'Platform Settings',
    to: '/admin/settings',
    icon: Settings,
    requiredPermissions: ['platform.settings.manage'],
  },
];

export function useAdminPermissions() {
  const user = useAuthStore((s) => s.user);

  return useMemo(() => {
    const permissions = new Set(getUserPermissions(user));
    const isOwner = user?.platform_role === 'OWNER';
    const isAdmin = user?.platform_role === 'ADMIN';
    const hasAdminAccess = hasPlatformAdminAccess(user);

    const can = (perm: string) => hasPlatformPermission(user, perm);
    const canAny = (...perms: string[]) => hasAnyPlatformPermission(user, perms);

    const allowedNavItems = ADMIN_NAV_ITEMS.filter((item) => {
      if (permissions.size > 0) {
        return item.requiredPermissions.some((p) => permissions.has(p));
      }
      if (isOwner) return true;
      if (isAdmin) {
        return item.id !== 'audit' && item.id !== 'settings';
      }
      return false;
    });

    return {
      user,
      permissions,
      isOwner,
      isAdmin,
      hasAdminAccess,
      can,
      canAny,
      allowedNavItems,
    };
  }, [user]);
}
