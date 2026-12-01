import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { AssistantPage } from '@/features/assistant/AssistantPage';
import { useAssistantStore } from '@/store/useAssistantStore';
import { useAuthStore } from '@/store/useAuthStore';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';

const MOCK_USER = {
  id: 'user-1',
  workspace_id: 'ws-1',
  email: 'alex@example.com',
  name: 'Alex Mercer',
  role: 'Owner',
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

describe('Chat Submission & SSE Streaming', () => {
  beforeEach(() => {
    useAuthStore.setState({
      status: 'authenticated',
      accessToken: 'jwt-1',
      refreshToken: 'ref-1',
      user: MOCK_USER,
    });
    useWorkspaceStore.setState({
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
    });
    useAssistantStore.getState().resetAssistant();
  });

  it('creates a conversation, streams SSE deltas, and renders persisted messages', async () => {
    const ssePayload = [
      'data: {"type":"delta","content":"Hello "}\n\n',
      'data: {"type":"delta","content":"from Kairo!"}\n\n',
      'data: {"type":"done","message_id":"msg-2","role":"assistant","content":"Hello from Kairo!","model":"gemini-2.5-flash","usage":{"input_tokens":10,"output_tokens":5},"citations":[]}\n\n',
    ];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method ?? 'GET';

      if (url.includes('/settings/providers/gemini') && method === 'GET' && !url.includes('/models')) {
        return new Response(
          JSON.stringify({
            provider: 'gemini',
            configured: true,
            masked_api_key: 'AIza...7890',
            selected_model: 'gemini-2.5-flash',
            status: 'connected',
            last_validated_at: '2026-12-01T08:00:00Z',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }

      if (url.includes('/settings/providers/gemini/models')) {
        return new Response(
          JSON.stringify({
            models: [
              {
                name: 'gemini-2.5-flash',
                display_name: 'Gemini 2.5 Flash',
                description: 'Fast',
                input_token_limit: 1048576,
                output_token_limit: 8192,
                supported_generation_methods: ['generateContent'],
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }

      if (url.includes('/conversations?') && method === 'GET') {
        return new Response(JSON.stringify({ items: [], total: 0 }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }

      if (url.endsWith('/conversations') && method === 'POST') {
        return new Response(
          JSON.stringify({
            id: 'conv-1',
            title: 'Explain pgvector',
            preview: '',
            model: 'gemini-2.5-flash',
            pinned: false,
            updated_at: '2026-12-01T08:01:00Z',
            messages: [],
          }),
          { status: 201, headers: { 'content-type': 'application/json' } },
        );
      }

      if (url.endsWith('/chat/stream') && method === 'POST') {
        return new Response(createSseStream(ssePayload), {
          status: 200,
          headers: { 'content-type': 'text/event-stream' },
        });
      }

      if (url.endsWith('/conversations/conv-1') && method === 'GET') {
        return new Response(
          JSON.stringify({
            id: 'conv-1',
            title: 'Explain pgvector',
            preview: 'Hello from Kairo!',
            model: 'gemini-2.5-flash',
            pinned: false,
            updated_at: '2026-12-01T08:01:05Z',
            messages: [
              {
                id: 'msg-1',
                role: 'user',
                content: 'Explain pgvector',
                input_tokens: 0,
                output_tokens: 0,
                citations: [],
                created_at: '2026-12-01T08:01:02Z',
              },
              {
                id: 'msg-2',
                role: 'assistant',
                content: 'Hello from Kairo!',
                input_tokens: 10,
                output_tokens: 5,
                citations: [
                  {
                    id: 'cit-1',
                    label: 'architecture.md',
                    source_type: 'document',
                    location: 'Chunk 1',
                    confidence: 0.92,
                  },
                ],
                created_at: '2026-12-01T08:01:05Z',
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }

      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const user = userEvent.setup();
    render(
      <QueryClientProvider client={qc}>
        <TooltipProvider>
          <MemoryRouter initialEntries={['/assistant']}>
            <AssistantPage />
          </MemoryRouter>
        </TooltipProvider>
      </QueryClientProvider>,
    );

    const textarea = await screen.findByPlaceholderText(/ask kairo anything/i);
    await user.type(textarea, 'Explain pgvector');
    await user.click(screen.getByRole('button', { name: /send/i }));

    await waitFor(() => {
      expect(screen.getByText('Hello from Kairo!')).toBeInTheDocument();
    });
    expect(useAssistantStore.getState().activeConversationId).toBe('conv-1');
    expect(useAssistantStore.getState().conversations[0]?.messages).toHaveLength(2);
  });

  it('replaces the last assistant message on regenerate instead of appending a duplicate turn', async () => {
    useAssistantStore.setState({
      activeConversationId: 'conv-1',
      conversations: [
        {
          id: 'conv-1',
          sessionId: 'conv-1',
          title: 'Explain pgvector',
          preview: 'Old response',
          tag: 'Gemini',
          group: 'Today',
          updatedAt: '10:00',
          tokenCount: 20,
          model: 'gemini-2.5-flash',
          messages: [
            {
              id: 'msg-1',
              role: 'user',
              content: 'Explain pgvector',
              timestamp: '10:00',
            },
            {
              id: 'msg-2',
              role: 'assistant',
              content: 'Old response',
              timestamp: '10:00',
              model: 'gemini-2.5-flash',
              feedback: null,
            },
          ],
        },
      ],
    });

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method ?? 'GET';

      if (url.endsWith('/chat/regenerate/stream') && method === 'POST') {
        return new Response(
          createSseStream([
            'data: {"type":"delta","content":"Fresh regenerated answer"}\n\n',
            'data: {"type":"done","message_id":"msg-3","role":"assistant","content":"Fresh regenerated answer","model":"gemini-2.5-flash","usage":{"input_tokens":10,"output_tokens":6},"citations":[]}\n\n',
          ]),
          { status: 200, headers: { 'content-type': 'text/event-stream' } },
        );
      }

      if (url.endsWith('/conversations/conv-1') && method === 'GET') {
        return new Response(
          JSON.stringify({
            id: 'conv-1',
            title: 'Explain pgvector',
            preview: 'Fresh regenerated answer',
            model: 'gemini-2.5-flash',
            pinned: false,
            updated_at: '2026-12-01T08:05:00Z',
            messages: [
              {
                id: 'msg-1',
                role: 'user',
                content: 'Explain pgvector',
                input_tokens: 0,
                output_tokens: 0,
                citations: [],
                created_at: '2026-12-01T08:00:00Z',
              },
              {
                id: 'msg-3',
                role: 'assistant',
                content: 'Fresh regenerated answer',
                input_tokens: 10,
                output_tokens: 6,
                citations: [],
                created_at: '2026-12-01T08:05:00Z',
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }

      return new Response(JSON.stringify({}), { status: 200 });
    });

    await useAssistantStore.getState().regenerateLastResponse();

    const updated = useAssistantStore.getState().conversations[0];
    expect(updated?.messages).toHaveLength(2);
    expect(updated?.messages[0]?.content).toBe('Explain pgvector');
    expect(updated?.messages[1]?.id).toBe('msg-3');
    expect(updated?.messages[1]?.content).toBe('Fresh regenerated answer');
  });
});
