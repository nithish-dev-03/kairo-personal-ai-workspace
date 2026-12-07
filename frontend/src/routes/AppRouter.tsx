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

      {/* Default & Fallback */}
      <Route path="/" element={<Navigate to="/dashboard" replace />} />
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  );
}
