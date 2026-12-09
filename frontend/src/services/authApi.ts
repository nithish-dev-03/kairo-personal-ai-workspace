import { apiRequest } from './apiClient';
import type { PlatformRole, WorkspaceRole } from '@/types';

export interface BackendUser {
  id: string;
  workspace_id: string;
  email: string;
  name: string;
  role: WorkspaceRole;
  platform_role?: PlatformRole;
  platform_roles?: string[];
  workspace_role?: WorkspaceRole;
  permissions?: string[];
  workspace_name: string;
  workspace_slug: string;
  is_active: boolean;
  is_verified: boolean;
  suspended_at?: string | null;
  created_at: string;
  last_login_at: string | null;
}

export interface AuthTokenResponse {
  access_token: string;
  refresh_token: string;
  token_type: 'bearer';
  expires_in: number;
  user: BackendUser;
}

export interface LoginPayload {
  email: string;
  password: string;
}

export interface RegisterPayload {
  email: string;
  password: string;
  name: string;
  workspace_name?: string;
  workspace_slug?: string;
}

export interface ForgotPasswordResponse {
  message: string;
  reset_token?: string | null;
}

export async function registerUser(payload: RegisterPayload): Promise<AuthTokenResponse> {
  return apiRequest<AuthTokenResponse>('/auth/register', {
    method: 'POST',
    body: payload,
    skipAuth: true,
  });
}

export async function loginUser(payload: LoginPayload): Promise<AuthTokenResponse> {
  return apiRequest<AuthTokenResponse>('/auth/login', {
    method: 'POST',
    body: payload,
    skipAuth: true,
  });
}

export async function refreshAuthToken(refreshToken: string): Promise<AuthTokenResponse> {
  return apiRequest<AuthTokenResponse>('/auth/refresh', {
    method: 'POST',
    body: { refresh_token: refreshToken },
    skipAuth: true,
    retryOnUnauthorized: false,
  });
}

export async function logoutUser(refreshToken?: string | null): Promise<void> {
  await apiRequest<void>('/auth/logout', {
    method: 'POST',
    body: { refresh_token: refreshToken ?? null },
    retryOnUnauthorized: false,
  });
}

export async function fetchCurrentAuthUser(): Promise<BackendUser> {
  return apiRequest<BackendUser>('/auth/me');
}

export async function requestPasswordReset(email: string): Promise<ForgotPasswordResponse> {
  return apiRequest<ForgotPasswordResponse>('/auth/forgot-password', {
    method: 'POST',
    body: { email },
    skipAuth: true,
  });
}

export async function confirmPasswordReset(
  token: string,
  newPassword: string,
): Promise<{ message: string }> {
  return apiRequest<{ message: string }>('/auth/reset-password', {
    method: 'POST',
    body: { token, new_password: newPassword },
    skipAuth: true,
  });
}
