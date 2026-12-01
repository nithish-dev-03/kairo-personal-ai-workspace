import { apiRequest } from './apiClient';
import type { DecayCurve, MemoryCategory } from '@/types';

export interface BackendMemory {
  id: string;
  category: MemoryCategory;
  content: string;
  source: string;
  source_snippet: string | null;
  confidence: number;
  importance: number;
  decay_curve: DecayCurve;
  related_entities: string[];
  embedding_model: string | null;
  has_embedding: boolean;
  created_at: string;
  updated_at: string;
}

export interface BackendMemorySearchResult {
  memory: BackendMemory;
  score: number;
}

export interface CreateMemoryPayload {
  category: MemoryCategory;
  content: string;
  source?: string;
  source_snippet?: string | null;
  confidence?: number;
  importance?: number;
  decay_curve?: DecayCurve;
  related_entities?: string[];
}

export type UpdateMemoryPayload = Partial<CreateMemoryPayload>;

export async function fetchMemories(
  offset = 0,
  limit = 100,
): Promise<{ items: BackendMemory[]; total: number }> {
  return apiRequest<{ items: BackendMemory[]; total: number }>(
    `/memories?offset=${offset}&limit=${limit}`,
  );
}

export async function searchMemories(
  query: string,
  limit = 10,
): Promise<BackendMemorySearchResult[]> {
  return apiRequest<BackendMemorySearchResult[]>(
    `/memories/search?q=${encodeURIComponent(query)}&limit=${limit}`,
  );
}

export async function createMemory(payload: CreateMemoryPayload): Promise<BackendMemory> {
  return apiRequest<BackendMemory>('/memories', {
    method: 'POST',
    body: payload,
  });
}

export async function updateMemory(
  id: string,
  payload: UpdateMemoryPayload,
): Promise<BackendMemory> {
  return apiRequest<BackendMemory>(`/memories/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: payload,
  });
}

export async function deleteMemory(id: string): Promise<void> {
  await apiRequest<void>(`/memories/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}
