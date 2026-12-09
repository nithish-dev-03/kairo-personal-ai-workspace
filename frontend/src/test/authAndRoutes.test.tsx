import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { AppRouter } from '@/routes/AppRouter';
import { apiRequest } from '@/services/apiClient';
import { useAuthStore } from '@/store/useAuthStore';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';

const MOCK_USER = {
  id: 'user-1',
  workspace_id: 'ws-1',
  email: 'alex@example.com',
  name: 'Alex Mercer',
  role: 'Member' as const,
  workspace_name: "Alex's Workspace",
  workspace_slug: 'alex-space',
  is_active: true,
  is_verified: true,
  created_at: '2026-12-01T00:00:00Z',
  last_login_at: '2026-12-01T00:00:00Z',
};

function renderAtRoute(initialPath: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <TooltipProvider>
        <MemoryRouter initialEntries={[initialPath]}>
          <AppRouter />
        </MemoryRouter>
      </TooltipProvider>
    </QueryClientProvider>,
  );
}

describe('Auth, Protected Routes, Token Refresh & Logout', () => {
  beforeEach(() => {
    useAuthStore.setState({
      status: 'unauthenticated',
      accessToken: null,
      refreshToken: null,
      user: null,
      lastError: null,
    });
    useWorkspaceStore.getState().resetWorkspace();
  });

  it('redirects unauthenticated users from protected routes to login', async () => {
    renderAtRoute('/settings');
    expect(await screen.findByText('Welcome back')).toBeInTheDocument();
  });

  it('signs in with real backend credentials and shows error on failure', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: {
              code: 'INVALID_CREDENTIALS',
              message: 'Invalid email or password',
              request_id: 'req-1',
            },
          }),
          {
            status: 401,
            headers: { 'content-type': 'application/json' },
          },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            access_token: 'access-jwt-1',
            refresh_token: 'refresh-tok-1',
            token_type: 'bearer',
            expires_in: 900,
            user: MOCK_USER,
          }),
          {
            status: 200,
            headers: { 'content-type': 'application/json' },
          },
        ),
      );

    const user = userEvent.setup();
    renderAtRoute('/login');

    const emailInput = screen.getByLabelText(/work email/i);
    const passwordInput = screen.getByLabelText(/^password$/i);
    await user.type(emailInput, 'alex@example.com');
    await user.type(passwordInput, 'WrongPass123!');
    await user.click(screen.getByRole('button', { name: /sign in to workspace/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password');

    await user.clear(passwordInput);
    await user.type(passwordInput, 'CorrectPass123!');
    await user.click(screen.getByRole('button', { name: /sign in to workspace/i }));

    await waitFor(() => {
      expect(useAuthStore.getState().status).toBe('authenticated');
    });
    expect(useAuthStore.getState().accessToken).toBe('access-jwt-1');
    expect(window.localStorage.length).toBe(0);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('automatically refreshes an expired access token once on 401 and retries', async () => {
    useAuthStore.setState({
      status: 'authenticated',
      accessToken: 'expired-access',
      refreshToken: 'refresh-1',
      user: MOCK_USER,
    });

    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: { code: 'INVALID_TOKEN', message: 'Expired', request_id: 'r1' },
          }),
          { status: 401, headers: { 'content-type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            access_token: 'fresh-access-2',
            refresh_token: 'refresh-2',
            token_type: 'bearer',
            expires_in: 900,
            user: MOCK_USER,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ items: [], total: 0 }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      );

    const data = await apiRequest<{ items: unknown[]; total: number }>('/tasks');
    expect(data.total).toBe(0);
    expect(useAuthStore.getState().accessToken).toBe('fresh-access-2');
    expect(useAuthStore.getState().refreshToken).toBe('refresh-2');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('logs out, revokes refresh token, and resets auth state', async () => {
    useAuthStore.setState({
      status: 'authenticated',
      accessToken: 'access-jwt',
      refreshToken: 'refresh-jwt',
      user: MOCK_USER,
    });

    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(null, { status: 204 }));

    await useAuthStore.getState().logout();

    expect(useAuthStore.getState().status).toBe('unauthenticated');
    expect(useAuthStore.getState().accessToken).toBeNull();
    expect(useAuthStore.getState().user).toBeNull();
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/auth/logout'),
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('registers directly into onboarding without email verification', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          access_token: 'reg-access-jwt',
          refresh_token: 'reg-refresh-tok',
          token_type: 'bearer',
          expires_in: 900,
          user: MOCK_USER,
        }),
        { status: 201, headers: { 'content-type': 'application/json' } },
      ),
    );

    const user = userEvent.setup();
    renderAtRoute('/register');

    await user.type(screen.getByLabelText(/full name/i), 'Alex Mercer');
    await user.type(screen.getByLabelText(/work email/i), 'alex@example.com');
    await user.type(screen.getByLabelText(/master password/i), 'StrongPass123!');
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: /create workspace/i }));

    await waitFor(() => {
      expect(useAuthStore.getState().status).toBe('authenticated');
    });
    expect(await screen.findByText(/kairo setup/i)).toBeInTheDocument();
  });
});
