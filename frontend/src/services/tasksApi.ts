import { apiRequest } from './apiClient';
import type { TaskPriority, TaskStatus } from '@/types';

export interface BackendTask {
  id: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  due_date: string | null;
  due_time_label: string | null;
  reminder: string | null;
  tags: string[];
  created_at: string;
  updated_at: string;
}

export interface CreateTaskPayload {
  title: string;
  description?: string | null;
  status?: TaskStatus;
  priority?: TaskPriority;
  due_date?: string | null;
  due_time_label?: string | null;
  reminder?: string | null;
  tags?: string[];
}

export type UpdateTaskPayload = Partial<CreateTaskPayload>;

export async function fetchTasks(
  offset = 0,
  limit = 100,
): Promise<{ items: BackendTask[]; total: number }> {
  return apiRequest<{ items: BackendTask[]; total: number }>(
    `/tasks?offset=${offset}&limit=${limit}`,
  );
}

export async function createTask(payload: CreateTaskPayload): Promise<BackendTask> {
  return apiRequest<BackendTask>('/tasks', {
    method: 'POST',
    body: payload,
  });
}

export async function updateTask(
  id: string,
  payload: UpdateTaskPayload,
): Promise<BackendTask> {
  return apiRequest<BackendTask>(`/tasks/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: payload,
  });
}

export async function deleteTask(id: string): Promise<void> {
  await apiRequest<void>(`/tasks/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}
