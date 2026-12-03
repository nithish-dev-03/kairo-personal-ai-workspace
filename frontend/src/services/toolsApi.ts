import { apiRequest } from './apiClient';

export interface BackendWorkspaceTool {
  id: string;
  name: string;
  description: string;
  category: string;
  enabled: boolean;
  parameters_schema: Record<string, unknown>;
  config: Record<string, unknown>;
  metadata?: Record<string, unknown>;
}

export interface BackendToolTestResponse {
  tool_id: string;
  tool_name: string;
  arguments_summary: string;
  duration_ms: number;
  result: Record<string, unknown>;
}

export async function fetchTools(): Promise<BackendWorkspaceTool[]> {
  return apiRequest<BackendWorkspaceTool[]>('/tools');
}

export async function updateWorkspaceTool(
  toolId: string,
  payload: { enabled?: boolean; config?: Record<string, unknown> },
): Promise<BackendWorkspaceTool> {
  return apiRequest<BackendWorkspaceTool>(`/tools/${encodeURIComponent(toolId)}`, {
    method: 'PATCH',
    body: payload,
  });
}

export async function testWorkspaceTool(
  toolId: string,
  payload: {
    args?: Record<string, unknown>;
    client_timezone?: string;
    client_location?: Record<string, unknown>;
  } = {},
): Promise<BackendToolTestResponse> {
  return apiRequest<BackendToolTestResponse>(
    `/tools/${encodeURIComponent(toolId)}/test`,
    {
      method: 'POST',
      body: {
        args: payload.args ?? {},
        ...(payload.client_timezone ? { client_timezone: payload.client_timezone } : {}),
        ...(payload.client_location ? { client_location: payload.client_location } : {}),
      },
    },
  );
}
