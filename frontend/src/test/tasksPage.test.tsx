import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { TasksPage } from '@/features/tasks/TasksPage';
import type { BackendTask } from '@/services/tasksApi';
import { useAuthStore } from '@/store/useAuthStore';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';

function localIso(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function createTasksFetchMock(initialTasks: BackendTask[]) {
  let dbTasks = [...initialTasks];
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    const method = init?.method ?? 'GET';

    if (url.includes('/tasks?') && method === 'GET') {
      return new Response(JSON.stringify({ items: dbTasks, total: dbTasks.length }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }

    if (url.endsWith('/tasks') && method === 'POST') {
      const body = JSON.parse(String(init?.body)) as Partial<BackendTask>;
      const created: BackendTask = {
        id: `t-${dbTasks.length + 1}`,
        title: body.title ?? 'Untitled',
        description: body.description ?? null,
        status: body.status ?? 'today',
        priority: body.priority ?? 'medium',
        due_date: body.due_date ?? null,
        due_time_label: body.due_time_label ?? null,
        reminder: body.reminder ?? null,
        tags: body.tags ?? [],
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      dbTasks = [created, ...dbTasks];
      return new Response(JSON.stringify(created), {
        status: 201,
        headers: { 'content-type': 'application/json' },
      });
    }

    if (url.includes('/tasks/') && method === 'PATCH') {
      const id = url.split('/').pop()!;
      const patch = JSON.parse(String(init?.body)) as Partial<BackendTask>;
      dbTasks = dbTasks.map((t) =>
        t.id === id ? { ...t, ...patch, updated_at: new Date().toISOString() } : t,
      );
      const updated = dbTasks.find((t) => t.id === id)!;
      return new Response(JSON.stringify(updated), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }

    if (url.includes('/tasks/') && method === 'DELETE') {
      const id = url.split('/').pop()!;
      dbTasks = dbTasks.filter((t) => t.id !== id);
      return new Response(null, { status: 204 });
    }

    return new Response('{}', { status: 200 });
  });
}

describe('TasksPage List, Kanban & Dynamic Calendar', () => {
  beforeEach(() => {
    useWorkspaceStore.getState().resetWorkspace();
    useAuthStore.setState({
      status: 'authenticated',
      accessToken: 'jwt-tasks',
      refreshToken: 'ref-tasks',
      user: {
        id: 'u-1',
        workspace_id: 'ws-1',
        email: 'alex@example.com',
        name: 'Alex Mercer',
        role: 'Owner',
        workspace_name: 'Alex Workspace',
        workspace_slug: 'alex-ws',
        is_active: true,
        is_verified: true,
        created_at: '2026-12-01T00:00:00Z',
        last_login_at: '2026-12-01T00:00:00Z',
      },
    });
  });

  it('loads tasks, clears optional notes/reminder on edit, toggles completion, and deletes tasks', async () => {
    const user = userEvent.setup();
    const todayIso = localIso(new Date());
    const fetchMock = createTasksFetchMock([
      {
        id: 't-1',
        title: 'Ship RAG calibration',
        description: 'Verify cosine threshold',
        status: 'today',
        priority: 'high',
        due_date: todayIso,
        due_time_label: todayIso,
        reminder: '10:30',
        tags: ['rag'],
        created_at: '2026-12-02T05:00:00Z',
        updated_at: '2026-12-02T05:00:00Z',
      },
    ]);

    render(
      <TooltipProvider>
        <MemoryRouter>
          <TasksPage />
        </MemoryRouter>
      </TooltipProvider>,
    );

    expect(await screen.findByText('Ship RAG calibration')).toBeInTheDocument();

    // Edit existing task and clear optional notes/reminder (must send null)
    await user.click(screen.getByRole('button', { name: 'Edit Ship RAG calibration' }));
    await user.clear(screen.getByLabelText('Notes (optional)'));
    await user.clear(screen.getByLabelText('Reminder Time'));
    await user.click(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining('/tasks/t-1'),
        expect.objectContaining({
          method: 'PATCH',
          body: expect.stringContaining('"description":null'),
        }),
      );
    });

    await user.click(screen.getByRole('button', { name: 'Toggle Ship RAG calibration' }));
    await waitFor(() => {
      expect(useWorkspaceStore.getState().tasks[0]?.status).toBe('completed');
    });

    await user.click(screen.getByRole('button', { name: 'Delete Ship RAG calibration' }));
    await user.click(screen.getByRole('button', { name: 'Delete Task' }));
    await waitFor(() => {
      expect(screen.queryByText('Ship RAG calibration')).not.toBeInTheDocument();
    });
  }, 15_000);

  it('supports Kanban stage moves and dynamic current-month Calendar navigation & creation', async () => {
    const user = userEvent.setup();
    const today = new Date();
    const todayIso = localIso(today);
    const currentMonthLabel = new Date(today.getFullYear(), today.getMonth(), 1).toLocaleDateString(
      'en-US',
      { month: 'long', year: 'numeric' },
    );
    const nextMonthLabel = new Date(today.getFullYear(), today.getMonth() + 1, 1).toLocaleDateString(
      'en-US',
      { month: 'long', year: 'numeric' },
    );

    createTasksFetchMock([
      {
        id: 't-1',
        title: 'Ship RAG calibration',
        description: null,
        status: 'today',
        priority: 'high',
        due_date: todayIso,
        due_time_label: todayIso,
        reminder: null,
        tags: ['rag'],
        created_at: '2026-12-02T05:00:00Z',
        updated_at: '2026-12-02T05:00:00Z',
      },
    ]);

    render(
      <TooltipProvider>
        <MemoryRouter>
          <TasksPage />
        </MemoryRouter>
      </TooltipProvider>,
    );

    expect(await screen.findByText('Ship RAG calibration')).toBeInTheDocument();

    // Kanban stage move
    await user.click(screen.getByRole('tab', { name: /kanban/i }));
    await user.selectOptions(screen.getByLabelText('Move Ship RAG calibration'), 'in_progress');
    await waitFor(() => {
      expect(useWorkspaceStore.getState().tasks[0]?.status).toBe('in_progress');
    });

    // Dynamic Calendar view
    await user.click(screen.getByRole('tab', { name: /calendar/i }));
    expect(screen.getByText(currentMonthLabel)).toBeInTheDocument();
    expect(screen.getByText('TODAY')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Next month' }));
    expect(screen.getByText(nextMonthLabel)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Today' }));
    expect(screen.getByText(currentMonthLabel)).toBeInTheDocument();

    // Schedule directly from today's cell '+' button
    await user.click(screen.getByRole('button', { name: `Add task for ${todayIso}` }));
    expect(screen.getByLabelText('Due Date')).toHaveValue(todayIso);
    await user.type(screen.getByLabelText('Title'), 'Scheduled from calendar');
    await user.click(screen.getByRole('button', { name: 'Create Task' }));

    expect(await screen.findByText('Scheduled from calendar')).toBeInTheDocument();
  }, 15_000);
});

