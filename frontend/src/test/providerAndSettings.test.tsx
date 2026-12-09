import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { SettingsPage } from '@/features/settings/SettingsPage';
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

function renderSettings(path = '/settings?tab=providers') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <TooltipProvider>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/settings" element={<SettingsPage />} />
          </Routes>
        </MemoryRouter>
      </TooltipProvider>
    </QueryClientProvider>,
  );
}

describe('Provider Settings, Live Models, Error & Model Selection', () => {
  beforeEach(() => {
    useAuthStore.setState({
      status: 'authenticated',
      accessToken: 'jwt-1',
      refreshToken: 'ref-1',
      user: MOCK_USER,
    });
    useWorkspaceStore.getState().resetWorkspace();
  });

  it('shows empty unconfigured provider state when no Gemini key exists', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          provider: 'gemini',
          configured: false,
          masked_api_key: null,
          selected_model: null,
          status: 'disconnected',
          last_validated_at: null,
          error_message: null,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );

    await useWorkspaceStore.getState().loadProviderSettings();
    renderSettings('/settings?tab=providers');

    expect(await screen.findByText('No key configured')).toBeInTheDocument();
    expect(useWorkspaceStore.getState().availableModels).toEqual([]);
    expect(screen.getByRole('button', { name: /add api key/i })).toBeInTheDocument();
  });

  it('restores existing masked key and loads live generateContent models', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            provider: 'gemini',
            configured: true,
            masked_api_key: 'AIza...7890',
            selected_model: 'gemini-2.5-flash',
            status: 'connected',
            last_validated_at: '2026-12-01T08:00:00Z',
            error_message: null,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            models: [
              {
                name: 'gemini-2.5-flash',
                display_name: 'Gemini 2.5 Flash',
                description: 'Fast multimodal model',
                input_token_limit: 1048576,
                output_token_limit: 8192,
                supported_generation_methods: ['generateContent'],
              },
              {
                name: 'gemini-2.5-pro',
                display_name: 'Gemini 2.5 Pro',
                description: 'Reasoning model',
                input_token_limit: 1048576,
                output_token_limit: 8192,
                supported_generation_methods: ['generateContent'],
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      );

    await useWorkspaceStore.getState().loadProviderSettings();
    renderSettings('/settings?tab=providers');

    expect(await screen.findByText('AIza...7890')).toBeInTheDocument();
    expect(screen.getByText('Live models discovered (2)')).toBeInTheDocument();
    expect(screen.getByText('gemini-2.5-flash')).toBeInTheDocument();
    expect(screen.getByText('gemini-2.5-pro')).toBeInTheDocument();
  });

  it('shows provider loading state and surfaces upstream provider errors honestly', async () => {
    let resolvePending!: (value: Response) => void;
    const pendingPromise = new Promise<Response>((resolve) => {
      resolvePending = resolve;
    });

    vi.spyOn(globalThis, 'fetch').mockReturnValueOnce(pendingPromise);
    const loadPromise = useWorkspaceStore.getState().loadProviderSettings();
    expect(useWorkspaceStore.getState().providerLoading).toBe(true);

    resolvePending(
      new Response(
        JSON.stringify({
          error: {
            code: 'GEMINI_INVALID_KEY',
            message: 'Google rejected the configured Gemini API key',
            request_id: 'req-err',
          },
        }),
        { status: 502, headers: { 'content-type': 'application/json' } },
      ),
    );
    await loadPromise;

    expect(useWorkspaceStore.getState().providerLoading).toBe(false);
    expect(useWorkspaceStore.getState().providerError).toBe(
      'Google rejected the configured Gemini API key',
    );
  });

  it('persists model selection when switching the default live model', async () => {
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
          description: 'Fast',
        },
        {
          id: 'gemini-2.5-pro',
          name: 'Gemini 2.5 Pro',
          contextWindow: '1049k context',
          latencyTier: 'Reasoning',
          description: 'Reasoning',
        },
      ],
      providerLoaded: true,
      voicesLoaded: true,
    });

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method ?? 'GET';
      if (url.includes('/voice/voices')) {
        return new Response(JSON.stringify({ voices: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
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
              {
                name: 'gemini-2.5-pro',
                display_name: 'Gemini 2.5 Pro',
                description: 'Reasoning',
                input_token_limit: 1048576,
                output_token_limit: 8192,
                supported_generation_methods: ['generateContent'],
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({
          provider: 'gemini',
          configured: true,
          masked_api_key: 'AIza...7890',
          selected_model: method === 'PUT' ? 'gemini-2.5-pro' : 'gemini-2.5-flash',
          status: 'connected',
          last_validated_at: '2026-12-01T08:00:00Z',
          error_message: null,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });

    const user = userEvent.setup();
    renderSettings('/settings?tab=ai-preferences');

    const select = screen.getByLabelText(/default workspace model/i);
    await user.selectOptions(select, 'gemini-2.5-pro');

    await waitFor(() => {
      expect(useWorkspaceStore.getState().provider.selectedModel).toBe('gemini-2.5-pro');
    });
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/settings/providers/gemini'),
      expect.objectContaining({ method: 'PUT' }),
    );
  });

  it('stores separate LLM models per section in localStorage independently', () => {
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
          description: 'Fast',
        },
        {
          id: 'gemini-2.5-pro',
          name: 'Gemini 2.5 Pro',
          contextWindow: '1049k context',
          latencyTier: 'Reasoning',
          description: 'Reasoning',
        },
        {
          id: 'gemini-3.8-flash-tts',
          name: 'Gemini 3.8 Flash TTS',
          contextWindow: '32k context',
          latencyTier: 'Fast',
          description: 'TTS',
        },
      ],
      sectionModels: {},
    });

    const store = useWorkspaceStore.getState();
    expect(store.getSectionModel('tts')).toBe('gemini-3.8-flash-tts');
    store.setSectionModel('assistant', 'gemini-2.5-pro');
    store.setSectionModel('voice', 'gemini-2.5-flash');
    store.setSectionModel('transcribe', 'gemini-2.5-flash');
    store.setSectionModel('tts', 'gemini-3.8-flash-tts');

    expect(useWorkspaceStore.getState().getSectionModel('assistant')).toBe('gemini-2.5-pro');
    expect(useWorkspaceStore.getState().getSectionModel('voice')).toBe('gemini-2.5-flash');
    expect(useWorkspaceStore.getState().getSectionModel('transcribe')).toBe('gemini-2.5-flash');
    expect(useWorkspaceStore.getState().getSectionModel('tts')).toBe('gemini-3.8-flash-tts');
    expect(useWorkspaceStore.getState().getSectionModel('dashboard')).toBe('gemini-2.5-flash');

    const persisted = JSON.parse(window.localStorage.getItem('kairo.section_models') || '{}');
    expect(persisted).toEqual({
      assistant: 'gemini-2.5-pro',
      voice: 'gemini-2.5-flash',
      transcribe: 'gemini-2.5-flash',
      tts: 'gemini-3.8-flash-tts',
    });
  });

  it('loads dynamic Gemini TTS voices and persists selected voice in localStorage', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          voices: [
            {
              id: 'kore',
              display_name: 'Kore',
              language_code: 'en-US',
              accent: 'American',
              gender: 'Female',
              pitch: 'Medium',
              persona: 'Warm',
              description: 'Balanced studio voice',
              voice_type: 'prebuilt',
            },
            {
              id: 'aoede',
              display_name: 'Aoede',
              language_code: 'en-US',
              accent: 'American',
              gender: 'Female',
              pitch: 'High',
              persona: 'Breezy',
              description: 'Crisp expressive voice',
              voice_type: 'prebuilt',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    await useWorkspaceStore.getState().loadAvailableVoices({ languageCode: 'en-US' });

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/voice/voices?language_code=en-US'),
      expect.any(Object),
    );
    expect(useWorkspaceStore.getState().availableVoices.map((v) => v.id)).toEqual([
      'kore',
      'aoede',
    ]);

    useWorkspaceStore.getState().setTtsVoice('aoede');
    expect(useWorkspaceStore.getState().ttsVoice).toBe('aoede');
    expect(window.localStorage.getItem('kairo.tts_voice')).toBe('aoede');
  });

  it('persists memory, notification, appearance, and security settings across modules', async () => {
    window.localStorage.removeItem('kairo.workspace_preferences');
    useWorkspaceStore.getState().resetPreferences();

    useWorkspaceStore.setState({
      user: {
        name: 'Alex Mercer',
        email: 'alex@example.com',
        role: 'Member',
        platformRole: 'USER',
        platformRoles: ['platform_user'],
        workspaceRole: 'Member',
        permissions: [],
        workspaceName: "Alex's Workspace",
        workspaceSlug: 'alex-space',
        avatarInitials: 'AM',
      },
      memories: [
        {
          id: 'mem-1',
          vectorId: 'vec_mem-1',
          category: 'semantic',
          content: 'Prefers FastAPI',
          source: 'Manual',
          sourceSnippet: 'Prefers FastAPI',
          confidence: 0.9,
          importance: 0.8,
          decayCurve: 'logarithmic',
          dimensions: 768,
          embeddingPreview: 'gemini-embedding-001',
          relatedEntities: [],
          updatedAt: 'Today',
        },
      ],
      notifications: [
        {
          id: 'notif-1',
          title: 'Workflow Ready',
          description: 'Pipeline finished',
          timestamp: 'Just now',
          read: false,
          category: 'agent',
        },
      ],
    });

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/settings/providers/gemini')) {
        return new Response(
          JSON.stringify({
            provider: 'gemini',
            configured: false,
            masked_api_key: null,
            selected_model: null,
            status: 'disconnected',
            last_validated_at: null,
            error_message: null,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/memories/reindex')) {
        return new Response(
          JSON.stringify({ reindexed: 1, total: 1 }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/notifications/read-all')) {
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const user = userEvent.setup();
    renderSettings('/settings?tab=memory');

    expect(screen.getByText('Stored Memories')).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Default decay curve'), 'persistent');
    const persistedAfterDecay = JSON.parse(
      window.localStorage.getItem('kairo.workspace_preferences') || '{}',
    );
    expect(persistedAfterDecay.defaultDecayCurve).toBe('persistent');

    await user.click(screen.getByRole('button', { name: /reindex vectors/i }));

    // Notifications module
    await user.click(screen.getByRole('button', { name: /notifications/i }));
    expect(screen.getByText(/1 notification\(s\) stored · 1 unread/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /mark all read/i }));

    // Appearance module (theme colors, density, reduced motion)
    await user.click(screen.getByRole('button', { name: /appearance/i }));
    await user.click(screen.getByRole('button', { name: /emerald obsidian/i }));
    expect(document.documentElement.style.getPropertyValue('--primary')).toBe('#10B981');

    fireEvent.change(screen.getByLabelText('Primary Accent'), {
      target: { value: '#ff5500' },
    });
    expect(document.documentElement.style.getPropertyValue('--primary')).toBe('#FF5500');

    await user.click(screen.getByRole('switch', { name: 'Compact Density' }));
    await user.click(screen.getByRole('switch', { name: 'Reduce UI Motion' }));
    const persistedAppearance = JSON.parse(
      window.localStorage.getItem('kairo.workspace_preferences') || '{}',
    );
    expect(persistedAppearance.compactDensity).toBe(true);
    expect(persistedAppearance.reducedAnimations).toBe(true);
    expect(persistedAppearance.themeColors.primary).toBe('#FF5500');
    expect(persistedAppearance.themeColors.presetId).toBe('custom');

    await user.click(screen.getByRole('button', { name: /reset colors/i }));
    expect(document.documentElement.style.getPropertyValue('--primary')).toBe('#8B5CF6');

    // Security module reset local state
    await user.click(screen.getByRole('button', { name: /^security$/i }));
    expect(screen.getByText('Fernet Credential Encryption')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /reset local state/i }));
    expect(useWorkspaceStore.getState().preferences.compactDensity).toBe(false);
    expect(useWorkspaceStore.getState().preferences.defaultDecayCurve).toBe('logarithmic');
  });

  it('renders workspace and platform roles read-only and omits role from self-service profile updates', async () => {
    useWorkspaceStore.setState({
      user: {
        name: 'Alex Mercer',
        email: 'alex@example.com',
        role: 'Member',
        platformRole: 'USER',
        platformRoles: ['platform_user'],
        workspaceRole: 'Member',
        permissions: [],
        workspaceName: "Alex's Workspace",
        workspaceSlug: 'alex-space',
        avatarInitials: 'AM',
      },
    });

    let capturedBody: Record<string, unknown> | null = null;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/settings/providers/gemini')) {
        return new Response(
          JSON.stringify({
            provider: 'gemini',
            configured: false,
            masked_api_key: null,
            selected_model: null,
            status: 'disconnected',
            last_validated_at: null,
            error_message: null,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.includes('/users/me') && init?.method === 'PUT') {
        capturedBody = JSON.parse(String(init.body || '{}')) as Record<string, unknown>;
        return new Response(
          JSON.stringify({
            ...MOCK_USER,
            name: String(capturedBody.name ?? MOCK_USER.name),
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });

    renderSettings('/settings?tab=profile');

    const platformInput = screen.getByLabelText('Platform Role') as HTMLInputElement;
    expect(platformInput).toBeDisabled();
    expect(platformInput.value).toBe('USER');

    const roleInput = screen.getByLabelText('Workspace Role') as HTMLInputElement;
    expect(roleInput).toBeDisabled();
    expect(roleInput.value).toBe('Member');

    const user = userEvent.setup();
    const nameInput = screen.getByLabelText('Full Name');
    await user.clear(nameInput);
    await user.type(nameInput, 'Alex Updated');
    await user.click(screen.getByRole('button', { name: /save profile/i }));

    await waitFor(() => {
      expect(useWorkspaceStore.getState().user.name).toBe('Alex Updated');
    });
    expect(capturedBody).not.toBeNull();
    expect(capturedBody).not.toHaveProperty('role');
    expect(capturedBody).not.toHaveProperty('platform_role');
  });
});
