import { lazy, Suspense, type ReactNode } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { AppLayout } from '@/components/layout/app-layout';
import {
  FullScreenLoader,
  PageLoader,
  type PageLoaderVariant,
} from '@/components/ui/loading';
import { ForgotPasswordPage } from '@/features/auth/ForgotPasswordPage';
import { LoginPage } from '@/features/auth/LoginPage';
import { RegisterPage } from '@/features/auth/RegisterPage';
import { ResetPasswordPage } from '@/features/auth/ResetPasswordPage';
import { AdminLayout } from '@/features/admin/components/AdminLayout';
import {
  hasAnyPlatformPermission,
  hasPlatformAdminAccess,
} from '@/features/admin/utils/permissions';
import { useAuthStore } from '@/store/useAuthStore';

const DashboardPage = lazy(() =>
  import('@/features/dashboard/DashboardPage').then((m) => ({
    default: m.DashboardPage,
  })),
);
const AssistantPage = lazy(() =>
  import('@/features/assistant/AssistantPage').then((m) => ({
    default: m.AssistantPage,
  })),
);
const MemoryPage = lazy(() =>
  import('@/features/memory/MemoryPage').then((m) => ({
    default: m.MemoryPage,
  })),
);
const KnowledgePage = lazy(() =>
  import('@/features/knowledge-base/KnowledgePage').then((m) => ({
    default: m.KnowledgePage,
  })),
);
const TasksPage = lazy(() =>
  import('@/features/tasks/TasksPage').then((m) => ({
    default: m.TasksPage,
  })),
);
const WorkflowsPage = lazy(() =>
  import('@/features/workflows/WorkflowsPage').then((m) => ({
    default: m.WorkflowsPage,
  })),
);
const ToolsPage = lazy(() =>
  import('@/features/tools/ToolsPage').then((m) => ({
    default: m.ToolsPage,
  })),
);
const IntegrationsPage = lazy(() =>
  import('@/features/integrations/IntegrationsPage').then((m) => ({
    default: m.IntegrationsPage,
  })),
);
const GitHubIntegrationDetails = lazy(() =>
  import('@/features/integrations/GitHubIntegrationDetails').then((m) => ({
    default: m.GitHubIntegrationDetails,
  })),
);
const VoicePage = lazy(() =>
  import('@/features/voice/VoicePage').then((m) => ({
    default: m.VoicePage,
  })),
);
const AnalyticsPage = lazy(() =>
  import('@/features/analytics/AnalyticsPage').then((m) => ({
    default: m.AnalyticsPage,
  })),
);
const NotificationsPage = lazy(() =>
  import('@/features/notifications/NotificationsPage').then((m) => ({
    default: m.NotificationsPage,
  })),
);
const SettingsPage = lazy(() =>
  import('@/features/settings/SettingsPage').then((m) => ({
    default: m.SettingsPage,
  })),
);
const OnboardingPage = lazy(() =>
  import('@/features/onboarding/OnboardingPage').then((m) => ({
    default: m.OnboardingPage,
  })),
);
const AdminOverviewPage = lazy(() =>
  import('@/features/admin/pages/AdminOverviewPage').then((m) => ({
    default: m.AdminOverviewPage,
  })),
);
const AdminUsersPage = lazy(() =>
  import('@/features/admin/pages/AdminUsersPage').then((m) => ({
    default: m.AdminUsersPage,
  })),
);
const AdminUserDetailsPage = lazy(() =>
  import('@/features/admin/pages/AdminUserDetailsPage').then((m) => ({
    default: m.AdminUserDetailsPage,
  })),
);
const AdminRolesPage = lazy(() =>
  import('@/features/admin/pages/AdminRolesPage').then((m) => ({
    default: m.AdminRolesPage,
  })),
);
const AdminRoleEditorPage = lazy(() =>
  import('@/features/admin/pages/AdminRoleEditorPage').then((m) => ({
    default: m.AdminRoleEditorPage,
  })),
);
const AdminAccessControlPage = lazy(() =>
  import('@/features/admin/pages/AdminAccessControlPage').then((m) => ({
    default: m.AdminAccessControlPage,
  })),
);
const AdminAuditLogsPage = lazy(() =>
  import('@/features/admin/pages/AdminAuditLogsPage').then((m) => ({
    default: m.AdminAuditLogsPage,
  })),
);
const AdminAnalyticsPage = lazy(() =>
  import('@/features/admin/pages/AdminAnalyticsPage').then((m) => ({
    default: m.AdminAnalyticsPage,
  })),
);
const AdminSettingsPage = lazy(() =>
  import('@/features/admin/pages/AdminSettingsPage').then((m) => ({
    default: m.AdminSettingsPage,
  })),
);

