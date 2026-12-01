import { apiRequest } from './apiClient';

export interface BackendProviderSettings {
  provider: string;
  configured: boolean;
  masked_api_key: string | null;
  selected_model: string | null;
  status: 'connected' | 'disconnected' | 'error';
  last_validated_at: string | null;
  error_message?: string | null;
}

export interface BackendProviderTestResult {
  provider: string;
  status: 'connected' | 'error';
  message: string;
  last_validated_at: string | null;
}

export interface GoogleModelResponse {
  name: string;
  display_name: string;
  description: string;
  input_token_limit: number | null;
  output_token_limit: number | null;
  supported_generation_methods: string[];
}

export async function fetchProviderSettings(): Promise<BackendProviderSettings> {
  return apiRequest<BackendProviderSettings>('/settings/providers/gemini');
}

export async function saveProviderApiKey(
  apiKey: string,
  selectedModel?: string,
): Promise<BackendProviderSettings> {
  return apiRequest<BackendProviderSettings>('/settings/providers/gemini', {
    method: 'PUT',
    body: {
      api_key: apiKey,
      selected_model: selectedModel || undefined,
    },
  });
}

export async function updateSelectedProviderModel(
  selectedModel: string,
): Promise<BackendProviderSettings> {
  return apiRequest<BackendProviderSettings>('/settings/providers/gemini', {
    method: 'PUT',
    body: {
      selected_model: selectedModel,
    },
  });
}

export async function removeProviderApiKey(): Promise<void> {
  await apiRequest<void>('/settings/providers/gemini', {
    method: 'DELETE',
  });
}

export async function testProviderConnection(): Promise<BackendProviderTestResult> {
  return apiRequest<BackendProviderTestResult>('/settings/providers/gemini/test', {
    method: 'POST',
  });
}

export async function fetchGoogleModels(): Promise<GoogleModelResponse[]> {
  const payload = await apiRequest<{ models: GoogleModelResponse[] }>(
    '/settings/providers/gemini/models',
  );
  return payload.models;
}
