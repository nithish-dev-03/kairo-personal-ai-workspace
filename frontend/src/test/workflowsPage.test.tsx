import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { WorkflowsPage } from '@/features/workflows/WorkflowsPage';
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

const STARTER_WORKFLOW = {
  id: 'wf-1',
  name: 'Research & Memory Briefing',
  description: 'Combines personal memories and web search.',
  model: 'gemini-2.5-flash',
  enabled: true,
  last_run_status: null,
  last_run_at: null,
  created_at: '2026-12-03T00:00:00Z',
  updated_at: '2026-12-03T00:00:00Z',
  nodes: [
    {
      id: 'n-trigger',
      kind: 'trigger',
      title: 'Workflow Input Prompt',
      subtitle: 'Starts when executed',
      position: { x: 40, y: 120 },
      config: {},
    },
    {
      id: 'n-approval',
      kind: 'approval',
      title: 'Human Review Gate',
      subtitle: 'Pause for confirmation',
      position: { x: 320, y: 120 },
      config: { approval_prompt: 'Approve briefing draft before publishing?' },
    },
    {
      id: 'n-output',
      kind: 'output',
      title: 'Workspace Deliverable',
      subtitle: 'Final output',
      position: { x: 600, y: 120 },
      config: { notify: true },
    },
  ],
  edges: [
    { id: 'e1', source: 'n-trigger', target: 'n-approval', animated: true },
    { id: 'e2', source: 'n-approval', target: 'n-output', animated: true },
  ],
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('WorkflowsPage builder & execution engine UI', () => {
  beforeEach(() => {
    useAuthStore.setState({
      status: 'authenticated',
      accessToken: 'jwt-1',
      refreshToken: 'ref-1',
      user: MOCK_USER,
    });
    useWorkspaceStore.setState({
      workspaceBootstrapped: true,
      provider: {
        id: 'gemini',
        name: 'Google Gemini',
        description: 'Live provider',
        maskedKey: 'AIza...7890',
        selectedModel: 'gemini-2.5-flash',
        status: 'connected',
        lastValidatedAt: '2026-12-03T00:00:00Z',
      },
      availableModels: [
        {
          id: 'gemini-2.5-flash',
          name: 'Gemini 2.5 Flash',
          description: 'Fast',
          contextWindow: '1M',
          latencyTier: 'Fast',
        },
      ],
      workspaceTools: [
        {
          id: 'web_search',
          name: 'Web Search',
          description: 'Search web',
          category: 'web',
          enabled: true,
          parametersSchema: {},
          config: {},
        },
      ],
      toolsLoaded: true,
    });
  });

  it('loads starter workflows, adds a node and saves, runs into approval gate, and resumes on approve', async () => {
    let currentWorkflow = structuredClone(STARTER_WORKFLOW);
    const runsHistory: unknown[] = [];

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method ?? 'GET').toUpperCase();

      if (url.endsWith('/workflows') && method === 'GET') {
        return jsonResponse({ items: [currentWorkflow], total: 1 });
      }
      if (url.includes('/tools') && method === 'GET') {
        return jsonResponse([
          {
            id: 'web_search',
            name: 'Web Search',
            description: 'Search',
            category: 'web',
            enabled: true,
            parameters_schema: {},
            config: {},
          },
        ]);
      }
      if (url.endsWith(`/workflows/${currentWorkflow.id}/runs`) && method === 'GET') {
        return jsonResponse(runsHistory);
      }
      if (url.endsWith(`/workflows/${currentWorkflow.id}`) && method === 'PATCH') {
        const body = JSON.parse(String(init?.body ?? '{}'));
        currentWorkflow = { ...currentWorkflow, ...body };
        return jsonResponse(currentWorkflow);
      }
      if (url.endsWith(`/workflows/${currentWorkflow.id}/run`) && method === 'POST') {
        const pausedRun = {
          id: 'run-1',
          workflow_id: currentWorkflow.id,
          status: 'waiting_approval',
          input_text: 'Draft FastAPI rollout notes',
          output_text: '### Review Draft\n\n* **Status:** Draft briefing ready for review.',
          model: 'gemini-2.5-flash',
          node_states: {
            'n-trigger': { kind: 'trigger', status: 'completed', duration_ms: 2 },
            'n-approval': {
              kind: 'approval',
              status: 'waiting_approval',
              output: 'Approve briefing draft before publishing?',
              duration_ms: 1,
            },
          },
          logs: [
            {
              id: 'l1',
              timestamp: '2026-12-03T08:00:00Z',
              node_code: 'Workflow Input Prompt',
              message: 'Triggered with prompt: Draft FastAPI rollout notes',
              level: 'info',
            },
            {
              id: 'l2',
              timestamp: '2026-12-03T08:00:01Z',
              node_code: 'Human Review Gate',
              message: 'Paused at human approval gate awaiting review.',
              level: 'warning',
            },
          ],
          citations: [],
          tool_calls: [
            {
              id: 'tc-1',
              tool_name: 'web_search',
              arguments_summary: 'query="FastAPI rollout"',
              duration_ms: 42,
            },
          ],
          pending_node_id: 'n-approval',
          duration_ms: 45,
          started_at: '2026-12-03T08:00:00Z',
          completed_at: null,
        };
        runsHistory.unshift(pausedRun);
        return jsonResponse(pausedRun);
      }
      if (url.endsWith(`/workflows/${currentWorkflow.id}/runs/run-1/approve`) && method === 'POST') {
        const completedRun = {
          ...(runsHistory[0] as Record<string, unknown>),
          status: 'completed',
          pending_node_id: null,
          output_text: 'Approved briefing published cleanly.',
          completed_at: '2026-12-03T08:00:05Z',
        };
        runsHistory[0] = completedRun;
        return jsonResponse(completedRun);
      }
      return jsonResponse({}, 404);
    });

    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <WorkflowsPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('Research & Memory Briefing')).toBeInTheDocument();
    });

    // Add a Tool step node via the palette and save
    await user.click(screen.getByRole('button', { name: '+ Tool' }));
    const saveBtn = screen.getByRole('button', { name: /save changes/i });
    await user.click(saveBtn);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /^saved$/i })).toBeInTheDocument();
    });

    // Execute workflow prompt -> hits Human Approval Gate pause
    const promptBox = screen.getByLabelText('Workflow input prompt');
    await user.type(promptBox, 'Draft FastAPI rollout notes');
    await user.click(screen.getByRole('button', { name: /run workflow/i }));

    await waitFor(() => {
      expect(screen.getByText('Paused at Human Approval Gate')).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Review Draft' })).toBeInTheDocument();
      expect(screen.getByText('Status:')).toBeInTheDocument();
      expect(screen.getByText('web_search')).toBeInTheDocument();
    });

    // Approve & resume to completion
    await user.click(screen.getByRole('button', { name: /approve & resume/i }));

    await waitFor(() => {
      expect(screen.getByText('Approved briefing published cleanly.')).toBeInTheDocument();
    });

    expect(fetchSpy).toHaveBeenCalled();
  }, 15_000);
});