function withRouteLoader(node: ReactNode, variant: PageLoaderVariant, label: string) {
  return (
    <Suspense fallback={<PageLoader variant={variant} label={label} />}>
      {node}
    </Suspense>
  );
}

export function ProtectedRoute() {
  const status = useAuthStore((s) => s.status);
  const location = useLocation();

  if (status === 'initializing') {
    return <FullScreenLoader />;
  }

  if (status !== 'authenticated') {
    const redirect = encodeURIComponent(`${location.pathname}${location.search}`);
    return <Navigate to={`/login?redirect=${redirect}`} replace />;
  }

  return <Outlet />;
}

export function PublicOnlyRoute() {
  const status = useAuthStore((s) => s.status);

  if (status === 'initializing') {
    return <FullScreenLoader />;
  }

  if (status === 'authenticated') {
    return <Navigate to="/dashboard" replace />;
  }

  return <Outlet />;
}

export function AdminRoute() {
  const status = useAuthStore((s) => s.status);
  const user = useAuthStore((s) => s.user);
  const location = useLocation();

  if (status === 'initializing') {
    return <FullScreenLoader />;
  }

  if (status !== 'authenticated') {
    const redirect = encodeURIComponent(`${location.pathname}${location.search}`);
    return <Navigate to={`/login?redirect=${redirect}`} replace />;
  }

  if (!hasPlatformAdminAccess(user)) {
    return <Navigate to="/dashboard" replace />;
  }

  return <Outlet />;
}

function AdminPermissionGuard({
  permissions,
  children,
}: {
  permissions: readonly string[];
  children: ReactNode;
}) {
  const user = useAuthStore((s) => s.user);
  const owned = user?.permissions ?? [];
  const allowed =
    owned.length > 0
      ? hasAnyPlatformPermission(user, permissions)
      : user?.platform_role === 'OWNER' ||
        (user?.platform_role === 'ADMIN' &&
          !permissions.includes('audit.read') &&
          !permissions.includes('platform.settings.manage'));

  if (!allowed) {
    return <Navigate to="/admin" replace />;
  }
  return <>{children}</>;
}

/**
 * Centralized application route map connecting Authentication, Onboarding,
 * and lazy-loaded workspace screens with layout-matched Suspense loaders.
 */
