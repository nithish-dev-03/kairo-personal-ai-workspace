import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { AssistantPage } from '@/features/assistant/AssistantPage';
import { ToolsPage } from '@/features/tools/ToolsPage';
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

function createSseStream(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
}

describe('Tools Management & Context Inspector Checkboxes', () => {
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
        status: 'connected',
        maskedKey: 'AIza...7890',
        selectedModel: 'gemini-2.5-flash',
        lastValidatedAt: '2026-12-01T08:00:00Z',
      },
      availableModels: [
        {
          id: 'gemini-2.5-flash',
          name: 'Gemini 2.5 Flash',
          contextWindow: '1049k context',
          latencyTier: 'Fast',
          description: 'Fast model',
        },
      ],
      providerLoaded: true,
      memories: [],
      documents: [],
      workspaceTools: [],
      toolsLoaded: false,
      toolsLoading: false,
      toolsError: null,
      clientLocation: null,
      browserLocationStatus: 'idle',
      browserLocationError: null,
    });
    useAssistantStore.getState().resetAssistant();
    vi.restoreAllMocks();
  });

  it('loads tools on ToolsPage, toggles enablement, and executes tool test', async () => {
    const user = userEvent.setup();
    let enabled = true;
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method ?? 'GET';

      if (url.endsWith('/tools') && method === 'GET') {
        return new Response(
          JSON.stringify([
            {
              id: 'get_current_location',
              name: 'Location Getter',
              description: "Resolve the user's current approximate location and timezone.",
              category: 'Context & Geo',
              enabled,
              parameters_schema: { type: 'object', properties: {} },
              config: {},
            },
            {
              id: 'get_current_weather',
              name: 'Weather',
              description: 'Fetch live current weather conditions and temperature.',
              category: 'Context & Geo',
              enabled: true,
              parameters_schema: { type: 'object', properties: { location: { type: 'string' } } },
              config: {},
            },
            {
              id: 'web_search',
              name: 'Web Search',
              description: 'Search the live web for documentation, facts, and links.',
              category: 'Search & Web',
              enabled: true,
              parameters_schema: { type: 'object', properties: { query: { type: 'string' } } },
              config: {},
            },
          ]),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }

      if (url.endsWith('/tools/get_current_location') && method === 'PATCH') {
        const body = JSON.parse(String(init?.body)) as { enabled: boolean };
        enabled = body.enabled;
        return new Response(
          JSON.stringify({
            id: 'get_current_location',
            name: 'Location Getter',
            description: "Resolve the user's current approximate location and timezone.",
            category: 'context',
            enabled,
            parameters_schema: { type: 'object', properties: {} },
            config: {},
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }

      if (url.endsWith('/tools/get_current_location/test') && method === 'POST') {
        return new Response(
          JSON.stringify({
            tool_id: 'get_current_location',
            tool_name: 'Location Getter',
            arguments_summary: '{}',
            duration_ms: 12,
            result: {
              city: 'Bengaluru',
              country: 'India',
              timezone: 'Asia/Kolkata',
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }

      return new Response('{}', { status: 404 });
    });

    render(
      <MemoryRouter>
        <ToolsPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText('get_current_location')).toBeInTheDocument();
    expect(screen.getByText('get_current_weather')).toBeInTheDocument();
    expect(screen.getByText('web_search')).toBeInTheDocument();

    const checkbox = screen.getByRole('checkbox', { name: 'Enable Location Getter' });
    expect(checkbox).toHaveAttribute('aria-checked', 'true');
    await user.click(checkbox);

    await waitFor(() => {
      expect(checkbox).toHaveAttribute('aria-checked', 'false');
    });

    await user.click(screen.getByRole('button', { name: /run tool test/i }));
    expect(await screen.findByText(/Bengaluru/)).toBeInTheDocument();
    expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringContaining('/tools/get_current_location/test'),
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('toggles tools in Context Inspector checkboxes and sends enabled_tools in Assistant chat', async () => {
    const user = userEvent.setup();
    let enabled = true;
    const chatPayloads: Array<Record<string, unknown>> = [];

    const convState = {
      id: 'conv-tools-1',
      title: 'Location thread',
      preview: '',
      model: 'gemini-2.5-flash',
      pinned: false,
      updated_at: '2026-12-02T10:00:00Z',
      messages: [] as Array<Record<string, unknown>>,
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method ?? 'GET';

      if (url.includes('/conversations?')) {
        return new Response(JSON.stringify({ items: [convState], total: 1 }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }

      if (url.endsWith(`/conversations/${convState.id}`) && method === 'GET') {
        return new Response(JSON.stringify(convState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }

      if (url.endsWith('/tools') && method === 'GET') {
        return new Response(
          JSON.stringify([
            {
              id: 'get_current_location',
              name: 'Location Getter',
              description: "Resolve the user's current approximate location and timezone.",
              category: 'Context & Geo',
              enabled,
              parameters_schema: { type: 'object', properties: {} },
              config: {},
            },
            {
              id: 'get_current_weather',
              name: 'Weather',
              description: 'Fetch live current weather conditions and temperature.',
              category: 'Context & Geo',
              enabled: true,
              parameters_schema: { type: 'object', properties: { location: { type: 'string' } } },
              config: {},
            },
            {
              id: 'web_search',
              name: 'Web Search',
              description: 'Search the live web for documentation, facts, and links.',
              category: 'Search & Web',
              enabled: true,
              parameters_schema: { type: 'object', properties: { query: { type: 'string' } } },
              config: {},
            },
          ]),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }

      if (url.endsWith('/tools/get_current_location') && method === 'PATCH') {
        const body = JSON.parse(String(init?.body)) as { enabled: boolean };
        enabled = body.enabled;
        return new Response(
          JSON.stringify({
            id: 'get_current_location',
            name: 'Location Getter',
            description: "Resolve the user's current approximate location and timezone.",
            category: 'context',
            enabled,
            parameters_schema: { type: 'object', properties: {} },
            config: {},
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }

      if (url.endsWith('/chat/stream') && method === 'POST') {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        chatPayloads.push(body);
        const toolsUsed = Array.isArray(body.enabled_tools) && body.enabled_tools.includes('get_current_location')
          ? [
              {
                id: 'tc-loc1',
                tool_name: 'get_current_location',
                arguments_summary: '{}',
                duration_ms: 8,
              },
            ]
          : [];

        convState.messages = [
          {
            id: 'm-user-1',
            role: 'user',
            content: String(body.message),
            input_tokens: 10,
            output_tokens: 0,
            citations: [],
            tool_calls: [],
            created_at: '2026-12-02T10:01:00Z',
          },
          {
            id: 'm-ast-1',
            role: 'assistant',
            content: toolsUsed.length > 0 ? 'You are in Bengaluru, India.' : 'Tool disabled.',
            input_tokens: 15,
            output_tokens: 12,
            citations: [],
            tool_calls: toolsUsed,
            created_at: '2026-12-02T10:01:02Z',
          },
        ];

        const events = [
          ...(toolsUsed.length > 0
            ? [`data: ${JSON.stringify({ type: 'tool_call', tool_call: toolsUsed[0] })}\n\n`]
            : []),
          `data: ${JSON.stringify({
            type: 'delta',
            content: toolsUsed.length > 0 ? 'You are in Bengaluru, India.' : 'Tool disabled.',
          })}\n\n`,
          `data: ${JSON.stringify({
            type: 'done',
            message_id: 'm-ast-1',
            role: 'assistant',
            content: toolsUsed.length > 0 ? 'You are in Bengaluru, India.' : 'Tool disabled.',
            model: 'gemini-2.5-flash',
            usage: { input_tokens: 15, output_tokens: 12 },
            citations: [],
            tool_calls: toolsUsed,
          })}\n\n`,
        ];

        return new Response(createSseStream(events), {
          status: 200,
          headers: { 'content-type': 'text/event-stream' },
        });
      }

      return new Response('{}', { status: 404 });
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <MemoryRouter>
            <AssistantPage />
          </MemoryRouter>
        </TooltipProvider>
      </QueryClientProvider>,
    );

    // Switch Context Inspector to Tools tab
    await user.click(await screen.findByRole('button', { name: /^tools$/i }));

    const inspectorCheckbox = await screen.findByRole('checkbox', {
      name: 'Location Getter',
    });
    const weatherCheckbox = await screen.findByRole('checkbox', {
      name: 'Weather',
    });
    const webSearchCheckbox = await screen.findByRole('checkbox', {
      name: 'Web Search',
    });
    expect(inspectorCheckbox).toHaveAttribute('aria-checked', 'true');
    expect(weatherCheckbox).toHaveAttribute('aria-checked', 'true');
    expect(webSearchCheckbox).toHaveAttribute('aria-checked', 'true');

    // Submit message while enabled -> sends all tools & renders badge
    const textarea = screen.getByPlaceholderText(/ask kairo anything/i);
    await user.type(textarea, 'Where am I?{Enter}');

    expect(await screen.findByText(/Executed tool:/i)).toBeInTheDocument();
    expect(screen.getByText(/get_current_location\(\{\}\)/i)).toBeInTheDocument();
    expect(chatPayloads[0]?.enabled_tools).toEqual([
      'get_current_location',
      'get_current_weather',
      'web_search',
    ]);

    // Uncheck Location Getter in Context Inspector -> next message omits get_current_location
    await user.click(inspectorCheckbox);
    await waitFor(() => {
      expect(inspectorCheckbox).toHaveAttribute('aria-checked', 'false');
    });

    await user.type(textarea, 'Where am I now?{Enter}');
    await waitFor(() => {
      expect(chatPayloads).toHaveLength(2);
    });
    expect(chatPayloads[1]?.enabled_tools).toEqual(['get_current_weather', 'web_search']);
  }, 15_000);
});
