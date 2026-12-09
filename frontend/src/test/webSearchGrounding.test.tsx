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
  id: 'user-ws',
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

function createChunkedSseStream(chunks: string[]): ReadableStream<Uint8Array> {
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

describe('Web Search Grounding UI, Citations & Tools Config', () => {
  beforeEach(() => {
    useWorkspaceStore.getState().resetWorkspace();
    useAssistantStore.getState().resetAssistant();
    useAuthStore.setState({
      status: 'authenticated',
      accessToken: 'jwt-ws',
      refreshToken: 'ref-ws',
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
        lastValidatedAt: '2026-12-03T09:00:00Z',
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
    });
    vi.restoreAllMocks();
  });

  it('renders Google Search Grounding config in ToolsPage and persists search mode without exposing API keys', async () => {
    const user = userEvent.setup();
    let searchMode = 'automatic';
    let fallbackEnabled = true;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method ?? 'GET';

      if (url.endsWith('/tools') && method === 'GET') {
        return new Response(
          JSON.stringify([
            {
              id: 'web_search',
              name: 'Web Search',
              description: 'Search the live web with Google Search grounding.',
              category: 'Search & Web',
              enabled: true,
              parameters_schema: { type: 'object', properties: { query: { type: 'string' } } },
              config: { search_mode: searchMode, fallback_enabled: fallbackEnabled },
              metadata: {
                google_grounding_available: true,
                selected_model: 'gemini-2.5-flash',
                status_note: 'Google Search grounding is ready via your Gemini provider.',
              },
            },
          ]),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }

      if (url.endsWith('/tools/web_search') && method === 'PATCH') {
        const body = JSON.parse(String(init?.body)) as {
          config?: { search_mode?: string; fallback_enabled?: boolean };
        };
        if (body.config?.search_mode) searchMode = body.config.search_mode;
        if (typeof body.config?.fallback_enabled === 'boolean') {
          fallbackEnabled = body.config.fallback_enabled;
        }
        return new Response(
          JSON.stringify({
            id: 'web_search',
            name: 'Web Search',
            description: 'Search the live web with Google Search grounding.',
            category: 'Search & Web',
            enabled: true,
            parameters_schema: { type: 'object', properties: { query: { type: 'string' } } },
            config: { search_mode: searchMode, fallback_enabled: fallbackEnabled },
            metadata: {
              google_grounding_available: true,
              selected_model: 'gemini-2.5-flash',
              status_note: 'Google Search grounding is ready via your Gemini provider.',
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }

      if (url.endsWith('/tools/web_search/test') && method === 'POST') {
        return new Response(
          JSON.stringify({
            tool_id: 'web_search',
            tool_name: 'Web Search',
            arguments_summary: 'query="FastAPI"',
            duration_ms: 42,
            result: {
              error: 'Google Search grounding quota or rate limit was reached.',
              code: 'GEMINI_RATE_LIMITED',
              results: [],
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

    expect(await screen.findByText('Google Grounding Ready')).toBeInTheDocument();
    expect(screen.queryByText(/AIza/)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'manual' }));
    await waitFor(() => {
      expect(searchMode).toBe('manual');
    });

    const fallbackCheckbox = screen.getByRole('checkbox', {
      name: 'Enable DuckDuckGo fallback',
    });
    await user.click(fallbackCheckbox);
    await waitFor(() => {
      expect(fallbackEnabled).toBe(false);
    });

    await user.click(screen.getByRole('button', { name: /run tool test/i }));
    expect(
      await screen.findByText('Google Search grounding quota or rate limit was reached.'),
    ).toBeInTheDocument();
  });

  it('displays Searched the web badge, external links, streaming citations, and mixed Sources inspector groups', async () => {
    const user = userEvent.setup();
    const sentPayloads: Array<Record<string, unknown>> = [];

    const conv = {
      id: 'conv-web-1',
      title: 'Web Search Chat',
      preview: '',
      model: 'gemini-2.5-flash',
      pinned: false,
      updated_at: '2026-12-03T10:00:00Z',
      messages: [
        {
          id: 'm-user-0',
          role: 'user',
          content: 'Check FastAPI and my policy',
          input_tokens: 8,
          output_tokens: 0,
          citations: [],
          tool_calls: [],
          created_at: '2026-12-03T10:00:00Z',
        },
        {
          id: 'm-ast-0',
          role: 'assistant',
          content: 'Here are the latest FastAPI notes alongside your workspace policy.',
          input_tokens: 20,
          output_tokens: 18,
          tool_calls: [
            {
              id: 'tc-gs-1',
              tool_name: 'google_search',
              arguments_summary: 'query="FastAPI release"',
              duration_ms: 110,
            },
          ],
          citations: [
            {
              id: 'mem-1',
              label: 'Memory (preferences)',
              source_type: 'memory',
              location: 'Semantic note',
              confidence: 0.91,
            },
            {
              id: 'doc-1',
              label: 'architecture.md · Section 2',
              source_type: 'document',
              location: 'Section 2',
              confidence: 0.85,
            },
            {
              id: 'web-1',
              label: 'FastAPI Docs',
              source_type: 'web',
              citation_type: 'web',
              title: 'FastAPI Official Docs',
              url: 'https://fastapi.tiangolo.com/',
              domain: 'fastapi.tiangolo.com',
              snippet: 'Modern Python web framework.',
              source: 'google_search',
            },
            {
              id: 'web-bad',
              label: 'Unsafe Link',
              source_type: 'web',
              citation_type: 'web',
              title: 'Unsafe Script Link',
              url: 'javascript:alert(1)',
              domain: 'evil.example',
              source: 'duckduckgo',
            },
          ],
          created_at: '2026-12-03T10:00:05Z',
        },
      ],
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method ?? 'GET';

      if (url.includes('/conversations?')) {
        return new Response(JSON.stringify({ items: [conv], total: 1 }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }

      if (url.endsWith(`/conversations/${conv.id}`) && method === 'GET') {
        return new Response(JSON.stringify(conv), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }

      if (url.endsWith('/tools') && method === 'GET') {
        return new Response(
          JSON.stringify([
            {
              id: 'web_search',
              name: 'Web Search',
              description: 'Search live web via Google Search grounding.',
              category: 'Search & Web',
              enabled: true,
              parameters_schema: { type: 'object', properties: {} },
              config: { search_mode: 'manual', fallback_enabled: true },
              metadata: { google_grounding_available: true },
            },
          ]),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }

      if (url.endsWith('/chat/stream') && method === 'POST') {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        sentPayloads.push(body);
        const streamedCitation = {
          id: 'web-stream-1',
          label: 'Google AI Blog',
          source_type: 'web',
          citation_type: 'web',
          title: 'Google AI Developers',
          url: 'https://ai.google.dev/gemini-api/docs',
          domain: 'ai.google.dev',
          source: 'google_search',
        };
        conv.messages.push(
          {
            id: 'm-user-2',
            role: 'user',
            content: String(body.message),
            input_tokens: 6,
            output_tokens: 0,
            citations: [],
            tool_calls: [],
            created_at: '2026-12-03T10:02:00Z',
          },
          {
            id: 'm-ast-2',
            role: 'assistant',
            content: 'Grounded stream result.',
            input_tokens: 12,
            output_tokens: 10,
            citations: [streamedCitation],
            tool_calls: [
              {
                id: 'tc-stream-1',
                tool_name: 'google_search',
                arguments_summary: 'query="Gemini docs"',
                duration_ms: 90,
              },
            ],
            created_at: '2026-12-03T10:02:02Z',
          },
        );

        return new Response(
          createChunkedSseStream([
            `data: ${JSON.stringify({ type: 'citations', citations: [streamedCitation] })}\n\n`,
            `data: ${JSON.stringify({ type: 'delta', content: 'Grounded stream result.' })}\n\n`,
            `data: ${JSON.stringify({
              type: 'done',
              message_id: 'm-ast-2',
              role: 'assistant',
              content: 'Grounded stream result.',
              model: 'gemini-2.5-flash',
              usage: { input_tokens: 12, output_tokens: 10 },
              citations: [streamedCitation],
              tool_calls: [
                {
                  id: 'tc-stream-1',
                  tool_name: 'google_search',
                  arguments_summary: 'query="Gemini docs"',
                  duration_ms: 90,
                },
              ],
            })}\n\n`,
          ]),
          { status: 200, headers: { 'content-type': 'text/event-stream' } },
        );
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

    // 1. Existing message shows Searched the web indicator, safe external link, and workspace citations
    expect(await screen.findByText('Searched the web')).toBeInTheDocument();
    expect(screen.getByText(/2 sources/i)).toBeInTheDocument();

    const safeLink = screen.getByRole('link', { name: /FastAPI Official Docs/i });
    expect(safeLink).toHaveAttribute('href', 'https://fastapi.tiangolo.com/');
    expect(safeLink).toHaveAttribute('target', '_blank');
    expect(safeLink).toHaveAttribute('rel', 'noopener noreferrer');

    // Unsafe javascript: URL is NOT rendered as an anchor link
    expect(screen.queryByRole('link', { name: /Unsafe Script Link/i })).not.toBeInTheDocument();
    expect(screen.getByText('Memory (preferences)')).toBeInTheDocument();
    expect(screen.getByText('architecture.md · Section 2')).toBeInTheDocument();

    // 2. Context Inspector -> Sources distinguishes Personal Memories, Document Sources, and Web Sources
    await user.click(screen.getByRole('button', { name: /^sources$/i }));
    expect(await screen.findByText('Personal Memories (1)')).toBeInTheDocument();
    expect(screen.getByText('Document Sources (1)')).toBeInTheDocument();
    expect(screen.getByText('Web Sources (2)')).toBeInTheDocument();

    // 3. Force web search from composer in manual mode & verify streaming citation update
    const searchWebBtn = await screen.findByRole('button', { name: /search web/i });
    await user.click(searchWebBtn);

    const textarea = screen.getByPlaceholderText(/ask kairo anything/i);
    await user.type(textarea, 'Latest Gemini docs{Enter}');

    const streamedLinks = await screen.findAllByRole('link', {
      name: /Google AI Developers/i,
    });
    expect(streamedLinks.length).toBeGreaterThanOrEqual(2);
    for (const link of streamedLinks) {
      expect(link).toHaveAttribute('href', 'https://ai.google.dev/gemini-api/docs');
      expect(link).toHaveAttribute('target', '_blank');
      expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    }
    expect(sentPayloads[0]?.force_web_search).toBe(true);
    expect(sentPayloads[0]?.search_mode).toBe('manual');
  }, 15_000);
});
