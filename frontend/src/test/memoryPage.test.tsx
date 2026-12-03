import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { MemoryPage } from '@/features/memory/MemoryPage';
import type { BackendMemory } from '@/services/memoriesApi';
import { useAssistantStore } from '@/store/useAssistantStore';
import { useAuthStore } from '@/store/useAuthStore';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';

describe('MemoryPage Engine, Synapse Explorer & AI Extraction', () => {
  beforeEach(() => {
    useWorkspaceStore.getState().resetWorkspace();
    useAssistantStore.getState().resetAssistant();
    useAuthStore.setState({
      status: 'authenticated',
      accessToken: 'jwt-mem',
      refreshToken: 'ref-mem',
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

  it('loads real pgvector memories, renders dynamic entities, extracts via AI, and searches vectors', async () => {
    const user = userEvent.setup();
    let dbMemories: BackendMemory[] = [
      {
        id: 'mem-1',
        category: 'semantic',
        content: 'My name is Nirmal Sing Nithish and I build FastAPI services.',
        source: 'Manual Entry',
        source_snippet: 'Profile note',
        confidence: 95,
        importance: 90,
        decay_curve: 'persistent',
        related_entities: ['Nirmal Sing Nithish', 'FastAPI'],
        embedding_model: 'gemini-embedding-001',
        has_embedding: true,
        created_at: '2026-12-02T05:00:00Z',
        updated_at: '2026-12-02T05:00:00Z',
      },
      {
        id: 'mem-2',
        category: 'preferences',
        content: 'User prefers PostgreSQL with pgvector for RAG search.',
        source: 'Chat',
        source_snippet: 'Chat preference',
        confidence: 92,
        importance: 85,
        decay_curve: 'logarithmic',
        related_entities: ['PostgreSQL', 'pgvector'],
        embedding_model: 'gemini-embedding-001',
        has_embedding: true,
        created_at: '2026-12-02T04:00:00Z',
        updated_at: '2026-12-02T04:00:00Z',
      },
    ];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method ?? 'GET';

      if (url.includes('/memories/search')) {
        return new Response(
          JSON.stringify([{ memory: dbMemories[1], score: 0.89 }]),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }

      if (url.includes('/memories/mem-1/related')) {
        return new Response(
          JSON.stringify([{ memory: dbMemories[1], score: 0.82 }]),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }

      if (url.includes('/memories/extract') && method === 'POST') {
        const extracted: BackendMemory = {
          id: 'mem-3',
          category: 'procedural',
          content: 'Always validate Pydantic schemas before database commits.',
          source: 'AI Notes Extraction',
          source_snippet: 'Always validate Pydantic schemas...',
          confidence: 91,
          importance: 84,
          decay_curve: 'logarithmic',
          related_entities: ['Pydantic'],
          embedding_model: 'gemini-embedding-001',
          has_embedding: true,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        dbMemories = [extracted, ...dbMemories];
        return new Response(
          JSON.stringify({
            created: [extracted],
            skipped_duplicates: 0,
            model: 'gemini-2.5-flash',
          }),
          { status: 201, headers: { 'content-type': 'application/json' } },
        );
      }

      if (url.includes('/memories?') && method === 'GET') {
        return new Response(JSON.stringify({ items: dbMemories, total: dbMemories.length }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }

      if (url.endsWith('/memories') && method === 'POST') {
        const body = JSON.parse(String(init?.body)) as Partial<BackendMemory>;
        const created: BackendMemory = {
          id: `mem-${dbMemories.length + 1}`,
          category: body.category ?? 'semantic',
          content: body.content ?? '',
          source: body.source ?? 'Manual Entry',
          source_snippet: body.source_snippet ?? null,
          confidence: body.confidence ?? 90,
          importance: body.importance ?? 80,
          decay_curve: body.decay_curve ?? 'logarithmic',
          related_entities: body.related_entities ?? [],
          embedding_model: 'gemini-embedding-001',
          has_embedding: true,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        dbMemories = [created, ...dbMemories];
        return new Response(JSON.stringify(created), {
          status: 201,
          headers: { 'content-type': 'application/json' },
        });
      }

      if (url.includes('/memories/') && method === 'DELETE') {
        const id = url.split('/').pop()!;
        dbMemories = dbMemories.filter((m) => m.id !== id);
        return new Response(null, { status: 204 });
      }

      if (url.includes('/conversations?')) {
        return new Response(JSON.stringify({ items: [], total: 0 }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }

      return new Response('{}', { status: 200 });
    });

    render(
      <TooltipProvider>
        <MemoryRouter>
          <MemoryPage />
        </MemoryRouter>
      </TooltipProvider>,
    );

    expect(
      await screen.findByText('My name is Nirmal Sing Nithish and I build FastAPI services.'),
    ).toBeInTheDocument();

    // Dynamic graph renders real related entities/nodes (never hardcoded "Gemini 2.5")
    expect(screen.queryByText('Gemini 2.5')).not.toBeInTheDocument();
    expect(screen.getAllByText('#FastAPI').length).toBeGreaterThanOrEqual(1);
    await waitFor(() => {
      expect(screen.getByText('82%')).toBeInTheDocument();
    });

    // Extract memories via AI modal
    await user.click(screen.getByRole('button', { name: /extract with ai/i }));
    await user.click(screen.getByRole('button', { name: /from notes/i }));
    await user.type(
      screen.getByLabelText(/notes, profile, or transcript/i),
      'Always validate Pydantic schemas before database commits.',
    );
    await user.click(screen.getByRole('button', { name: /run ai extraction/i }));

    expect(
      await screen.findByText('Always validate Pydantic schemas before database commits.'),
    ).toBeInTheDocument();

    // Vector semantic search displays similarity score badge
    await user.type(
      screen.getByPlaceholderText(/semantic vector search/i),
      'postgresql vector database',
    );
    expect(await screen.findByText('89% vector match')).toBeInTheDocument();
  }, 15_000);

  it('previews and applies AI memory consolidation from MemoryPage', async () => {
    const user = userEvent.setup();
    let dbMemories: BackendMemory[] = [
      {
        id: 'mem-1',
        category: 'preferences',
        content: 'User prefers FastAPI backend APIs.',
        source: 'Chat',
        source_snippet: 'Prefers FastAPI',
        confidence: 90,
        importance: 82,
        decay_curve: 'logarithmic',
        related_entities: ['FastAPI'],
        embedding_model: 'gemini-embedding-001',
        has_embedding: true,
        created_at: '2026-12-02T05:00:00Z',
        updated_at: '2026-12-02T05:00:00Z',
      },
      {
        id: 'mem-2',
        category: 'semantic',
        content: 'User builds Python FastAPI backend services.',
        source: 'Manual Entry',
        source_snippet: 'Builds FastAPI',
        confidence: 93,
        importance: 85,
        decay_curve: 'persistent',
        related_entities: ['FastAPI', 'Python'],
        embedding_model: 'gemini-embedding-001',
        has_embedding: true,
        created_at: '2026-12-02T05:01:00Z',
        updated_at: '2026-12-02T05:01:00Z',
      },
    ];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method ?? 'GET';

      if (url.includes('/memories/consolidate') && method === 'POST') {
        const body = JSON.parse(String(init?.body)) as { dry_run?: boolean };
        const mergedRecord: BackendMemory = {
          id: 'mem-merged',
          category: 'preferences',
          content: 'User prefers building Python FastAPI backend APIs and services.',
          source: 'AI Consolidation',
          source_snippet: 'Consolidated from 2 memories',
          confidence: 95,
          importance: 88,
          decay_curve: 'persistent',
          related_entities: ['FastAPI', 'Python'],
          embedding_model: 'gemini-embedding-001',
          has_embedding: true,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        if (!body.dry_run) {
          dbMemories = [mergedRecord];
        }
        return new Response(
          JSON.stringify({
            dry_run: Boolean(body.dry_run),
            merged_groups: [
              {
                source_ids: ['mem-1', 'mem-2'],
                source_contents: [
                  'User prefers FastAPI backend APIs.',
                  'User builds Python FastAPI backend services.',
                ],
                merged_content: mergedRecord.content,
                category: 'preferences',
                decay_curve: 'persistent',
                confidence: 95,
                importance: 88,
                related_entities: ['FastAPI', 'Python'],
                similarity_score: 0.86,
              },
            ],
            promoted: [],
            pruned_ids: [],
            created_memories: body.dry_run ? [] : [mergedRecord],
            removed_count: 2,
            total_before: 2,
            total_after: 1,
            model: 'gemini-2.5-flash',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }

      if (url.includes('/memories/mem-1/related') || url.includes('/memories/mem-merged/related')) {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }

      if (url.includes('/memories?') && method === 'GET') {
        return new Response(JSON.stringify({ items: dbMemories, total: dbMemories.length }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }

      return new Response('{}', { status: 200 });
    });

    render(
      <TooltipProvider>
        <MemoryRouter>
          <MemoryPage />
        </MemoryRouter>
      </TooltipProvider>,
    );

    expect(await screen.findByText('User prefers FastAPI backend APIs.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /consolidate/i }));
    await user.click(screen.getByRole('button', { name: /preview plan/i }));

    expect(
      await screen.findByText('User prefers building Python FastAPI backend APIs and services.'),
    ).toBeInTheDocument();
    expect(screen.getByText('2 → 1 records')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /apply consolidation/i }));

    await waitFor(() => {
      expect(
        screen.getByText('User prefers building Python FastAPI backend APIs and services.'),
      ).toBeInTheDocument();
      expect(screen.queryByText('User prefers FastAPI backend APIs.')).not.toBeInTheDocument();
    });
  }, 15_000);

  it('removes a deleted memory immediately from Vector Search results as well as store list', async () => {
    const user = userEvent.setup();
    let dbMemories: BackendMemory[] = [
      {
        id: 'mem-a',
        category: 'semantic',
        content: 'User builds Flutter mobile apps.',
        source: 'Chat',
        source_snippet: 'Flutter chat',
        confidence: 95,
        importance: 85,
        decay_curve: 'persistent',
        related_entities: ['Flutter'],
        embedding_model: 'gemini-embedding-001',
        has_embedding: true,
        created_at: '2026-12-02T10:00:00Z',
        updated_at: '2026-12-02T10:00:00Z',
      },
      {
        id: 'mem-b',
        category: 'semantic',
        content: 'Initially i worked with react',
        source: 'Manual Entry',
        source_snippet: null,
        confidence: 73,
        importance: 60,
        decay_curve: 'logarithmic',
        related_entities: ['frontend'],
        embedding_model: 'gemini-embedding-001',
        has_embedding: true,
        created_at: '2026-12-03T11:35:00Z',
        updated_at: '2026-12-03T11:35:00Z',
      },
    ];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method ?? 'GET';

      if (url.includes('/memories/search')) {
        return new Response(
          JSON.stringify([
            { memory: dbMemories[0], score: 0.58 },
            ...(dbMemories[1] ? [{ memory: dbMemories[1], score: 0.56 }] : []),
          ]),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }

      if (url.includes('/memories/mem-b') && method === 'DELETE') {
        dbMemories = dbMemories.filter((m) => m.id !== 'mem-b');
        return new Response(null, { status: 204 });
      }

      if (url.includes('/related')) {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }

      if (url.includes('/memories?') && method === 'GET') {
        return new Response(JSON.stringify({ items: dbMemories, total: dbMemories.length }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }

      return new Response('{}', { status: 200 });
    });

    render(
      <TooltipProvider>
        <MemoryRouter>
          <MemoryPage />
        </MemoryRouter>
      </TooltipProvider>,
    );

    expect(await screen.findByText('Initially i worked with react')).toBeInTheDocument();

    const searchInput = screen.getByPlaceholderText(/semantic vector search/i);
    await user.type(searchInput, 'Flutter');

    expect(await screen.findByText('56% vector match')).toBeInTheDocument();

    const deleteButtons = screen.getAllByRole('button', { name: 'Delete memory' });
    await user.click(deleteButtons[1]!);

    const confirmButton = await screen.findByRole('button', { name: 'Delete Memory' });
    await user.click(confirmButton);

    await waitFor(() => {
      expect(screen.queryByText('Initially i worked with react')).not.toBeInTheDocument();
      expect(screen.getByText('User builds Flutter mobile apps.')).toBeInTheDocument();
    });
  }, 15_000);
});
