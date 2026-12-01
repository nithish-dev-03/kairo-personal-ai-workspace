import { apiRequest } from './apiClient';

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