export function AppRouter() {
  return (
    <Routes>
      {/* Public / Auth Flows */}
      <Route element={<PublicOnlyRoute />}>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
      </Route>
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />

      {/* Protected Workspace Flows */}
      <Route element={<ProtectedRoute />}>
        <Route
          path="/onboarding"
          element={withRouteLoader(<OnboardingPage />, 'cards', 'Loading setup')}
        />
        <Route element={<AppLayout />}>
          <Route
            path="/dashboard"
            element={withRouteLoader(<DashboardPage />, 'dashboard', 'Loading overview')}
          />
          <Route
            path="/assistant"
            element={withRouteLoader(<AssistantPage />, 'assistant', 'Loading assistant')}
          />
          <Route
            path="/memory"
            element={withRouteLoader(<MemoryPage />, 'cards', 'Loading memory vault')}
          />
          <Route
            path="/knowledge"
            element={withRouteLoader(<KnowledgePage />, 'cards', 'Loading knowledge base')}
          />
          <Route
            path="/tasks"
            element={withRouteLoader(<TasksPage />, 'list', 'Loading tasks')}
          />
          <Route
            path="/workflows"
            element={withRouteLoader(<WorkflowsPage />, 'workflows', 'Loading workflows')}
          />
          <Route
            path="/tools"
            element={withRouteLoader(<ToolsPage />, 'cards', 'Loading AI tools')}
          />
          <Route
            path="/integrations"
            element={withRouteLoader(<IntegrationsPage />, 'cards', 'Loading integrations')}
          />
          <Route
            path="/integrations/github"
            element={withRouteLoader(
              <GitHubIntegrationDetails />,
              'detail',
              'Loading GitHub MCP',
            )}
          />
          <Route
            path="/voice"
            element={withRouteLoader(<VoicePage />, 'cards', 'Loading voice studio')}
          />
          <Route
            path="/analytics"
            element={withRouteLoader(<AnalyticsPage />, 'analytics', 'Loading analytics')}
          />
          <Route
            path="/notifications"
            element={withRouteLoader(<NotificationsPage />, 'list', 'Loading notifications')}
          />
          <Route
            path="/settings"
            element={withRouteLoader(<SettingsPage />, 'settings', 'Loading settings')}
          />
        </Route>
      </Route>

      {/* Platform Administration Routes (RBAC Protected) */}
      <Route element={<AdminRoute />}>
        <Route path="/admin" element={<AdminLayout />}>
          <Route
            index
            element={withRouteLoader(<AdminOverviewPage />, 'dashboard', 'Loading admin overview')}
          />
          <Route
            path="users"
            element={
              <AdminPermissionGuard permissions={['users.read']}>
                {withRouteLoader(<AdminUsersPage />, 'list', 'Loading users')}
              </AdminPermissionGuard>
            }
          />
          <Route
            path="users/:userId"
            element={
              <AdminPermissionGuard permissions={['users.read']}>
                {withRouteLoader(<AdminUserDetailsPage />, 'detail', 'Loading user record')}
              </AdminPermissionGuard>
            }
          />
          <Route
            path="roles"
            element={
              <AdminPermissionGuard permissions={['roles.read']}>
                {withRouteLoader(<AdminRolesPage />, 'cards', 'Loading roles')}
              </AdminPermissionGuard>
            }
          />
          <Route
            path="roles/new"
            element={
              <AdminPermissionGuard permissions={['roles.create']}>
                {withRouteLoader(<AdminRoleEditorPage />, 'detail', 'Loading role editor')}
              </AdminPermissionGuard>
            }
          />
          <Route
            path="roles/:roleId"
            element={
              <AdminPermissionGuard permissions={['roles.read']}>
                {withRouteLoader(<AdminRoleEditorPage />, 'detail', 'Loading role details')}
              </AdminPermissionGuard>
            }
          />
          <Route
            path="access"
            element={
              <AdminPermissionGuard permissions={['roles.read', 'permissions.read']}>
                {withRouteLoader(<AdminAccessControlPage />, 'list', 'Loading access matrix')}
              </AdminPermissionGuard>
            }
          />
          <Route
            path="audit-logs"
            element={
              <AdminPermissionGuard permissions={['audit.read']}>
                {withRouteLoader(<AdminAuditLogsPage />, 'list', 'Loading audit logs')}
              </AdminPermissionGuard>
            }
          />
          <Route
            path="analytics"
            element={
              <AdminPermissionGuard permissions={['analytics.read']}>
                {withRouteLoader(<AdminAnalyticsPage />, 'analytics', 'Loading platform analytics')}
              </AdminPermissionGuard>
            }
          />
          <Route
            path="settings"
            element={
              <AdminPermissionGuard permissions={['platform.settings.manage']}>
                {withRouteLoader(<AdminSettingsPage />, 'settings', 'Loading platform settings')}
              </AdminPermissionGuard>
            }
          />
        </Route>
      </Route>

      {/* Default & Fallback */}
      <Route path="/" element={<Navigate to="/dashboard" replace />} />
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  );
}
