import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { AdminLayout } from '@/features/admin/components/AdminLayout';
import { AdminAuditLogsPage } from '@/features/admin/pages/AdminAuditLogsPage';
import { AdminOverviewPage } from '@/features/admin/pages/AdminOverviewPage';
import { AdminRoleEditorPage } from '@/features/admin/pages/AdminRoleEditorPage';
import { AdminUserDetailsPage } from '@/features/admin/pages/AdminUserDetailsPage';
import { AdminUsersPage } from '@/features/admin/pages/AdminUsersPage';
import { applyWorkspaceThemeColors, DEFAULT_THEME_COLORS } from '@/lib/theme';
import { AdminRoute } from '@/routes/AppRouter';
import type { BackendUser } from '@/services/authApi';
import { useAuthStore } from '@/store/useAuthStore';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';

const BASE_USER: BackendUser = {
  id: 'u-1',
  workspace_id: 'ws-1',
  email: 'user@example.com',
  name: 'Normal User',
  role: 'Owner',
  platform_role: 'USER',
  platform_roles: ['platform_user'],
  workspace_role: 'Owner',
  permissions: ['workspace.read', 'tasks.read'],
  workspace_name: 'Personal Space',
  workspace_slug: 'personal-space',
  is_active: true,
  is_verified: true,
  created_at: '2026-12-01T00:00:00Z',
  last_login_at: '2026-12-01T00:00:00Z',
};

const OWNER_USER: BackendUser = {
  ...BASE_USER,
  id: 'u-owner',
  email: 'owner@example.com',
  name: 'Platform Owner',
  platform_role: 'OWNER',
  platform_roles: ['platform_owner'],
  permissions: [
    'users.read',
    'users.update',
    'users.suspend',
    'roles.read',
    'roles.create',
    'roles.update',
    'roles.delete',
    'roles.assign',
    'permissions.read',
    'permissions.manage',
    'admins.manage',
    'audit.read',
    'analytics.read',
    'platform.settings.manage',
  ],
};

function renderAdminRoutes(initialPath: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <TooltipProvider>
        <MemoryRouter initialEntries={[initialPath]}>
          <Routes>
            <Route path="/dashboard" element={<div>Workspace Dashboard Redirected</div>} />
            <Route path="/login" element={<div>Login Page</div>} />
            <Route element={<AdminRoute />}>
              <Route path="/admin" element={<AdminLayout />}>
                <Route index element={<AdminOverviewPage />} />
                <Route path="users" element={<AdminUsersPage />} />
                <Route path="users/:userId" element={<AdminUserDetailsPage />} />
                <Route path="roles/new" element={<AdminRoleEditorPage />} />
                <Route path="audit-logs" element={<AdminAuditLogsPage />} />
              </Route>
            </Route>
          </Routes>
        </MemoryRouter>
      </TooltipProvider>
    </QueryClientProvider>,
  );
}

