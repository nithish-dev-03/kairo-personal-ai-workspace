import { apiRequest } from './apiClient';
import type { ChunkStrategy, DocumentStatus } from '@/types';

export interface BackendCollection {
  id: string;
  name: string;
  description: string;
  embedding_model: string | null;
  document_count: number;
  total_vectors: number;
  created_at: string;
  updated_at: string;
}

export interface BackendKnowledgeChunk {
  id: string;
  chunk_index: number;
  content: string;
  token_count: number;
  page_or_section: string;
}

export interface BackendDocument {
  id: string;
  collection_id: string;
  filename: string;
  file_type: 'pdf' | 'md' | 'csv' | 'txt' | 'docx';
  size_bytes: number;
  status: DocumentStatus;
  progress: number;
  error_message: string | null;
  preview_excerpt: string;
  chunk_size: number;
  chunk_overlap: number;
  chunk_strategy: ChunkStrategy;
  char_count: number;
  created_at: string;
  updated_at: string;
  chunks: BackendKnowledgeChunk[];
}

export interface BackendKnowledgeSearchResult {
  chunk_id: string;
  document_id: string;
  filename: string;
  page_or_section: string;
  content: string;
  score: number;
}

export async function fetchCollections(
  offset = 0,
  limit = 100,
): Promise<{ items: BackendCollection[]; total: number }> {
  return apiRequest<{ items: BackendCollection[]; total: number }>(
    `/knowledge/collections?offset=${offset}&limit=${limit}`,
  );
}

export async function createCollection(payload: {
  name: string;
  description?: string;
}): Promise<BackendCollection> {
  return apiRequest<BackendCollection>('/knowledge/collections', {
    method: 'POST',
    body: payload,
  });
}

export async function deleteCollection(id: string): Promise<void> {
  await apiRequest<void>(`/knowledge/collections/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function fetchDocuments(
  collectionId?: string,
  offset = 0,
  limit = 100,
): Promise<{ items: BackendDocument[]; total: number }> {
  const params = new URLSearchParams({
    offset: String(offset),
    limit: String(limit),
  });
  if (collectionId) {
    params.set('collection_id', collectionId);
  }
  return apiRequest<{ items: BackendDocument[]; total: number }>(
    `/knowledge/documents?${params.toString()}`,
  );
}

export async function createDocument(payload: {
  collection_id: string;
  filename: string;
  file_type: 'pdf' | 'md' | 'csv' | 'txt' | 'docx';
  content: string;
  auto_ingest?: boolean;
  chunk_size?: number;
  chunk_overlap?: number;
  chunk_strategy?: ChunkStrategy;
}): Promise<BackendDocument> {
  return apiRequest<BackendDocument>('/knowledge/documents', {
    method: 'POST',
    body: payload,
    timeoutMs: 60_000,
  });
}

export async function uploadDocumentFile(
  collectionId: string,
  file: File,
  options?: {
    autoIngest?: boolean;
    chunkSize?: number;
    chunkOverlap?: number;
    chunkStrategy?: ChunkStrategy;
  },
): Promise<BackendDocument> {
  const formData = new FormData();
  formData.append('collection_id', collectionId);
  formData.append('file', file);
  formData.append('auto_ingest', String(options?.autoIngest ?? true));
  if (options?.chunkSize !== undefined) {
    formData.append('chunk_size', String(options.chunkSize));
  }
  if (options?.chunkOverlap !== undefined) {
    formData.append('chunk_overlap', String(options.chunkOverlap));
  }
  if (options?.chunkStrategy !== undefined) {
    formData.append('chunk_strategy', options.chunkStrategy);
  }
  return apiRequest<BackendDocument>('/knowledge/documents/upload', {
    method: 'POST',
    body: formData,
    timeoutMs: 120_000,
  });
}

export async function ingestDocument(
  documentId: string,
  config: {
    chunk_size: number;
    chunk_overlap: number;
    chunk_strategy: ChunkStrategy;
  },
): Promise<BackendDocument> {
  return apiRequest<BackendDocument>(
    `/knowledge/documents/${encodeURIComponent(documentId)}/ingest`,
    {
      method: 'POST',
      body: config,
      timeoutMs: 120_000,
    },
  );
}

export async function deleteDocument(id: string): Promise<void> {
  await apiRequest<void>(`/knowledge/documents/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function searchKnowledge(
  query: string,
  collectionId?: string,
  limit = 8,
): Promise<BackendKnowledgeSearchResult[]> {
  const params = new URLSearchParams({
    q: query,
    limit: String(limit),
  });
  if (collectionId) {
    params.set('collection_id', collectionId);
  }
  return apiRequest<BackendKnowledgeSearchResult[]>(
    `/knowledge/search?${params.toString()}`,
  );
}
