import { apiRequest } from './apiClient';

export type GitHubConnectionStatus =
  | 'not_connected'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'auth_required'
  | 'error';

export type GitHubPermissionLevel = 'read' | 'write' | 'admin';

export interface BuiltInIntegrationSummary {
  id: string;
  name: string;
  description: string;
  category: string;
  status: 'connected' | 'active' | 'disconnected' | 'warning' | 'error';
  detail: string;
}

export interface GitHubIntegrationSummary {
  id: string | null;
  provider: 'github';
  server_name: string;
  server_endpoint: string;
  transport: string;
  connection_status: GitHubConnectionStatus;
  authentication_type: string | null;
  account_identifier: string;
  account_display_name: string;
  account_avatar_url: string | null;
  readonly_mode: boolean;
  oauth_configured: boolean;
  available_tools_count: number;
  enabled_tools_count: number;
  last_error: string | null;
  last_connected_at: string | null;
  last_verified_at: string | null;
}

export interface GitHubDiscoveredTool {
  id: string;
  integration_id: string;
  tool_name: string;
  gemini_tool_name: string;
  description: string;
  input_schema: Record<string, unknown>;
  category: string;
  enabled: boolean;
  permission: GitHubPermissionLevel;
  is_readonly: boolean;
  requires_confirmation: boolean;
  annotations: Record<string, unknown>;
  discovered_at: string;
}

export interface GitHubActivityEntry {
  id: string;
  tool_name: string;
  permission: GitHubPermissionLevel;
  status: 'success' | 'failed' | 'awaiting_confirmation' | 'rejected';
  summary: string;
  duration_ms: number;
  created_at: string;
}

export interface GitHubPermissionsSummary {
  access_level: 'not_connected' | 'read_only' | 'read_and_write';
  readonly_mode: boolean;
  read_tools_enabled: number;
  write_tools_enabled: number;
  admin_tools_enabled: number;
}

export interface GitHubIntegrationDetailResponse {
  integration: GitHubIntegrationSummary;
  tools: GitHubDiscoveredTool[];
  activity: GitHubActivityEntry[];
  permissions_summary: GitHubPermissionsSummary;
}

export interface IntegrationsOverviewResponse {
  built_in: BuiltInIntegrationSummary[];
  github: GitHubIntegrationSummary;
  oauth_configured: boolean;
  mcp_endpoint: string;
}

export interface GitHubOAuthAuthorizeResponse {
  configured: boolean;
  authorize_url: string | null;
  message: string;
}

export interface GitHubVerifyResponse {
  verified: boolean;
  integration: GitHubIntegrationSummary;
  discovered_tools_count: number;
  message: string;
}

export async function fetchIntegrationsOverview(): Promise<IntegrationsOverviewResponse> {
  return apiRequest<IntegrationsOverviewResponse>('/integrations');
}

export async function fetchGitHubIntegration(): Promise<GitHubIntegrationDetailResponse> {
  return apiRequest<GitHubIntegrationDetailResponse>('/integrations/github');
}

export async function connectGitHubPat(
  token: string,
  readonlyMode = true,
): Promise<GitHubIntegrationDetailResponse> {
  return apiRequest<GitHubIntegrationDetailResponse>('/integrations/github/connect', {
    method: 'POST',
    body: {
      token,
      readonly_mode: readonlyMode,
    },
    timeoutMs: 45_000,
  });
}

export async function authorizeGitHubOAuth(
  returnTo?: string,
): Promise<GitHubOAuthAuthorizeResponse> {
  const qs = returnTo ? `?return_to=${encodeURIComponent(returnTo)}` : '';
  return apiRequest<GitHubOAuthAuthorizeResponse>(`/integrations/github/oauth/authorize${qs}`);
}

export async function completeGitHubOAuthCallback(
  code: string,
  state: string,
  readonlyMode = true,
): Promise<GitHubIntegrationDetailResponse> {
  const params = new URLSearchParams({
    code,
    state,
    readonly_mode: String(readonlyMode),
  });
  return apiRequest<GitHubIntegrationDetailResponse>(
    `/integrations/github/oauth/callback?${params.toString()}`,
    { timeoutMs: 45_000 },
  );
}

export async function verifyGitHubIntegration(): Promise<GitHubVerifyResponse> {
  return apiRequest<GitHubVerifyResponse>('/integrations/github/verify', {
    method: 'POST',
    timeoutMs: 35_000,
  });
}

export async function discoverGitHubTools(): Promise<GitHubVerifyResponse> {
  return apiRequest<GitHubVerifyResponse>('/integrations/github/discover-tools', {
    method: 'POST',
    timeoutMs: 45_000,
  });
}

export async function updateGitHubTool(
  toolId: string,
  enabled: boolean,
): Promise<GitHubDiscoveredTool> {
  return apiRequest<GitHubDiscoveredTool>(
    `/integrations/github/tools/${encodeURIComponent(toolId)}`,
    {
      method: 'PATCH',
      body: { enabled },
    },
  );
}

export async function bulkUpdateGitHubTools(
  action: 'enable_readonly' | 'disable_all',
  readonlyMode?: boolean,
): Promise<GitHubIntegrationDetailResponse> {
  return apiRequest<GitHubIntegrationDetailResponse>('/integrations/github/tools/bulk', {
    method: 'POST',
    body: {
      action,
      ...(readonlyMode !== undefined ? { readonly_mode: readonlyMode } : {}),
    },
  });
}

export async function updateGitHubSettings(
  readonlyMode: boolean,
): Promise<GitHubIntegrationDetailResponse> {
  return apiRequest<GitHubIntegrationDetailResponse>('/integrations/github/settings', {
    method: 'PATCH',
    body: { readonly_mode: readonlyMode },
  });
}

export async function disconnectGitHubIntegration(): Promise<GitHubIntegrationSummary> {
  return apiRequest<GitHubIntegrationSummary>('/integrations/github/disconnect', {
    method: 'POST',
  });
}
