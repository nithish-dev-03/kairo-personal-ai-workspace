import { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, MessageSquare, Sparkles, Volume2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { PageHeader } from '@/components/common/page-header';
import { StatusBadge } from '@/components/common/status-badge';
import { PageContainer } from '@/components/layout/page-container';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { LoadingSpinner } from '@/components/ui/loading';
import { cn } from '@/lib/utils';
import { transcribeVoiceAudio } from '@/services/voiceApi';
import { useAssistantStore } from '@/store/useAssistantStore';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal?: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex?: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error?: string;
}

interface SpeechRecognitionInstanceLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

type CaptureMode = 'gemini' | 'browser';

const LANGUAGE_OPTIONS = [
  { value: 'en-US', label: 'English (US)' },
  { value: 'en-IN', label: 'English (India)' },
  { value: 'en-GB', label: 'English (UK)' },
  { value: 'es-ES', label: 'Spanish' },
  { value: 'fr-FR', label: 'French' },
  { value: 'de-DE', label: 'German' },
  { value: 'ja-JP', label: 'Japanese' },
] as const;

function getSpeechConstructor(): (new () => SpeechRecognitionInstanceLike) | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as Record<string, unknown>;
  const ctor = win.SpeechRecognition ?? win.webkitSpeechRecognition;
  return typeof ctor === 'function'
    ? (ctor as new () => SpeechRecognitionInstanceLike)
    : null;
}

function pickRecorderMimeType(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
    'audio/mp4',
  ];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type)) ?? '';
}

function describeSpeechError(code?: string): string {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Browser speech permission was blocked. Allow microphone access or use Gemini Mic mode.';
    case 'audio-capture':
      return 'No working microphone input device was detected.';
    case 'no-speech':
      return 'No speech was detected by browser speech recognition. Check your mic or try Gemini Mic mode.';
    case 'network':
      return 'Browser speech service is unreachable (network error). Switch to Gemini Mic mode for reliable transcription.';
    default:
      return 'Browser speech capture failed. Try Gemini Mic mode or check microphone permissions.';
  }
}