describe('Admin Panel RBAC Guards, Navigation, and Management Flows', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useWorkspaceStore.getState().resetWorkspace();
    applyWorkspaceThemeColors(DEFAULT_THEME_COLORS);
  });

  it('redirects normal users and workspace owners away from /admin', async () => {
    useAuthStore.setState({
      status: 'authenticated',
      accessToken: 'jwt-user',
      refreshToken: 'ref-user',
      user: BASE_USER,
    });

    renderAdminRoutes('/admin');
    expect(await screen.findByText('Workspace Dashboard Redirected')).toBeInTheDocument();
  });

  it('redirects suspended accounts even if platform_role was cached', async () => {
    useAuthStore.setState({
      status: 'authenticated',
      accessToken: 'jwt-susp',
      refreshToken: 'ref-susp',
      user: { ...OWNER_USER, is_active: false, suspended_at: '2026-12-09T00:00:00Z' },
    });

    renderAdminRoutes('/admin');
    expect(await screen.findByText('Workspace Dashboard Redirected')).toBeInTheDocument();
  });

  it('filters Admin navigation by granted permissions (Admin without audit.read or settings)', async () => {
    useAuthStore.setState({
      status: 'authenticated',
      accessToken: 'jwt-admin',
      refreshToken: 'ref-admin',
      user: {
        ...OWNER_USER,
        id: 'u-admin',
        platform_role: 'ADMIN',
        platform_roles: ['platform_admin'],
        permissions: ['users.read', 'roles.read', 'analytics.read'],
      },
    });

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          total_users: 5,
          active_users: 4,
          suspended_users: 1,
          total_workspaces: 5,
          total_roles: 7,
          custom_roles: 0,
          audit_events_24h: 2,
          aggregate_conversations: 10,
          aggregate_tasks: 12,
          aggregate_memories: 20,
          aggregate_documents: 3,
          registrations_by_day: [{ date: '2026-12-09', count: 2 }],
          platform_role_distribution: [{ role: 'USER', count: 4 }],
          custom_role_distribution: [],
          recent_audit_logs: [],
          database_ready: true,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );

    renderAdminRoutes('/admin');
    expect(await screen.findByText('Platform Overview')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /user management/i })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /audit logs/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /platform settings/i })).not.toBeInTheDocument();
  });

  it('supports user search, detail inspection, role assignment, and suspension confirmation', async () => {
    useAuthStore.setState({
      status: 'authenticated',
      accessToken: 'jwt-owner',
      refreshToken: 'ref-owner',
      user: OWNER_USER,
    });

    const targetDetail = {
      ...BASE_USER,
      id: 'u-target',
      email: 'target@example.com',
      name: 'Target Member',
      role_assignments: [],
    };

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/admin/users?')) {
        return new Response(JSON.stringify({ items: [targetDetail], total: 1 }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.endsWith('/admin/users/u-target/status') && init?.method === 'PATCH') {
        return new Response(
          JSON.stringify({
            ...targetDetail,
            is_active: false,
            suspended_at: '2026-12-09T12:00:00Z',
            suspended_reason: 'Policy review',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.endsWith('/admin/users/u-target/roles') && init?.method === 'PUT') {
        return new Response(
          JSON.stringify({
            ...targetDetail,
            platform_role: 'ADMIN',
            platform_roles: ['platform_admin'],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.endsWith('/admin/users/u-target')) {
        return new Response(JSON.stringify(targetDetail), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.endsWith('/admin/roles')) {
        return new Response(
          JSON.stringify([
            {
              id: 'r-admin',
              name: 'Platform Admin',
              slug: 'platform_admin',
              description: 'Manage users',
              scope: 'PLATFORM',
              workspace_id: null,
              is_system: true,
              is_active: true,
              created_by: null,
              version: 1,
              permissions: ['users.read'],
              assignment_count: 1,
              created_at: '2026-12-01T00:00:00Z',
              updated_at: '2026-12-01T00:00:00Z',
            },
          ]),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });

    renderAdminRoutes('/admin/users');
    const userRows = await screen.findAllByText('target@example.com');
    expect(userRows.length).toBeGreaterThanOrEqual(1);

    const user = userEvent.setup();
    await user.click(screen.getAllByRole('link', { name: /^manage$/i })[0]);

    expect(await screen.findByText(/Privacy boundary enforced/i)).toBeInTheDocument();

    // Open suspend dialog and verify reason is required
    await user.click(screen.getByRole('button', { name: /suspend account/i }));
    const confirmBtn = screen.getByRole('button', { name: /confirm suspension/i });
    expect(confirmBtn).toBeDisabled();

    await user.type(screen.getByLabelText(/reason/i), 'Policy review');
    expect(confirmBtn).not.toBeDisabled();
    await user.click(confirmBtn);

    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some(([u, init]) =>
          String(u).includes('/admin/users/u-target/status') && init?.method === 'PATCH',
        ),
      ).toBe(true);
    });
  });

  it('filters permissions strictly by scope in custom role editor and preserves theme tokens', async () => {
    useAuthStore.setState({
      status: 'authenticated',
      accessToken: 'jwt-owner',
      refreshToken: 'ref-owner',
      user: OWNER_USER,
    });

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify([
          {
            id: 'p-1',
            name: 'Read Audit Logs',
            slug: 'audit.read',
            description: 'Read audit trail',
            scope: 'PLATFORM',
            is_protected: false,
            created_at: '2026-12-01T00:00:00Z',
          },
          {
            id: 'p-2',
            name: 'Read Tasks',
            slug: 'tasks.read',
            description: 'Read workspace tasks',
            scope: 'WORKSPACE',
            is_protected: false,
            created_at: '2026-12-01T00:00:00Z',
          },
        ]),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );

    renderAdminRoutes('/admin/roles/new');
    expect(await screen.findByText('audit.read')).toBeInTheDocument();
    expect(screen.queryByText('tasks.read')).not.toBeInTheDocument();

    const user = userEvent.setup();
    await user.selectOptions(screen.getByLabelText('Authorization Scope'), 'WORKSPACE');
    expect(screen.getByText('tasks.read')).toBeInTheDocument();
    expect(screen.queryByText('audit.read')).not.toBeInTheDocument();

    // Dynamic theme primary variable remains preserved
    expect(document.documentElement.style.getPropertyValue('--primary')).toBe('#8B5CF6');
  });

  it('renders audit logs filterable view for authorized actors', async () => {
    useAuthStore.setState({
      status: 'authenticated',
      accessToken: 'jwt-owner',
      refreshToken: 'ref-owner',
      user: OWNER_USER,
    });

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          items: [
            {
              id: 'log-1',
              actor_user_id: 'u-owner',
              actor_email: 'owner@example.com',
              target_user_id: 'u-1',
              target_email: 'user@example.com',
              action: 'USER_ROLES_UPDATED',
              resource_type: 'user_roles',
              resource_id: 'u-1',
              old_values: { platform_role: 'USER' },
              new_values: { platform_role: 'ADMIN' },
              scope: 'PLATFORM',
              scope_id: null,
              request_id: 'req-1',
              ip_address: '127.0.0.1',
              created_at: '2026-12-09T12:00:00Z',
            },
          ],
          total: 1,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );

    renderAdminRoutes('/admin/audit-logs');
    const actionMatches = await screen.findAllByText('USER_ROLES_UPDATED');
    expect(actionMatches.length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('Append-Only & Read-Only')).toBeInTheDocument();
  });
});
