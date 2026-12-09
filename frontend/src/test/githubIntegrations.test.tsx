import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { AssistantPage } from '@/features/assistant/AssistantPage';
import { GitHubIntegrationDetails } from '@/features/integrations/GitHubIntegrationDetails';
import { IntegrationsPage } from '@/features/integrations/IntegrationsPage';
import { useAssistantStore } from '@/store/useAssistantStore';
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

const BUILT_IN = [
  {
    id: 'gemini',
    name: 'Google Gemini API',
    description: 'Fernet-encrypted Gemini credential.',
    category: 'AI Models',
    status: 'connected',
    detail: 'gemini-2.5-flash',
  },
  {
    id: 'pgvector-rag',
    name: 'pgvector Knowledge RAG',
    description: 'Vector knowledge search.',
    category: 'Knowledge',
    status: 'active',
    detail: '2 workspace document(s) indexed',
  },
  {
    id: 'scoped-memory',
    name: 'Scoped Memory Store',
    description: 'User memories.',
    category: 'Memory',
    status: 'active',
    detail: '4 memory record(s) stored',
  },
];

const UNCONNECTED_GITHUB = {
  id: null,
  provider: 'github' as const,
  server_name: 'Official GitHub MCP',
  server_endpoint: 'https://api.githubcopilot.com/mcp/',
  transport: 'streamable_http',
  connection_status: 'not_connected' as const,
  authentication_type: null,
  account_identifier: '',
  account_display_name: '',
  account_avatar_url: null,
  readonly_mode: true,
  oauth_configured: false,
  available_tools_count: 0,
  enabled_tools_count: 0,
  last_error: null,
  last_connected_at: null,
  last_verified_at: null,
};

