import { apiRequest, apiStreamRequest } from './apiClient';
import type { GeminiVoiceOption } from '@/types';

export interface VoiceTranscribeResponse {
  text: string;
  model: string;
}

interface BackendGeminiVoice {
  id: string;
  display_name: string;
  language_code: string;
  accent: string;
  gender: string;
  pitch: string;
  persona: string;
  description: string;
  voice_type: string;
}

export async function fetchGeminiVoices(options?: {
  languageCode?: string;
  search?: string;
  pageSize?: number;
}): Promise<GeminiVoiceOption[]> {
  const params = new URLSearchParams();
  if (options?.languageCode) {
    params.set('language_code', options.languageCode);
  }
  if (options?.search) {
    params.set('search', options.search);
  }
  params.set('page_size', String(options?.pageSize ?? 120));
  const payload = await apiRequest<{ voices: BackendGeminiVoice[] }>(
    `/voice/voices?${params.toString()}`,
    { timeoutMs: 20_000 },
  );
  return payload.voices.map((v) => ({
    id: v.id,
    displayName: v.display_name || v.id,
    languageCode: v.language_code,
    accent: v.accent,
    gender: v.gender,
    pitch: v.pitch,
    persona: v.persona,
    description: v.description,
    voiceType: v.voice_type,
  }));
}

export async function transcribeVoiceAudio(
  audioBlob: Blob,
  options?: {
    model?: string;
    language?: string;
  },
): Promise<VoiceTranscribeResponse> {
  const formData = new FormData();
  const mime = (audioBlob.type || 'audio/webm').split(';')[0] || 'audio/webm';
  const ext = mime.split('/')[1] || 'webm';
  formData.append('audio', audioBlob, `recording.${ext}`);
  if (options?.model) {
    formData.append('model', options.model);
  }
  if (options?.language) {
    formData.append('language', options.language);
  }

  return apiRequest<VoiceTranscribeResponse>('/voice/transcribe', {
    method: 'POST',
    body: formData,
    timeoutMs: 60_000,
  });
}

export async function synthesizeVoiceSpeech(
  text: string,
  options?: {
    model?: string;
    voice?: string;
    signal?: AbortSignal;
  },
): Promise<Blob> {
  const response = await apiStreamRequest('/voice/tts', {
    method: 'POST',
    headers: {
      Accept: 'audio/wav, */*',
    },
    body: {
      text,
      model: options?.model ?? '',
      voice: options?.voice ?? 'Kore',
    },
    timeoutMs: 90_000,
    signal: options?.signal,
  });
  return response.blob();
}
