/**
 * Future FastAPI Integration Contracts
 * ------------------------------------
 * This module documents the clean boundary between Kairo's React frontend and
 * the FastAPI backend you will build later. No live HTTP calls are executed here.
 */

import type {
  AIProviderConfig,
  Conversation,
  KnowledgeDocument,
  MemoryRecord,
  TaskItem,
} from '@/types';

export interface KairoApiServiceContract {
  // Auth: POST /api/v1/auth/login, /register, /forgot-password, /reset-password
  getSessionUser(): Promise<{ email: string; name: string } | null>;

  // Assistant: GET/POST /api/v1/conversations + SSE /api/v1/chat/stream
  listConversations(): Promise<Conversation[]>;

  // Memory: GET/POST/PATCH/DELETE /api/v1/memories
  listMemories(): Promise<MemoryRecord[]>;

  // Knowledge Base: POST /api/v1/knowledge/documents (multipart upload + indexing status)
  listDocuments(): Promise<KnowledgeDocument[]>;

  // Tasks: GET/POST/PATCH/DELETE /api/v1/tasks
  listTasks(): Promise<TaskItem[]>;

  // AI Providers: PUT /api/v1/settings/providers/gemini
  getProviderStatus(): Promise<AIProviderConfig>;
}

export const FUTURE_FASTAPI_BASE_URL =
  import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8000/api/v1';