const CONNECTED_DETAIL = {
  integration: {
    ...UNCONNECTED_GITHUB,
    id: 'gh-1',
    connection_status: 'connected' as const,
    authentication_type: 'pat',
    account_identifier: 'octo-alice',
    account_display_name: 'Alice Octocat',
    available_tools_count: 2,
    enabled_tools_count: 1,
    last_verified_at: '2026-12-03T10:00:00Z',
  },
  tools: [
    {
      id: 't-read',
      integration_id: 'gh-1',
      tool_name: 'search_repositories',
      gemini_tool_name: 'github__search_repositories',
      description: 'Search public and private repositories.',
      input_schema: { type: 'object', properties: { query: { type: 'string' } } },
      category: 'Repositories',
      enabled: true,
      permission: 'read' as const,
      is_readonly: true,
      requires_confirmation: false,
      annotations: { readOnlyHint: true },
      discovered_at: '2026-12-03T10:00:00Z',
    },
    {
      id: 't-write',
      integration_id: 'gh-1',
      tool_name: 'create_issue',
      gemini_tool_name: 'github__create_issue',
      description: 'Create an issue in a repository.',
      input_schema: { type: 'object', properties: { title: { type: 'string' } } },
      category: 'Issues',
      enabled: false,
      permission: 'write' as const,
      is_readonly: false,
      requires_confirmation: true,
      annotations: { readOnlyHint: false },
      discovered_at: '2026-12-03T10:00:00Z',
    },
  ],
  activity: [
    {
      id: 'act-1',
      tool_name: 'search_repositories',
      permission: 'read' as const,
      status: 'success' as const,
      summary: 'Completed GitHub read tool in 45ms.',
      duration_ms: 45,
      created_at: '2026-12-03T10:05:00Z',
    },
  ],
  permissions_summary: {
    access_level: 'read_only' as const,
    readonly_mode: true,
    read_tools_enabled: 1,
    write_tools_enabled: 0,
    admin_tools_enabled: 0,
  },
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('GitHub MCP Integrations UI & Assistant Confirmation', () => {
  beforeEach(() => {
    useAuthStore.setState({
      status: 'authenticated',
      accessToken: 'jwt-1',
      refreshToken: 'ref-1',
      user: MOCK_USER,
    });
    useWorkspaceStore.setState({
      workspaceBootstrapped: true,
      integrationsOverview: null,
      githubDetail: null,
      integrationsLoaded: false,
      integrationsLoading: false,
      integrationsError: null,
      provider: {
        id: 'gemini',
        name: 'Google Gemini',
        description: 'Live Gemini',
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
      workspaceTools: [],
      toolsLoaded: true,
    });
  });

  it('connects GitHub via PAT wizard with error recovery and disconnects with confirmation', async () => {
    let connected = false;
    let rejectNext = true;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method ?? 'GET').toUpperCase();

      if (url.endsWith('/integrations') && method === 'GET') {
        return jsonResponse({
          built_in: BUILT_IN,
          github: connected ? CONNECTED_DETAIL.integration : UNCONNECTED_GITHUB,
          oauth_configured: false,
          mcp_endpoint: 'https://api.githubcopilot.com/mcp/',
        });
      }
      if (url.endsWith('/integrations/github/connect') && method === 'POST') {
        if (rejectNext) {
          rejectNext = false;
          return jsonResponse(
            { error: { code: 'GITHUB_INVALID_CREDENTIALS', message: 'Invalid GitHub PAT token' } },
            401,
          );
        }
        connected = true;
        return jsonResponse(CONNECTED_DETAIL);
      }
      if (url.endsWith('/integrations/github/disconnect') && method === 'POST') {
        connected = false;
        return jsonResponse(UNCONNECTED_GITHUB);
      }
      return jsonResponse({}, 404);
    });

    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <IntegrationsPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('Google Gemini API')).toBeInTheDocument();
      expect(screen.getByText('Available Integrations')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /^configure$/i })).toBeInTheDocument();
    });

    // Open Connect GitHub dialog
    await user.click(screen.getAllByRole('button', { name: /connect github/i })[0]);
    expect(screen.getByText('https://api.githubcopilot.com/mcp/')).toBeInTheDocument();

    // Advance to Auth step
    await user.click(screen.getByRole('button', { name: /^continue$/i }));
    expect(screen.getByText(/oauth app is not configured/i)).toBeInTheDocument();

    const patInput = screen.getByLabelText('Fine-grained Personal Access Token');
    expect(patInput).toHaveAttribute('type', 'password');
    await user.click(screen.getByLabelText('Toggle token visibility'));
    expect(patInput).toHaveAttribute('type', 'text');

    await user.type(patInput, 'github_pat_TestToken123456789');
    await user.click(screen.getByRole('button', { name: /^connect$/i }));

    // Shows server failure message cleanly on 401
    await waitFor(() => {
      expect(screen.getByText(/invalid github pat token/i)).toBeInTheDocument();
    });

    // Retry succeeds -> shows connected summary
    await user.click(screen.getByRole('button', { name: /^connect$/i }));
    await waitFor(() => {
      expect(screen.getByText('Connected to GitHub MCP')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /^done$/i }));

    await waitFor(() => {
      expect(screen.getByText('Connected Services')).toBeInTheDocument();
      expect(screen.getByText('@octo-alice')).toBeInTheDocument();
    });

    // Confirmation dialog required before disconnect
    await user.click(screen.getByRole('button', { name: /disconnect/i }));
    await user.click(screen.getByRole('button', { name: /disconnect github/i }));

    await waitFor(() => {
      expect(screen.getByText('Available Integrations')).toBeInTheDocument();
    });
  }, 15_000);

  it('manages discovered GitHub tools, filters, permissions, and activity tabs', async () => {
    let currentDetail = structuredClone(CONNECTED_DETAIL);

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method ?? 'GET').toUpperCase();

      if (url.endsWith('/integrations') && method === 'GET') {
        return jsonResponse({
          built_in: BUILT_IN,
          github: currentDetail.integration,
          oauth_configured: false,
          mcp_endpoint: 'https://api.githubcopilot.com/mcp/',
        });
      }
      if (url.endsWith('/integrations/github') && method === 'GET') {
        return jsonResponse(currentDetail);
      }
      if (url.includes('/integrations/github/tools/') && method === 'PATCH') {
        const body = JSON.parse(String(init?.body ?? '{}'));
        currentDetail = {
          ...currentDetail,
          tools: currentDetail.tools.map((t) =>
            t.id === 't-read' ? { ...t, enabled: Boolean(body.enabled) } : t,
          ),
        };
        return jsonResponse(currentDetail.tools[0]);
      }
      return jsonResponse({}, 404);
    });

    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <GitHubIntegrationDetails />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('search_repositories')).toBeInTheDocument();
      expect(screen.getByText('create_issue')).toBeInTheDocument();
    });

    // Write tool switch is disabled while readonly_mode is true
    const writeToggle = screen.getByRole('switch', { name: 'Toggle create_issue' });
    expect(writeToggle).toBeDisabled();

    // Filter tools by search query
    await user.type(screen.getByPlaceholderText('Filter discovered GitHub tools...'), 'create_issue');
    expect(screen.queryByText('search_repositories')).not.toBeInTheDocument();
    expect(screen.getByText('create_issue')).toBeInTheDocument();

    // Switch to Permissions & Activity tabs
    await user.click(screen.getByRole('button', { name: /permissions/i }));
    expect(screen.getByText('Active Access Level')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /activity/i }));
    expect(screen.getByText('Completed GitHub read tool in 45ms.')).toBeInTheDocument();
  });

  it('renders write confirmation prompt in AssistantPage and submits approval token', async () => {
    const encoder = new TextEncoder();
    const sentPayloads: Record<string, unknown>[] = [];

    useWorkspaceStore.setState({
      githubDetail: {
        ...CONNECTED_DETAIL,
        integration: { ...CONNECTED_DETAIL.integration, readonly_mode: false },
      },
    });
    useAssistantStore.setState({
      conversations: [
        {
          id: 'conv-gh',
          sessionId: 'conv-gh',
          title: 'GitHub Chat',
          preview: '',
          tag: 'Gemini',
          group: 'Today',
          updatedAt: 'Now',
          tokenCount: 100,
          model: 'gemini-2.5-flash',
          messages: [],
        },
      ],
      activeConversationId: 'conv-gh',
      draftPrompt: 'Create a GitHub issue',
      isStreaming: false,
      isLoading: false,
    });

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.endsWith('/chat/stream')) {
        const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
        sentPayloads.push(body);
        const approvedTokens = body.approved_action_tokens as string[] | undefined;

        const sseChunks = approvedTokens?.length
          ? [
              `data: ${JSON.stringify({ type: 'delta', content: 'Issue #42 created.' })}\n\n`,
              `data: ${JSON.stringify({
                type: 'done',
                message_id: 'msg-2',
                content: 'Issue #42 created.',
                model: 'gemini-2.5-flash',
                usage: { input_tokens: 10, output_tokens: 5 },
                citations: [],
                tool_calls: [{ id: 'tc-2', tool_name: 'GitHub · create_issue', arguments_summary: 'owner', duration_ms: 40 }],
                pending_confirmations: [],
              })}\n\n`,
            ]
          : [
              `data: ${JSON.stringify({
                type: 'confirmation_required',
                confirmations: [
                  {
                    token: 'confirm-tok-1',
                    integration: 'github',
                    tool_name: 'create_issue',
                    display_name: 'Create Issue',
                    permission: 'write',
                    arguments: { owner: 'octocat', repo: 'hello-world', title: 'Bug' },
                    reason: 'Confirm before creating GitHub issue.',
                  },
                ],
              })}\n\n`,
              `data: ${JSON.stringify({
                type: 'done',
                message_id: 'msg-1',
                content: 'Please confirm creating this GitHub issue.',
                model: 'gemini-2.5-flash',
                usage: { input_tokens: 10, output_tokens: 8 },
                citations: [],
                tool_calls: [],
                pending_confirmations: [
                  {
                    token: 'confirm-tok-1',
                    integration: 'github',
                    tool_name: 'create_issue',
                    display_name: 'Create Issue',
                    permission: 'write',
                    arguments: { owner: 'octocat', repo: 'hello-world', title: 'Bug' },
                    reason: 'Confirm before creating GitHub issue.',
                  },
                ],
              })}\n\n`,
            ];

        return new Response(
          new ReadableStream({
            start(controller) {
              for (const chunk of sseChunks) controller.enqueue(encoder.encode(chunk));
              controller.close();
            },
          }),
          { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
        );
      }
      if (url.endsWith('/conversations/conv-gh')) {
        return jsonResponse({
          id: 'conv-gh',
          title: 'GitHub Chat',
          preview: '',
          model: 'gemini-2.5-flash',
          pinned: false,
          updated_at: '2026-12-03T10:00:00Z',
          messages: [
            {
              id: 'm-user',
              role: 'user',
              content: 'Create a GitHub issue',
              input_tokens: 5,
              output_tokens: 0,
              citations: [],
              created_at: '2026-12-03T10:00:00Z',
            },
            {
              id: 'msg-1',
              role: 'assistant',
              content: sentPayloads.length > 1 ? 'Issue #42 created.' : 'Please confirm creating this GitHub issue.',
              input_tokens: 10,
              output_tokens: 8,
              citations: [],
              created_at: '2026-12-03T10:00:01Z',
            },
          ],
        });
      }
      if (url.endsWith('/conversations')) {
        return jsonResponse({
          items: [
            {
              id: 'conv-gh',
              title: 'GitHub Chat',
              preview: '',
              model: 'gemini-2.5-flash',
              pinned: false,
              updated_at: '2026-12-03T10:00:00Z',
              messages: [],
            },
          ],
          total: 1,
        });
      }
      return jsonResponse({});
    });

    const user = userEvent.setup();
    render(
      <TooltipProvider>
        <MemoryRouter>
          <AssistantPage />
        </MemoryRouter>
      </TooltipProvider>,
    );

    const sendBtn = await screen.findByRole('button', { name: /^send$/i });
    await waitFor(() => expect(sendBtn).not.toBeDisabled());
    await user.click(sendBtn);

    await waitFor(() => {
      expect(screen.getByText(/confirm github action: create_issue/i)).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /approve & execute/i }));

    await waitFor(() => {
      expect(sentPayloads).toHaveLength(2);
      expect(sentPayloads[1].approved_action_tokens).toEqual(['confirm-tok-1']);
    });
  });

  it('rotates token directly via Change Token and surfaces disconnect errors cleanly', async () => {
    let connected = true;
    let failNextDisconnect = true;
    const connectBodies: Record<string, unknown>[] = [];
    const connectedNonReadonly = {
      ...CONNECTED_DETAIL,
      integration: { ...CONNECTED_DETAIL.integration, readonly_mode: false },
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method ?? 'GET').toUpperCase();

      if (url.endsWith('/integrations') && method === 'GET') {
        return jsonResponse({
          built_in: BUILT_IN,
          github: connected ? connectedNonReadonly.integration : UNCONNECTED_GITHUB,
          oauth_configured: false,
          mcp_endpoint: 'https://api.githubcopilot.com/mcp/',
        });
      }
      if (url.endsWith('/integrations/github') && method === 'GET') {
        return jsonResponse(connected ? connectedNonReadonly : { ...connectedNonReadonly, integration: UNCONNECTED_GITHUB, tools: [], activity: [] });
      }
      if (url.endsWith('/integrations/github/connect') && method === 'POST') {
        connectBodies.push(JSON.parse(String(init?.body ?? '{}')));
        connected = true;
        return jsonResponse(connectedNonReadonly);
      }
      if (url.endsWith('/integrations/github/disconnect') && method === 'POST') {
        if (failNextDisconnect) {
          failNextDisconnect = false;
          return jsonResponse(
            { error: { code: 'DISCONNECT_FAILED', message: 'Temporary disconnect error' } },
            500,
          );
        }
        connected = false;
        return jsonResponse(UNCONNECTED_GITHUB);
      }
      return jsonResponse({}, 404);
    });

    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <IntegrationsPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('@octo-alice')).toBeInTheDocument();
    });

    // Clicking Change Token skips Intro and opens directly on credential form with existing readonly_mode
    await user.click(screen.getByRole('button', { name: /change token/i }));
    expect(screen.getByText('Change GitHub Token')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^continue$/i })).not.toBeInTheDocument();

    const patInput = screen.getByLabelText('Fine-grained Personal Access Token');
    await user.type(patInput, 'github_pat_RotatedSecret999');
    await user.click(screen.getByRole('button', { name: /update token/i }));

    await waitFor(() => {
      expect(screen.getByText('Connected to GitHub MCP')).toBeInTheDocument();
    });
    expect(connectBodies[0]).toEqual({
      token: 'github_pat_RotatedSecret999',
      readonly_mode: false,
    });
    await user.click(screen.getByRole('button', { name: /^done$/i }));

    // Disconnect failure keeps confirmation modal open and shows error inline, retry succeeds
    await user.click(screen.getByRole('button', { name: /disconnect/i }));
    await user.click(screen.getByRole('button', { name: /disconnect github/i }));
    await waitFor(() => {
      expect(screen.getByText('Temporary disconnect error')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /disconnect github/i }));
    await waitFor(() => {
      expect(screen.getByText('Available Integrations')).toBeInTheDocument();
    });
  }, 15_000);
});
