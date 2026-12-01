import { apiRequest } from './apiClient';
import type { NotificationCategory } from '@/types';

export interface BackendNotification {
  id: string;
  title: string;
  description: string;
  category: NotificationCategory;
  read: boolean;
  action_route: string | null;
  created_at: string;
}

export async function fetchNotifications(
  offset = 0,
  limit = 100,
): Promise<{ items: BackendNotification[]; total: number }> {
  return apiRequest<{ items: BackendNotification[]; total: number }>(
    `/notifications?offset=${offset}&limit=${limit}`,
  );
}

export async function markNotificationRead(id: string): Promise<{ id: string; read: boolean }> {
  return apiRequest<{ id: string; read: boolean }>(
    `/notifications/${encodeURIComponent(id)}/read`,
    {
      method: 'PATCH',
    },
  );
}

export async function markAllNotificationsRead(): Promise<void> {
  await apiRequest<void>('/notifications/read-all', {
    method: 'POST',
  });
}

export async function clearNotifications(): Promise<void> {
  await apiRequest<void>('/notifications', {
    method: 'DELETE',
  });
}
