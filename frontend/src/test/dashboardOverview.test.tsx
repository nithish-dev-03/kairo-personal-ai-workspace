import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DashboardPage } from '@/features/dashboard/DashboardPage';
import { useAssistantStore } from '@/store/useAssistantStore';
import { useAuthStore } from '@/store/useAuthStore';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('DashboardPage Overview', () => {
  beforeEach(() => {
    useAuthStore.setState({
      status: 'authenticated',
      accessToken: 'jwt-1',
      refreshToken: 'ref-1',
    });

    useWorkspaceStore.setState({
      user: {
        name: 'Nirmal Sing Nithish',
        email: 'nirmal@example.com',
        role: 'Owner',
        platformRole: 'USER',
        platformRoles: ['platform_user'],
        workspaceRole: 'Owner',
        permissions: [],
        workspaceName: "Nirmal's Workspace",
        workspaceSlug: 'nirmal-space',
        avatarInitials: 'NS',
      },
      provider: {
        id: 'gemini',
        name: 'Google Gemini',
        description: 'Live Gemini',
        status: 'connected',
        maskedKey: 'AIza...1234',
        selectedModel: 'gemini-2.5-flash',
        lastValidatedAt: '2026-12-03T10:00:00Z',
      },
      availableModels: [
        {
          id: 'gemma-3-27b-it',
          name: 'Gemma 3 27B IT',
          description: 'Open weights',
          contextWindow: '128k context',
          latencyTier: 'Balanced',
        },
        {
          id: 'gemini-2.5-flash-preview',
          name: 'Gemini 2.5 Flash Preview',
          description: 'Preview',
          contextWindow: '1M context',
          latencyTier: 'Fast',
        },
        {
          id: 'gemini-2.5-flash',
          name: 'Gemini 2.5 Flash',
          description: 'Stable flash',
          contextWindow: '1M context',
          latencyTier: 'Fast',
        },
        {
          id: 'gemini-2.5-pro',
          name: 'Gemini 2.5 Pro',
          description: 'Reasoning',
          contextWindow: '1M context',
          latencyTier: 'Reasoning',
        },
      ],
      tasks: [],
      memories: [
        {
          id: 'mem-1',
          vectorId: 'vec_mem-1',
          category: 'semantic',
          content: 'Prefers FastAPI + React.',
          source: 'Manual',
          sourceSnippet: 'Prefers FastAPI + React.',
          confidence: 0.92,
          importance: 0.8,
          decayCurve: 'logarithmic',
          dimensions: 768,
          embeddingPreview: 'gemini-embedding-001',
          relatedEntities: ['FastAPI'],
          updatedAt: 'Today',
        },
      ],
      collections: [
        {
          id: 'col-1',
          name: 'Engineering Docs',
          description: 'Docs',
          embeddingModel: 'gemini-embedding-001',
          documentCount: 1,
          totalVectors: 35,
          updatedAt: 'Today',
        },
      ],
      documents: [
        {
          id: 'doc-1',
          collectionId: 'col-1',
          filename: 'guide.md',
          fileType: 'md',
          sizeLabel: '12 KB',
          status: 'indexed',
          progress: 100,
          vectorCount: 35,
          uploadedAt: 'Today',
          previewExcerpt: 'Guide excerpt',
          chunkSize: 600,
          chunkOverlap: 80,
          chunkStrategy: 'sliding',
          charCount: 1000,
          chunks: [],
        },
      ],
      workspaceTools: [
        {
          id: 'web_search',
          name: 'Web Search',
          description: 'Google Search Grounding',
          enabled: true,
          category: 'search',
          config: {},
          parametersSchema: {},
        },
      ],
      githubDetail: {
        integration: {
          id: 'gh-1',
          provider: 'github',
          server_name: 'Official GitHub MCP',
          server_endpoint: 'https://api.githubcopilot.com/mcp/',
          transport: 'streamable_http',
          connection_status: 'connected',
          authentication_type: 'pat',
          account_identifier: 'nithish-dev-03',
          account_display_name: 'Nithish',
          account_avatar_url: null,
          readonly_mode: true,
          oauth_configured: false,
          available_tools_count: 26,
          enabled_tools_count: 8,
          last_error: null,
          last_connected_at: null,
          last_verified_at: null,
        },
        tools: [],
        activity: [],
        permissions_summary: {
          access_level: 'read_only',
          readonly_mode: true,
          read_tools_enabled: 8,
          write_tools_enabled: 0,
          admin_tools_enabled: 0,
        },
      },
    });

    useAssistantStore.setState({
      conversations: [
        {
          id: 'conv-1',
          sessionId: 'conv-1',
          title: 'GitHub MCP Architecture',
          preview: 'Connected tools',
          tag: 'Gemini',
          group: 'Today',
          updatedAt: '10:30',
          tokenCount: 4200,
          model: 'gemini-2.5-flash',
          messages: [
            {
              id: 'm1',
              role: 'user',
              content: 'Explain MCP setup',
              timestamp: '10:30',
            },
          ],
        },
      ],
    });
  });

  it('renders live workspace metrics, GitHub MCP status, prioritized Gemini pills, and quick-add task creation', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method ?? 'GET').toUpperCase();

      if (url.endsWith('/workflows') && method === 'GET') {
        return jsonResponse({
          items: [
            {
              id: 'wf-1',
              name: 'Research & Memory Briefing',
              description: 'Combines memories + web search',
              model: 'gemini-2.5-flash',
              nodes: [],
              edges: [],
              enabled: true,
              last_run_status: 'completed',
              last_run_at: '2026-12-03T10:00:00Z',
              created_at: '2026-12-03T10:00:00Z',
              updated_at: '2026-12-03T10:00:00Z',
            },
          ],
          total: 1,
        });
      }

      if (url.endsWith('/tasks') && method === 'POST') {
        const body = JSON.parse(String(init?.body ?? '{}'));
        return jsonResponse({
          id: 'task-created-1',
          title: body.title,
          description: body.description ?? null,
          status: body.status ?? 'today',
          priority: body.priority ?? 'medium',
          due_date: body.due_date ?? null,
          due_time_label: body.due_time_label ?? 'Today',
          reminder: null,
          tags: body.tags ?? ['quick'],
        });
      }

      return jsonResponse({});
    });

    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    );

    expect(screen.getByText('Welcome back, Nirmal')).toBeInTheDocument();
    expect(screen.getByText('GitHub MCP · @nithish-dev-03')).toBeInTheDocument();
    expect(screen.getByText('AI Threads')).toBeInTheDocument();
    expect(screen.getByText('RAG Vectors')).toBeInTheDocument();
    expect(screen.getByText('Scoped Memory')).toBeInTheDocument();
    expect(screen.getByText('GitHub MCP Architecture')).toBeInTheDocument();

    // Stable Gemini models prioritized ahead of Gemma
    expect(screen.getByRole('button', { name: 'Gemini 2.5 Flash' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Gemini 2.5 Pro' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Gemma 3 27B IT' })).not.toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('Research & Memory Briefing')).toBeInTheDocument();
    });

    // Inline quick-add task
    await user.type(screen.getByLabelText('Quick add task'), 'Review PR #14');
    await user.click(screen.getByRole('button', { name: /^add$/i }));

    await waitFor(() => {
      expect(screen.getAllByText('Review PR #14').length).toBeGreaterThanOrEqual(1);
    });
  });
});
