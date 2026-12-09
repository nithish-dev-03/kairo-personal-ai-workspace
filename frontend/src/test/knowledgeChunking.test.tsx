import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { KnowledgePage } from '@/features/knowledge-base/KnowledgePage';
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

describe('Knowledge Base Pending Upload & Chunking Configuration', () => {
  beforeEach(() => {
    useAuthStore.setState({
      status: 'authenticated',
      accessToken: 'jwt-1',
      refreshToken: 'ref-1',
      user: MOCK_USER,
    });
    useWorkspaceStore.setState({
      collections: [
        {
          id: 'col-1',
          name: 'General Knowledge',
          description: 'Default workspace RAG collection',
          embeddingModel: 'gemini-embedding-001',
          documentCount: 0,
          totalVectors: 0,
          updatedAt: 'just now',
        },
      ],
      documents: [],
      knowledgeLoading: false,
      knowledgeError: null,
      availableModels: [],
    });
  });

  it('stages uploaded files as pending and ingests with configured chunk size & strategy', async () => {
    const user = userEvent.setup();
    let docState = {
      id: 'doc-1',
      collection_id: 'col-1',
      filename: 'architecture.md',
      file_type: 'md' as const,
      size_bytes: 1850,
      status: 'pending' as 'pending' | 'indexed',
      progress: 0,
      error_message: null,
      preview_excerpt: 'Kairo uses pgvector and configurable chunking.',
      chunk_size: 600,
      chunk_overlap: 80,
      chunk_strategy: 'sliding' as 'sliding' | 'paragraph' | 'sentence',
      char_count: 1850,
      created_at: '2026-12-01T12:00:00Z',
      updated_at: '2026-12-01T12:00:00Z',
      chunks: [] as Array<{
        id: string;
        chunk_index: number;
        content: string;
        token_count: number;
        page_or_section: string;
      }>,
    };

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/knowledge/documents/upload')) {
        const body = init?.body as FormData;
        expect(body.get('auto_ingest')).toBe('false');
        return new Response(JSON.stringify(docState), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/knowledge/documents/doc-1/ingest')) {
        const parsed = JSON.parse(String(init?.body)) as {
          chunk_size: number;
          chunk_overlap: number;
          chunk_strategy: 'sliding' | 'paragraph' | 'sentence';
        };
        expect(parsed).toEqual({
          chunk_size: 1000,
          chunk_overlap: 120,
          chunk_strategy: 'paragraph',
        });
        docState = {
          ...docState,
          status: 'indexed',
          progress: 100,
          chunk_size: parsed.chunk_size,
          chunk_overlap: parsed.chunk_overlap,
          chunk_strategy: parsed.chunk_strategy,
          chunks: [
            {
              id: 'chunk-1',
              chunk_index: 1,
              content: 'Indexed chunk with custom 1000 char paragraph strategy.',
              token_count: 8,
              page_or_section: 'Section 1',
            },
          ],
        };
        return new Response(JSON.stringify(docState), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/knowledge/collections')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: 'col-1',
                name: 'General Knowledge',
                description: 'Default workspace RAG collection',
                embedding_model: 'gemini-embedding-001',
                document_count: 1,
                total_vectors: docState.chunks.length,
                created_at: '2026-12-01T12:00:00Z',
                updated_at: '2026-12-01T12:00:00Z',
              },
            ],
            total: 1,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/knowledge/documents')) {
        return new Response(JSON.stringify({ items: [docState], total: 1 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('{}', { status: 404 });
    });

    vi.stubGlobal('fetch', fetchMock);

    const { container } = render(<KnowledgePage />);
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(['Kairo chunking guide'], 'architecture.md', {
      type: 'text/markdown',
    });

    await user.upload(fileInput, file);

    await waitFor(() => {
      expect(screen.getAllByText('architecture.md').length).toBeGreaterThanOrEqual(1);
      expect(screen.getByRole('button', { name: /Start Ingestion/i })).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: '1000' }));
    const overlapInput = screen.getByLabelText('Chunk overlap');
    fireEvent.change(overlapInput, { target: { value: '120' } });
    await user.click(screen.getByRole('button', { name: 'Paragraph' }));
    await user.click(screen.getByRole('button', { name: /Start Ingestion/i }));

    await waitFor(() => {
      expect(
        screen.getByText('Indexed chunk with custom 1000 char paragraph strategy.'),
      ).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Re-chunk & Re-index/i })).toBeInTheDocument();
    });
  });
});
