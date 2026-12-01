import { useEffect, useRef, useState } from 'react';
import { transcribeVoiceAudio } from '@/services/voiceApi';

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

interface SpeechRecognitionInstanceLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

interface UseAudioRecorderOptions {
  model: string;
  language?: string;
  onTranscript: (text: string) => void;
  onError?: (message: string) => void;
}

function pickAudioMimeType(): string {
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

function getSpeechConstructor(): (new () => SpeechRecognitionInstanceLike) | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as Record<string, unknown>;
  const ctor = win.SpeechRecognition ?? win.webkitSpeechRecognition;
  return typeof ctor === 'function'
    ? (ctor as new () => SpeechRecognitionInstanceLike)
    : null;
}

/**
 * Reusable microphone capture hook that records user speech via MediaRecorder
 * and transcribes it using the configured Gemini transcribe model (with browser
 * SpeechRecognition fallback when MediaRecorder is unavailable).
 */
export function useAudioRecorder({
  model,
  language = 'en-US',
  onTranscript,
  onError,
}: UseAudioRecorderOptions) {
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const recognitionRef = useRef<SpeechRecognitionInstanceLike | null>(null);

  const onTranscriptRef = useRef(onTranscript);
  const onErrorRef = useRef(onError);
  const modelRef = useRef(model);
  onTranscriptRef.current = onTranscript;
  onErrorRef.current = onError;
  modelRef.current = model;

  function releaseMediaStream() {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
  }

  useEffect(() => {
    return () => {
      recognitionRef.current?.abort?.();
      recognitionRef.current = null;
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
      recorderRef.current = null;
      releaseMediaStream();
    };
  }, []);

  async function toggleRecording() {
    if (transcribing) return;

    if (recording) {
      setRecording(false);
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
      if (recognitionRef.current) {
        recognitionRef.current.stop();
        recognitionRef.current = null;
      }
      return;
    }

    const canRecordMedia =
      typeof navigator !== 'undefined' &&
      Boolean(navigator.mediaDevices?.getUserMedia) &&
      typeof MediaRecorder !== 'undefined';

    if (canRecordMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        streamRef.current = stream;

        const mimeType = pickAudioMimeType();
        const recorder = mimeType
          ? new MediaRecorder(stream, { mimeType })
          : new MediaRecorder(stream);
        chunksRef.current = [];
        recorderRef.current = recorder;

        recorder.ondataavailable = (event: BlobEvent) => {
          if (event.data && event.data.size > 0) {
            chunksRef.current.push(event.data);
          }
        };

        recorder.onerror = () => {
          setRecording(false);
          releaseMediaStream();
          onErrorRef.current?.('Microphone recording failed. Check audio permissions.');
        };

        recorder.onstop = () => {
          const recordedType = recorder.mimeType || mimeType || 'audio/webm';
          const blob = new Blob(chunksRef.current, { type: recordedType });
          chunksRef.current = [];
          recorderRef.current = null;
          releaseMediaStream();

          if (blob.size < 200) {
            onErrorRef.current?.('Recording was empty. Speak before stopping.');
            return;
          }

          void (async () => {
            setTranscribing(true);
            try {
              const result = await transcribeVoiceAudio(blob, {
                model: modelRef.current || undefined,
                language,
              });
              const clean = result.text.trim();
              if (!clean) {
                onErrorRef.current?.('No clear speech detected in recording.');
                return;
              }
              onTranscriptRef.current(clean);
            } catch (err) {
              onErrorRef.current?.(
                err instanceof Error ? err.message : 'Unable to transcribe audio.',
              );
            } finally {
              setTranscribing(false);
            }
          })();
        };

        recorder.start(250);
        setRecording(true);
        return;
      } catch (err) {
        releaseMediaStream();
        onErrorRef.current?.(
          err instanceof Error ? err.message : 'Unable to access microphone.',
        );
        return;
      }
    }

    const RecognitionCtor = getSpeechConstructor();
    if (!RecognitionCtor) {
      onErrorRef.current?.('Microphone recording is unavailable in this browser.');
      return;
    }

    const recognition = new RecognitionCtor();
    recognition.lang = language;
    recognition.continuous = true;
    recognition.interimResults = false;
    recognition.onresult = (event) => {
      const startIndex = event.resultIndex ?? 0;
      const parts: string[] = [];
      for (let i = startIndex; i < event.results.length; i += 1) {
        const piece = (event.results[i]?.[0]?.transcript ?? '').trim();
        if (piece) parts.push(piece);
      }
      if (parts.length > 0) {
        onTranscriptRef.current(parts.join(' '));
      }
    };
    recognition.onerror = () => {
      setRecording(false);
      recognitionRef.current = null;
      onErrorRef.current?.('Speech recognition failed or microphone permission was denied.');
    };
    recognition.onend = () => {
      setRecording(false);
      recognitionRef.current = null;
    };

    recognitionRef.current = recognition;
    setRecording(true);
    recognition.start();
  }

  return {
    recording,
    transcribing,
    toggleRecording,
  };
}