export function VoicePage() {
  const navigate = useNavigate();
  const availableModels = useWorkspaceStore((s) => s.availableModels);
  const voiceModel = useWorkspaceStore((s) => s.getSectionModel('voice'));
  const setSectionModel = useWorkspaceStore((s) => s.setSectionModel);
  const createConversation = useAssistantStore((s) => s.createConversation);
  const sendMessage = useAssistantStore((s) => s.sendMessage);

  const micRecorderSupported =
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof MediaRecorder !== 'undefined';
  const speechSupported = Boolean(getSpeechConstructor());

  const [captureMode, setCaptureMode] = useState<CaptureMode>(
    micRecorderSupported ? 'gemini' : 'browser',
  );
  const [language, setLanguage] = useState<string>('en-US');
  const [listening, setListening] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [transcript, setTranscript] = useState('');
  const [interimTranscript, setInterimTranscript] = useState('');
  const [statusNote, setStatusNote] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionInstanceLike | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<BlobPart[]>([]);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const peakLevelRef = useRef<number>(0);

  function cleanupAudioMeterAndStream() {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    setMicLevel(0);
  }

  useEffect(() => {
    return () => {
      recognitionRef.current?.abort?.();
      recognitionRef.current = null;
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      mediaRecorderRef.current = null;
      cleanupAudioMeterAndStream();
    };
  }, []);

  function startAudioMeter(stream: MediaStream) {
    const AudioCtx =
      typeof window !== 'undefined'
        ? (window.AudioContext ??
            (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)
        : undefined;
    if (!AudioCtx) return;

    try {
      const ctx = new AudioCtx();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      audioCtxRef.current = ctx;

      const data = new Uint8Array(analyser.fftSize);
      const tick = () => {
        analyser.getByteTimeDomainData(data);
        let sumSq = 0;
        for (let i = 0; i < data.length; i += 1) {
          const normalized = (data[i] - 128) / 128;
          sumSq += normalized * normalized;
        }
        const rms = Math.sqrt(sumSq / data.length);
        const levelPct = Math.min(100, Math.round(rms * 350));
        if (levelPct > peakLevelRef.current) {
          peakLevelRef.current = levelPct;
        }
        setMicLevel(levelPct);
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch {
      // Optional visual meter; ignore if Web Audio fails
    }
  }

  async function startGeminiMicCapture() {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setStatusNote(
        'Microphone recording (MediaRecorder) is unavailable in this browser context. Check HTTPS/localhost permissions.',
      );
      return;
    }

    setStatusNote(null);
    setInterimTranscript('');
    peakLevelRef.current = 0;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      mediaStreamRef.current = stream;
      startAudioMeter(stream);

      const mimeType = pickRecorderMimeType();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
      audioChunksRef.current = [];
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (event: BlobEvent) => {
        if (event.data && event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      recorder.onerror = () => {
        setListening(false);
        cleanupAudioMeterAndStream();
        setStatusNote('Microphone recording failed. Verify OS/browser mic permissions.');
      };

      recorder.onstop = () => {
        const recordedType = recorder.mimeType || mimeType || 'audio/webm';
        const blob = new Blob(audioChunksRef.current, { type: recordedType });
        const peakObserved = peakLevelRef.current;
        audioChunksRef.current = [];
        mediaRecorderRef.current = null;
        cleanupAudioMeterAndStream();

        if (blob.size < 200) {
          setStatusNote('Recording was empty. Speak into your microphone before stopping.');
          return;
        }

        void (async () => {
          setTranscribing(true);
          try {
            const res = await transcribeVoiceAudio(blob, {
              model: voiceModel || undefined,
              language,
            });
            const spoken = res.text.trim();
            if (!spoken) {
              setStatusNote(
                peakObserved < 2
                  ? 'No microphone input signal detected. Check your active OS input device or mic mute switch.'
                  : 'No clear speech was detected in the recording. Try speaking closer to the microphone.',
              );
              return;
            }
            setTranscript((prev) => (prev ? `${prev} ${spoken}` : spoken));
          } catch (error) {
            setStatusNote(
              error instanceof Error
                ? error.message
                : 'Audio transcription failed. Check Gemini settings.',
            );
          } finally {
            setTranscribing(false);
          }
        })();
      };

      recorder.start(250);
      setListening(true);
    } catch (error) {
      cleanupAudioMeterAndStream();
      const name = error instanceof Error ? error.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setStatusNote('Microphone permission denied. Allow microphone access in your browser.');
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setStatusNote('No microphone input device found on this system.');
      } else {
        setStatusNote(
          error instanceof Error ? error.message : 'Unable to access microphone device.',
        );
      }
    }
  }

  function startBrowserSpeechCapture() {
    const RecognitionCtor = getSpeechConstructor();
    if (!RecognitionCtor) {
      setStatusNote(
        'Browser speech recognition is unavailable in this browser. Use Gemini Mic mode instead.',
      );
      return;
    }

    const recognition = new RecognitionCtor();
    recognition.lang = language;
    recognition.continuous = true;
    recognition.interimResults = true;

    recognition.onresult = (event) => {
      const startIndex = event.resultIndex ?? 0;
      const finals: string[] = [];
      const interims: string[] = [];

      for (let i = startIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        const piece = (result?.[0]?.transcript ?? '').trim();
        if (!piece) continue;
        if (result.isFinal === false) {
          interims.push(piece);
        } else {
          finals.push(piece);
        }
      }

      if (finals.length > 0) {
        const joined = finals.join(' ');
        setTranscript((prev) => (prev ? `${prev} ${joined}` : joined));
      }
      setInterimTranscript(interims.join(' '));
    };

    recognition.onerror = (event) => {
      setListening(false);
      setInterimTranscript('');
      recognitionRef.current = null;
      setStatusNote(describeSpeechError(event?.error));
    };

    recognition.onend = () => {
      setListening(false);
      setInterimTranscript('');
      recognitionRef.current = null;
    };

    recognitionRef.current = recognition;
    setStatusNote(null);
    setInterimTranscript('');
    setListening(true);
    try {
      recognition.start();
    } catch (error) {
      setListening(false);
      recognitionRef.current = null;
      setStatusNote(
        error instanceof Error ? error.message : 'Unable to start browser speech recognition.',
      );
    }
  }

  function handleStopCapture() {
    setListening(false);
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    if (recognitionRef.current) {
      recognitionRef.current.stop();
      recognitionRef.current = null;
    }
  }

  function handleToggleDictation() {
    if (transcribing) return;
    if (listening) {
      handleStopCapture();
      return;
    }
    if (captureMode === 'gemini') {
      void startGeminiMicCapture();
    } else {
      startBrowserSpeechCapture();
    }
  }

  async function handleSendToAssistant() {
    const clean = [transcript.trim(), interimTranscript.trim()].filter(Boolean).join(' ').trim();
    if (!clean) return;
    try {
      await createConversation(clean.slice(0, 42), voiceModel);
      navigate('/assistant');
      await sendMessage(clean);
    } catch (error) {
      setStatusNote(
        error instanceof Error ? error.message : 'Configure Gemini in Settings first',
      );
    }
  }

  const badgeLabel = transcribing
    ? 'Transcribing'
    : listening
      ? 'Listening'
      : captureMode === 'gemini'
        ? micRecorderSupported
          ? 'Gemini Mic Ready'
          : 'Mic Unavailable'
        : speechSupported
          ? 'Browser Speech Ready'
          : 'Not Supported';

  const badgeTone = transcribing
    ? 'warning'
    : listening
      ? 'active'
      : (captureMode === 'gemini' ? micRecorderSupported : speechSupported)
        ? 'success'
        : 'warning';

  return (
    <PageContainer>
      <PageHeader
        eyebrow="Voice Dictation"
        eyebrowIcon={<Mic className="h-3.5 w-3.5" />}
        title="Voice Interface"
        description="Capture microphone speech directly with Gemini audio transcription or browser speech recognition."
        actions={
          <StatusBadge
            label={badgeLabel}
            tone={badgeTone}
            pulse={listening || transcribing}
          />
        }
      />

      <Card className="bg-sidebar p-6 space-y-5 max-w-3xl">
        {/* Capture Mode Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle pb-4">
          <div className="inline-flex rounded-lg border border-border bg-surface p-1">
            <button
              type="button"
              disabled={listening || transcribing}
              onClick={() => {
                setCaptureMode('gemini');
                setStatusNote(null);
              }}
              className={cn(
                'rounded-md px-3 py-1.5 font-mono text-xs transition-colors',
                captureMode === 'gemini'
                  ? 'bg-primary text-primary-foreground'
                  : 'text-secondary-foreground hover:text-foreground',
              )}
            >
              Gemini Mic (Reliable)
            </button>
            <button
              type="button"
              disabled={listening || transcribing}
              onClick={() => {
                setCaptureMode('browser');
                setStatusNote(null);
              }}
              className={cn(
                'rounded-md px-3 py-1.5 font-mono text-xs transition-colors',
                captureMode === 'browser'
                  ? 'bg-primary text-primary-foreground'
                  : 'text-secondary-foreground hover:text-foreground',
              )}
            >
              Browser Speech
            </button>
          </div>

          <select
            aria-label="Speech language"
            value={language}
            disabled={listening || transcribing}
            onChange={(e) => setLanguage(e.target.value)}
            className="h-8 rounded-lg border border-border bg-surface px-2.5 font-mono text-xs text-foreground focus:border-primary focus:outline-none"
          >
            {LANGUAGE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col items-center gap-4 py-3 text-center">
          <button
            type="button"
            disabled={transcribing}
            onClick={handleToggleDictation}
            className={cn(
              'flex h-20 w-20 items-center justify-center rounded-full border transition-all disabled:opacity-60',
              listening
                ? 'border-primary bg-primary text-primary-foreground shadow-lg'
                : 'border-border bg-surface text-primary hover:bg-surface-elevated',
            )}
            aria-label={listening ? 'Stop dictation' : 'Start dictation'}
          >
            {transcribing ? (
              <LoadingSpinner size="lg" />
            ) : listening ? (
              <MicOff className="h-7 w-7" />
            ) : (
              <Mic className="h-7 w-7" />
            )}
          </button>

          {captureMode === 'gemini' && listening && (
            <div className="w-full max-w-xs space-y-1">
              <div className="flex items-center justify-between font-mono text-[10px] text-secondary-foreground">
                <span className="inline-flex items-center gap-1">
                  <Volume2 className="h-3 w-3 text-primary" />
                  Mic Input Level
                </span>
                <span>{micLevel}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-surface">
                <div
                  className="h-full bg-primary transition-all duration-75"
                  style={{ width: `${Math.max(4, micLevel)}%` }}
                />
              </div>
            </div>
          )}

          <div className="space-y-1">
            <p className="text-sm font-medium text-foreground">
              {transcribing
                ? 'Transcribing recorded audio with Gemini...'
                : listening
                  ? captureMode === 'gemini'
                    ? 'Recording microphone audio... click again to stop and transcribe'
                    : 'Listening continuously... click again to stop'
                  : captureMode === 'gemini'
                    ? 'Click the microphone to record audio for Gemini transcription'
                    : speechSupported
                      ? 'Click the microphone to start live browser speech dictation'
                      : 'Browser Web Speech unavailable — switch to Gemini Mic above'}
            </p>
            <p className="font-mono text-xs text-secondary-foreground">
              Voice target model: {voiceModel || 'Configure Gemini in Settings'}
            </p>
            <div className="pt-2 flex justify-center w-full max-w-full">
              <select
                aria-label="Voice model"
                value={voiceModel}
                onChange={(e) => setSectionModel('voice', e.target.value)}
                className="h-9 max-w-full rounded-lg border border-border bg-surface px-3 font-mono text-xs text-foreground focus:border-primary focus:outline-none"
              >
                {availableModels.length === 0 && (
                  <option value={voiceModel}>
                    {voiceModel || 'Configure Gemini key in Settings'}
                  </option>
                )}
                {availableModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.contextWindow})
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {statusNote && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3.5 py-2.5 text-xs text-warning">
            <span>{statusNote}</span>
            {captureMode === 'browser' && micRecorderSupported && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => {
                  setCaptureMode('gemini');
                  setStatusNote(null);
                }}
              >
                Switch to Gemini Mic
              </Button>
            )}
          </div>
        )}

        {interimTranscript && (
          <div className="rounded-lg border border-primary/30 bg-primary-muted/20 px-3 py-2 text-xs text-foreground">
            <span className="font-mono text-[10px] uppercase tracking-wider text-primary mr-2">
              Hearing:
            </span>
            {interimTranscript}
          </div>
        )}

        <div className="space-y-2">
          <label
            htmlFor="voice-transcript"
            className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground"
          >
            Captured Transcript
          </label>
          <textarea
            id="voice-transcript"
            rows={4}
            value={transcript}
            onChange={(e) => setTranscript(e.target.value)}
            placeholder="Your dictated, transcribed, or typed voice prompt appears here..."
            className="w-full rounded-lg border border-border bg-surface p-3 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button
            variant="secondary"
            onClick={() => {
              setTranscript('');
              setInterimTranscript('');
            }}
            disabled={!transcript && !interimTranscript}
          >
            Clear
          </Button>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" onClick={() => navigate('/assistant')}>
              <MessageSquare className="h-4 w-4" />
              <span>Open Assistant</span>
            </Button>
            <Button
              onClick={() => void handleSendToAssistant()}
              disabled={(!transcript.trim() && !interimTranscript.trim()) || transcribing}
            >
              <Sparkles className="h-4 w-4" />
              <span>Send to Gemini</span>
            </Button>
          </div>
        </div>
      </Card>
    </PageContainer>
  );
}
