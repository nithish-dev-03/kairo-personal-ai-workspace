import { apiRequest, apiStreamRequest } from './apiClient';

export interface VoiceTranscribeResponse {
  text: string;
  model: string;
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
    timeoutMs: 60_000,
    signal: options?.signal,
  });
  return response.blob();
}
