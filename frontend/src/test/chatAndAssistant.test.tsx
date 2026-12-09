import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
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
    await user.type(textarea, 'Explain pgvector{Shift>}{Enter}{/Shift}details');
    expect(screen.queryByText('Hello from Kairo!')).not.toBeInTheDocument();
    await user.keyboard('{Enter}');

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

  it('edits user/assistant messages, resends edited prompt, and deletes an individual message', async () => {
    const user = userEvent.setup();
    let serverMessages = [
      {
        id: 'msg-1',
        role: 'user' as const,
        content: 'Original question',
        input_tokens: 0,
        output_tokens: 0,
        citations: [],
        created_at: '2026-12-01T08:00:00Z',
      },
      {
        id: 'msg-2',
        role: 'assistant' as const,
        content: 'Original answer',
        input_tokens: 4,
        output_tokens: 6,
        citations: [],
        created_at: '2026-12-01T08:00:05Z',
      },
    ];

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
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
        return new Response(
          JSON.stringify({
            items: [
              {
                id: 'conv-1',
                title: 'Editable chat',
                preview: 'Original answer',
                model: 'gemini-2.5-flash',
                pinned: false,
                updated_at: '2026-12-01T08:00:05Z',
                messages: [],
              },
            ],
            total: 1,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }

      if (url.endsWith('/conversations/conv-1') && method === 'GET') {
        return new Response(
          JSON.stringify({
            id: 'conv-1',
            title: 'Editable chat',
            preview: serverMessages[serverMessages.length - 1]?.content ?? '',
            model: 'gemini-2.5-flash',
            pinned: false,
            updated_at: '2026-12-01T08:01:00Z',
            messages: serverMessages,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }

      if (url.includes('/conversations/conv-1/messages/') && method === 'PATCH') {
        const msgId = url.split('/').pop()!;
        const body = JSON.parse(String(init?.body)) as { content: string };
        serverMessages = serverMessages.map((m) =>
          m.id === msgId ? { ...m, content: body.content } : m,
        );
        const updated = serverMessages.find((m) => m.id === msgId)!;
        return new Response(JSON.stringify(updated), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }

      if (url.endsWith('/chat/regenerate/stream') && method === 'POST') {
        const body = JSON.parse(String(init?.body)) as { user_message_id?: string };
        expect(body.user_message_id).toBe('msg-1');
        serverMessages = [
          serverMessages[0]!,
          {
            id: 'msg-3',
            role: 'assistant',
            content: 'Regenerated for edited prompt',
            input_tokens: 5,
            output_tokens: 7,
            citations: [],
            created_at: '2026-12-01T08:02:00Z',
          },
        ];
        return new Response(
          createSseStream([
            'data: {"type":"delta","content":"Regenerated for edited prompt"}\n\n',
            'data: {"type":"done","message_id":"msg-3","role":"assistant","content":"Regenerated for edited prompt","model":"gemini-2.5-flash","usage":{"input_tokens":5,"output_tokens":7},"citations":[]}\n\n',
          ]),
          { status: 200, headers: { 'content-type': 'text/event-stream' } },
        );
      }

      if (url.includes('/conversations/conv-1/messages/') && method === 'DELETE') {
        const msgId = url.split('/').pop()!;
        serverMessages = serverMessages.filter((m) => m.id !== msgId);
        return new Response(null, { status: 204 });
      }

      return new Response('{}', { status: 200 });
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

    await waitFor(() => {
      expect(screen.getByText('Original question')).toBeInTheDocument();
      expect(screen.getByText('Original answer')).toBeInTheDocument();
    });

    // Only the user message is editable (assistant message cannot be edited)
    const editButtons = screen.getAllByRole('button', { name: 'Edit message' });
    expect(editButtons).toHaveLength(1);
    await user.click(editButtons[0]!);

    const editor = screen.getByLabelText('Edit message text');
    await user.clear(editor);
    await user.type(editor, 'Edited question');
    await user.click(screen.getByRole('button', { name: /Save & Resend/i }));

    await waitFor(() => {
      expect(screen.getByText('Edited question')).toBeInTheDocument();
      expect(screen.getByText('Regenerated for edited prompt')).toBeInTheDocument();
    });

    // Only one Edit button (on user message); save user edit in place without resend
    const updatedEditButtons = screen.getAllByRole('button', { name: 'Edit message' });
    expect(updatedEditButtons).toHaveLength(1);
    await user.click(updatedEditButtons[0]!);

    const userEditorAgain = screen.getByLabelText('Edit message text');
    await user.clear(userEditorAgain);
    await user.type(userEditorAgain, 'Edited question v2');
    await user.click(screen.getByRole('button', { name: /^Save$/i }));

    await waitFor(() => {
      expect(screen.getByText('Edited question v2')).toBeInTheDocument();
    });

    // Delete individual assistant message while leaving user message intact
    const deleteButtons = screen.getAllByRole('button', { name: 'Delete message' });
    await user.click(deleteButtons[1]!);

    await waitFor(() => {
      expect(screen.queryByText('Regenerated for edited prompt')).not.toBeInTheDocument();
      expect(screen.getByText('Edited question v2')).toBeInTheDocument();
    });

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/conversations/conv-1/messages/msg-3'),
      expect.objectContaining({ method: 'DELETE' }),
    );
  });

  it('shows relevant RAG citations only for matching turns and omits stale citations on general chat', async () => {
    const user = userEvent.setup();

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
        return new Response(
          JSON.stringify({
            items: [
              {
                id: 'conv-rag',
                title: 'Leave & General Chat',
                preview: 'Python is a general-purpose language.',
                model: 'gemini-2.5-flash',
                pinned: false,
                updated_at: '2026-12-02T05:00:00Z',
                messages: [],
              },
            ],
            total: 1,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }

      if (url.endsWith('/conversations/conv-rag') && method === 'GET') {
        return new Response(
          JSON.stringify({
            id: 'conv-rag',
            title: 'Leave & General Chat',
            preview: 'Python is a general-purpose language.',
            model: 'gemini-2.5-flash',
            pinned: false,
            updated_at: '2026-12-02T05:01:00Z',
            messages: [
              {
                id: 'm1',
                role: 'user',
                content: 'Tell me about CL',
                input_tokens: 0,
                output_tokens: 0,
                citations: [],
                created_at: '2026-12-02T05:00:00Z',
              },
              {
                id: 'm2',
                role: 'assistant',
                content: 'Casual Leave (CL) allows up to 3 consecutive days.',
                input_tokens: 10,
                output_tokens: 12,
                citations: [
                  {
                    id: 'cit-cl-1',
                    label: 'ms-leave-policy.pdf · Section 5',
                    source_type: 'document',
                    location: 'Section 5',
                    confidence: 0.78,
                  },
                ],
                created_at: '2026-12-02T05:00:05Z',
              },
              {
                id: 'm3',
                role: 'user',
                content: 'What is Python?',
                input_tokens: 0,
                output_tokens: 0,
                citations: [],
                created_at: '2026-12-02T05:01:00Z',
              },
              {
                id: 'm4',
                role: 'assistant',
                content: 'Python is a high-level programming language.',
                input_tokens: 8,
                output_tokens: 9,
                citations: [],
                created_at: '2026-12-02T05:01:05Z',
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }

      return new Response('{}', { status: 200 });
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

    await waitFor(() => {
      expect(screen.getByText('Python is a high-level programming language.')).toBeInTheDocument();
    });

    // Only the matching RAG turn renders a Relevant Context row & relevance score
    expect(screen.getAllByText(/Relevant Context:/i)).toHaveLength(1);
    expect(screen.getByText('ms-leave-policy.pdf · Section 5')).toBeInTheDocument();
    expect(screen.getByText('78%')).toBeInTheDocument();

    // Inspector Sources tab reflects the latest general turn instead of leaking Turn 1's leave policy
    await user.click(screen.getByRole('button', { name: 'sources' }));
    expect(
      screen.getByText('No workspace documents or memories matched the latest prompt.'),
    ).toBeInTheDocument();
  });

  it('pastes an image via Ctrl+V clipboard, previews thumbnail, and sends attachment payload', async () => {
    const user = userEvent.setup();
    const sentPayloads: Array<Record<string, unknown>> = [];

    const conv = {
      id: 'conv-paste-1',
      title: 'Clipboard Vision',
      preview: '',
      model: 'gemini-2.5-flash',
      pinned: false,
      updated_at: '2026-12-03T13:00:00Z',
      messages: [] as Array<Record<string, unknown>>,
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

      if (url.endsWith('/chat/stream') && method === 'POST') {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        sentPayloads.push(body);
        const atts = Array.isArray(body.attachments) ? body.attachments : [];
        conv.messages = [
          {
            id: 'm-user-img',
            role: 'user',
            content: String(body.message || ''),
            input_tokens: 5,
            output_tokens: 0,
            citations: [],
            tool_calls: [],
            attachments: atts,
            created_at: '2026-12-03T13:01:00Z',
          },
          {
            id: 'm-ast-img',
            role: 'assistant',
            content: 'I see the pasted screenshot clearly.',
            input_tokens: 10,
            output_tokens: 8,
            citations: [],
            tool_calls: [],
            created_at: '2026-12-03T13:01:02Z',
          },
        ];

        return new Response(
          createSseStream([
            `data: ${JSON.stringify({ type: 'delta', content: 'I see the pasted screenshot clearly.' })}\n\n`,
            `data: ${JSON.stringify({
              type: 'done',
              message_id: 'm-ast-img',
              role: 'assistant',
              content: 'I see the pasted screenshot clearly.',
              model: 'gemini-2.5-flash',
              usage: { input_tokens: 10, output_tokens: 8 },
              citations: [],
              tool_calls: [],
            })}\n\n`,
          ]),
          { status: 200, headers: { 'content-type': 'text/event-stream' } },
        );
      }

      return new Response('{}', { status: 200 });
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

    const textarea = await screen.findByPlaceholderText(/ctrl\+v to paste an image/i);
    const pngFile = new File(['\x89PNG\r\n\x1a\n'], 'screenshot.png', {
      type: 'image/png',
    });

    fireEvent.paste(textarea, {
      clipboardData: {
        items: [
          {
            kind: 'file',
            type: 'image/png',
            getAsFile: () => pngFile,
          },
        ],
        files: [pngFile],
      },
    });

    // Thumbnail preview renders in composer
    const previewImg = await screen.findByAltText('screenshot.png');
    expect(previewImg).toHaveAttribute('src', expect.stringMatching(/^data:image\/png;base64,/));

    await user.type(textarea, 'Describe this screenshot{Enter}');

    expect(
      await screen.findByText('I see the pasted screenshot clearly.'),
    ).toBeInTheDocument();
    expect(sentPayloads).toHaveLength(1);
    expect(sentPayloads[0]?.message).toBe('Describe this screenshot');
    expect(Array.isArray(sentPayloads[0]?.attachments)).toBe(true);
    expect((sentPayloads[0]?.attachments as Array<{ name: string }>)[0]?.name).toBe(
      'screenshot.png',
    );
    // Persisted message bubble also displays the pasted image
    expect(screen.getByAltText('screenshot.png')).toBeInTheDocument();
  });

  it('preserves single newline line breaks inside assistant markdown responses', async () => {
    const assistantText =
      'Request for permission:\nI’d like to request permission to take time off today (04/12/2026) from 5:00 PM due to a sudden medical check-up.\nThanks for your understanding.';

    useAssistantStore.setState({
      conversations: [
        {
          id: 'conv-breaks',
          sessionId: 'conv-breaks',
          title: 'Line Break Thread',
          preview: '',
          tag: 'Gemini',
          group: 'Today',
          updatedAt: 'Now',
          tokenCount: 50,
          model: 'gemini-2.5-flash',
          messages: [
            {
              id: 'm-user',
              role: 'user',
              content: 'Format a permission note',
              timestamp: '15:18',
            },
            {
              id: 'm-assistant',
              role: 'assistant',
              content: assistantText,
              timestamp: '15:18',
              model: 'gemini-2.5-flash',
            },
          ],
        },
      ],
      activeConversationId: 'conv-breaks',
    });

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/conversations')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: 'conv-breaks',
                title: 'Line Break Thread',
                preview: assistantText,
                model: 'gemini-2.5-flash',
                pinned: false,
                updated_at: '2026-12-04T09:48:00Z',
                messages: [
                  {
                    id: 'm-user',
                    role: 'user',
                    content: 'Format a permission note',
                    input_tokens: 0,
                    output_tokens: 0,
                    citations: [],
                    created_at: '2026-12-04T09:48:00Z',
                  },
                  {
                    id: 'm-assistant',
                    role: 'assistant',
                    content: assistantText,
                    input_tokens: 10,
                    output_tokens: 30,
                    citations: [],
                    created_at: '2026-12-04T09:48:01Z',
                  },
                ],
              },
            ],
            total: 1,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    const { container } = render(
      <TooltipProvider>
        <MemoryRouter>
          <AssistantPage />
        </MemoryRouter>
      </TooltipProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText(/Request for permission:/)).toBeInTheDocument();
      expect(container.querySelectorAll('p br').length).toBeGreaterThanOrEqual(2);
    });
  });
});
