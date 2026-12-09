import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { VoicePage } from '@/features/voice/VoicePage';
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

describe('VoicePage Microphone & Speech Recognition', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useAuthStore.setState({
      status: 'authenticated',
      accessToken: 'jwt-1',
      refreshToken: 'ref-1',
      user: MOCK_USER,
    });
    useWorkspaceStore.setState({
      availableModels: [
        {
          id: 'gemini-3.5-flash-lite',
          name: 'Gemini 3.5 Flash Lite',
          contextWindow: '1049k context',
          latencyTier: 'Fast',
          description: 'Fast model',
        },
      ],
      sectionModels: {
        assistant: 'gemini-3.5-flash-lite',
        voice: 'gemini-3.5-flash-lite',
        dashboard: 'gemini-3.5-flash-lite',
        workflows: 'gemini-3.5-flash-lite',
        knowledge: 'gemini-3.5-flash-lite',
      },
    });
  });

  it('supports continuous browser speech dictation and stops active recognition cleanly', async () => {
    const user = userEvent.setup();
    const stopSpy = vi.fn();
    const mockInstance = {
      continuous: false,
      interimResults: false,
      lang: '',
      onresult: null as ((ev: unknown) => void) | null,
      onerror: null as ((ev: unknown) => void) | null,
      onend: null as (() => void) | null,
      start: vi.fn(),
      stop: () => {
        stopSpy();
        mockInstance.onend?.();
      },
    };

    function MockSpeechRecognition() {
      return mockInstance;
    }

    vi.stubGlobal('SpeechRecognition', MockSpeechRecognition);

    render(
      <MemoryRouter>
        <VoicePage />
      </MemoryRouter>,
    );

    await user.click(screen.getByRole('button', { name: 'Browser Speech' }));
    await user.click(screen.getByRole('button', { name: 'Start dictation' }));

    expect(mockInstance.start).toHaveBeenCalledTimes(1);
    expect(mockInstance.continuous).toBe(true);
    expect(mockInstance.interimResults).toBe(true);

    mockInstance.onresult?.({
      resultIndex: 0,
      results: [{ isFinal: false, 0: { transcript: 'hello kairo' } }],
    });

    await waitFor(() => {
      expect(screen.getByText('hello kairo')).toBeInTheDocument();
    });

    mockInstance.onresult?.({
      resultIndex: 0,
      results: [{ isFinal: true, 0: { transcript: 'Summarize my tasks' } }],
    });

    await waitFor(() => {
      expect(screen.getByLabelText('Captured Transcript')).toHaveValue('Summarize my tasks');
    });

    await user.click(screen.getByRole('button', { name: 'Stop dictation' }));
    expect(stopSpy).toHaveBeenCalledTimes(1);
  });

  it('records audio with MediaRecorder and transcribes via /api/v1/voice/transcribe', async () => {
    const user = userEvent.setup();
    const stopTrack = vi.fn();
    const fakeStream = {
      getTracks: () => [{ stop: stopTrack }],
    } as unknown as MediaStream;

    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockResolvedValue(fakeStream),
      },
    });

    class MockMediaRecorder {
      static isTypeSupported = () => true;
      mimeType = 'audio/webm';
      state: 'inactive' | 'recording' = 'inactive';
      ondataavailable: ((ev: { data: Blob }) => void) | null = null;
      onstop: (() => void) | null = null;
      onerror: (() => void) | null = null;

      start() {
        this.state = 'recording';
        const chunk = new Blob([new Uint8Array(512)], { type: 'audio/webm' });
        this.ondataavailable?.({ data: chunk });
      }
      stop() {
        this.state = 'inactive';
        this.onstop?.();
      }
    }

    vi.stubGlobal('MediaRecorder', MockMediaRecorder);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).endsWith('/voice/transcribe')) {
          return new Response(
            JSON.stringify({
              text: 'Check my knowledge base status',
              model: 'gemini-3.5-flash-lite',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response('{}', { status: 404 });
      }),
    );

    render(
      <MemoryRouter>
        <VoicePage />
      </MemoryRouter>,
    );

    await user.click(screen.getByRole('button', { name: 'Start dictation' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Stop dictation' })).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: 'Stop dictation' }));

    await waitFor(() => {
      expect(screen.getByLabelText('Captured Transcript')).toHaveValue(
        'Check my knowledge base status',
      );
    });
    expect(stopTrack).toHaveBeenCalledTimes(1);
  });
});
