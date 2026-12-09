import { apiRequest } from './apiClient';
import type { BackendUser } from './authApi';
import type { WorkspaceRole } from '@/types';

export interface UpdateUserPayload {
  name?: string;
  role?: WorkspaceRole;
  workspace_name?: string;
  workspace_slug?: string;
}

export async function fetchCurrentUser(): Promise<BackendUser> {
  return apiRequest<BackendUser>('/users/me');
}

export async function updateCurrentUser(payload: UpdateUserPayload): Promise<BackendUser> {
  return apiRequest<BackendUser>('/users/me', {
    method: 'PUT',
    body: payload,
  });
}
