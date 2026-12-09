import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { toast } from 'sonner';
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

describe('Assistant Conversation Mic Transcribe & Speaker TTS', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();

    useAuthStore.setState({
      status: 'authenticated',
      accessToken: 'jwt-1',
      refreshToken: 'ref-1',
      user: MOCK_USER,
    });

    useWorkspaceStore.setState({
      providerLoaded: true,
      providerLoading: false,
      provider: {
        id: 'gemini',
        name: 'Google Gemini',
        description: 'Live provider',
        status: 'connected',
        maskedKey: 'AIza...7890',
        selectedModel: 'gemini-3.5-flash-lite',
        lastValidatedAt: '2026-12-01T08:00:00Z',
      },
      availableModels: [
        {
          id: 'gemini-3.5-flash-lite',
          name: 'Gemini 3.5 Flash Lite',
          contextWindow: '1049k context',
          latencyTier: 'Fast',
          description: 'Fast chat/transcribe model',
        },
        {
          id: 'gemini-3.8-flash-tts',
          name: 'Gemini 3.8 Flash TTS',
          contextWindow: '32k context',
          latencyTier: 'Fast',
          description: 'TTS model',
        },
      ],
      sectionModels: {
        assistant: 'gemini-3.5-flash-lite',
        transcribe: 'gemini-3.5-flash-lite',
        tts: 'gemini-3.8-flash-tts',
      },
      ttsVoice: 'aoede',
    });

    useAssistantStore.setState({
      initialize: vi.fn().mockResolvedValue(undefined),
      isLoading: false,
      isStreaming: false,
      draftPrompt: '',
      activeConversationId: 'conv-1',
      conversations: [
        {
          id: 'conv-1',
          sessionId: 'conv-1',
          title: 'Audio Test Thread',
          preview: 'Hello there',
          model: 'gemini-3.5-flash-lite',
          tag: 'General',
          group: 'Today',
          pinned: false,
          tokenCount: 42,
          updatedAt: 'just now',
          messages: [
            {
              id: 'msg-u1',
              role: 'user',
              content: 'Give me a short status update',
              timestamp: 'just now',
            },
            {
              id: 'msg-a1',
              role: 'assistant',
              content: 'All RAG collections and workspace tasks are synced.',
              model: 'gemini-3.5-flash-lite',
              timestamp: 'just now',
            },
          ],
        },
      ],
    });
  });

  it('transcribes conversation audio using configured transcribe model and plays AI response with configured TTS model', async () => {
    const user = userEvent.setup();
    const stopTrack = vi.fn();
    const playSpy = vi.fn().mockResolvedValue(undefined);
    const pauseSpy = vi.fn();

    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockResolvedValue({
          getTracks: () => [{ stop: stopTrack }],
        }),
      },
    });

    class MockMediaRecorder {
      static isTypeSupported = () => true;
      mimeType = 'audio/webm';
      state: 'inactive' | 'recording' = 'inactive';
      ondataavailable: ((ev: { data: Blob }) => void) | null = null;
      onstop: (() => void) | null = null;
      start() {
        this.state = 'recording';
        this.ondataavailable?.({ data: new Blob([new Uint8Array(512)], { type: 'audio/webm' }) });
      }
      stop() {
        this.state = 'inactive';
        this.onstop?.();
      }
    }

    vi.stubGlobal('MediaRecorder', MockMediaRecorder);
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: vi.fn(() => 'blob:mock-tts-audio'),
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: vi.fn(),
    });
    const mockAudioInstance = {
      play: playSpy,
      pause: pauseSpy,
      onended: null as (() => void) | null,
      onerror: null as (() => void) | null,
    };
    vi.stubGlobal(
      'Audio',
      function MockAudio() {
        return mockAudioInstance;
      },
    );

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/voice/transcribe')) {
        const body = init?.body as FormData;
        expect(body.get('model')).toBe('gemini-3.5-flash-lite');
        return new Response(
          JSON.stringify({
            text: 'Summarize today tasks',
            model: 'gemini-3.5-flash-lite',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/voice/tts')) {
        const parsed = JSON.parse(String(init?.body)) as {
          text: string;
          model: string;
          voice?: string;
        };
        expect(parsed.model).toBe('gemini-3.8-flash-tts');
        expect(parsed.voice).toBe('aoede');
        expect(parsed.text).toBe('All RAG collections and workspace tasks are synced.');
        return new Response(new Uint8Array(64), {
          status: 200,
          headers: { 'Content-Type': 'audio/wav' },
        });
      }
      return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <TooltipProvider>
        <MemoryRouter>
          <AssistantPage />
        </MemoryRouter>
      </TooltipProvider>,
    );

    // 1. Click mic in composer -> records -> click again -> inserts transcript
    await user.click(screen.getByRole('button', { name: 'Record audio prompt' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Stop audio recording' })).toBeInTheDocument();
    });
    await user.click(screen.getByRole('button', { name: 'Stop audio recording' }));

    await waitFor(() => {
      expect(
        screen.getByPlaceholderText(/Ask Kairo anything/i),
      ).toHaveValue('Summarize today tasks');
    });
    expect(stopTrack).toHaveBeenCalledTimes(1);

    // 2. Click Speaker icon on assistant reply -> fetches TTS audio & plays
    const toastErr = vi.spyOn(toast, 'error');
    await user.click(screen.getByRole('button', { name: 'Read response aloud' }));
    await waitFor(() => {
      expect(fetchMock.mock.calls.some((c) => String(c[0]).endsWith('/voice/tts'))).toBe(true);
    });
    expect(toastErr.mock.calls).toEqual([]);
    await waitFor(() => {
      expect(playSpy).toHaveBeenCalledTimes(1);
      expect(screen.getByRole('button', { name: 'Stop speaking response' })).toBeInTheDocument();
    });
  });
});
