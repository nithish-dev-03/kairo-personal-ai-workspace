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

export interface ExtractMemoriesPayload {
  text?: string;
  conversation_id?: string;
  model?: string;
  source?: string;
}

export interface ExtractMemoriesResponse {
  created: BackendMemory[];
  skipped_duplicates: number;
  model: string;
}

export interface ReindexMemoriesResponse {
  reindexed: number;
  total: number;
}

export interface ConsolidateMemoriesPayload {
  dry_run?: boolean;
  similarity_threshold?: number;
  promote_working?: boolean;
  prune_decayed?: boolean;
  min_retention_score?: number;
  model?: string;
}

export interface ConsolidationMergePreview {
  source_ids: string[];
  source_contents: string[];
  merged_content: string;
  category: MemoryCategory;
  decay_curve: DecayCurve;
  confidence: number;
  importance: number;
  related_entities: string[];
  similarity_score: number;
}

export interface ConsolidationPromotionPreview {
  memory_id: string;
  content: string;
  from_category: MemoryCategory;
  to_category: MemoryCategory;
  to_decay_curve: DecayCurve;
}

export interface ConsolidateMemoriesResponse {
  dry_run: boolean;
  merged_groups: ConsolidationMergePreview[];
  promoted: ConsolidationPromotionPreview[];
  pruned_ids: string[];
  created_memories: BackendMemory[];
  removed_count: number;
  total_before: number;
  total_after: number;
  model: string;
}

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

export async function fetchRelatedMemories(
  id: string,
  limit = 5,
): Promise<BackendMemorySearchResult[]> {
  return apiRequest<BackendMemorySearchResult[]>(
    `/memories/${encodeURIComponent(id)}/related?limit=${limit}`,
  );
}

export async function extractMemories(
  payload: ExtractMemoriesPayload,
): Promise<ExtractMemoriesResponse> {
  return apiRequest<ExtractMemoriesResponse>('/memories/extract', {
    method: 'POST',
    body: payload,
    timeoutMs: 90_000,
  });
}

export async function reindexMemories(force = false): Promise<ReindexMemoriesResponse> {
  return apiRequest<ReindexMemoriesResponse>(`/memories/reindex?force=${force}`, {
    method: 'POST',
    timeoutMs: 90_000,
  });
}

export async function consolidateMemories(
  payload: ConsolidateMemoriesPayload,
): Promise<ConsolidateMemoriesResponse> {
  return apiRequest<ConsolidateMemoriesResponse>('/memories/consolidate', {
    method: 'POST',
    body: payload,
    timeoutMs: 90_000,
  });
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
