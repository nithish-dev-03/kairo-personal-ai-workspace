import type { PendingToolConfirmation, SearchMode } from '@/types';
import type { BackendConversationContextStatus } from './contextApi';
import { apiRequest, apiStreamRequest } from './apiClient';

export interface BackendCitation {
  id: string;
  label: string;
  source_type: 'document' | 'memory' | 'web';
  location?: string | null;
  confidence?: number | null;
  title?: string | null;
  url?: string | null;
  snippet?: string | null;
  source?: string | null;
  published_at?: string | null;
  citation_type?: 'document' | 'memory' | 'web' | null;
  domain?: string | null;
  supported_segments?: string[];
}

export interface BackendChatAttachment {
  id: string;
  name: string;
  mime_type: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif';
  data_url: string;
}

export interface BackendToolCall {
  id: string;
  tool_name: string;
  arguments_summary: string;
  duration_ms: number;
}

export interface BackendMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  input_tokens: number;
  output_tokens: number;
  citations: BackendCitation[];
  tool_calls?: BackendToolCall[];
  attachments?: BackendChatAttachment[];
  created_at: string;
}

export interface BackendConversation {
  id: string;
  title: string;
  preview: string;
  model: string;
  pinned: boolean;
  version?: number;
  updated_at: string;
  messages: BackendMessage[];
  context_status?: BackendConversationContextStatus | null;
}

export interface ChatResponse {
  message_id: string;
  role: 'assistant';
  content: string;
  model: string;
  usage: {
    input_tokens: number;
    output_tokens: number;
  };
  citations: BackendCitation[];
  tool_calls?: BackendToolCall[];
  pending_confirmations?: PendingToolConfirmation[];
  context_status?: BackendConversationContextStatus | null;
}

export interface ChatToolOptions {
  enabledTools?: string[];
  clientTimezone?: string;
  clientLocation?: Record<string, unknown>;
  searchMode?: SearchMode;
  forceWebSearch?: boolean;
  attachments?: BackendChatAttachment[];
  approvedActionTokens?: string[];
}

export interface StreamCallbacks {
  onDelta: (delta: string) => void;
  onToolCall?: (toolCall: BackendToolCall) => void;
  onCitations?: (citations: BackendCitation[]) => void;
  onConfirmationRequired?: (confirmations: PendingToolConfirmation[]) => void;
  onDone?: (payload: ChatResponse) => void;
}

export async function fetchConversations(
  offset = 0,
  limit = 50,
): Promise<{ items: BackendConversation[]; total: number }> {
  return apiRequest<{ items: BackendConversation[]; total: number }>(
    `/conversations?offset=${offset}&limit=${limit}`,
  );
}

export async function fetchConversation(id: string): Promise<BackendConversation> {
  return apiRequest<BackendConversation>(`/conversations/${encodeURIComponent(id)}`);
}

export async function createConversation(
  title = 'New conversation',
  model = '',
): Promise<BackendConversation> {
  return apiRequest<BackendConversation>('/conversations', {
    method: 'POST',
    body: { title, model },
  });
}

export async function updateConversation(
  id: string,
  patch: { title?: string; pinned?: boolean; model?: string },
): Promise<BackendConversation> {
  return apiRequest<BackendConversation>(`/conversations/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: patch,
  });
}

export async function deleteConversation(id: string): Promise<void> {
  await apiRequest<void>(`/conversations/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function updateConversationMessage(
  conversationId: string,
  messageId: string,
  content: string,
): Promise<BackendMessage> {
  return apiRequest<BackendMessage>(
    `/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}`,
    {
      method: 'PATCH',
      body: { content },
    },
  );
}

export async function deleteConversationMessage(
  conversationId: string,
  messageId: string,
): Promise<void> {
  await apiRequest<void>(
    `/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}`,
    {
      method: 'DELETE',
    },
  );
}

function buildToolPayload(options?: ChatToolOptions): Record<string, unknown> {
  if (!options) return {};
  return {
    ...(options.enabledTools !== undefined ? { enabled_tools: options.enabledTools } : {}),
    ...(options.clientTimezone ? { client_timezone: options.clientTimezone } : {}),
    ...(options.clientLocation ? { client_location: options.clientLocation } : {}),
    ...(options.searchMode ? { search_mode: options.searchMode } : {}),
    ...(options.forceWebSearch ? { force_web_search: true } : {}),
    ...(options.attachments?.length ? { attachments: options.attachments } : {}),
    ...(options.approvedActionTokens?.length
      ? { approved_action_tokens: options.approvedActionTokens }
      : {}),
  };
}

export async function sendChatMessage(
  conversationId: string,
  message: string,
  model?: string,
  signal?: AbortSignal,
  toolOptions?: ChatToolOptions,
): Promise<ChatResponse> {
  return apiRequest<ChatResponse>('/chat', {
    method: 'POST',
    body: {
      conversation_id: conversationId,
      message,
      model: model ?? '',
      ...buildToolPayload(toolOptions),
    },
    signal,
    timeoutMs: 120_000,
  });
}

async function readChatSseStream(
  response: Response,
  fallbackModel: string | undefined,
  callbacks: StreamCallbacks,
): Promise<ChatResponse> {
  if (!response.body) {
    throw new Error('Streaming response body unavailable');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let fullContent = '';
  const collectedToolCalls: BackendToolCall[] = [];
  let finalPayload: ChatResponse | null = null;

  const processEventBlock = (block: string) => {
    const dataLines = block
      .split('\n')
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trim());

    if (dataLines.length === 0) {
      return;
    }

    const parsed = JSON.parse(dataLines.join('\n')) as {
      type: string;
      content?: string;
      detail?: string;
      message_id?: string;
      model?: string;
      usage?: { input_tokens: number; output_tokens: number };
      citations?: BackendCitation[];
      tool_call?: BackendToolCall;
      tool_calls?: BackendToolCall[];
      confirmations?: PendingToolConfirmation[];
      pending_confirmations?: PendingToolConfirmation[];
      context_status?: BackendConversationContextStatus | null;
    };

    if (parsed.type === 'tool_call' && parsed.tool_call) {
      collectedToolCalls.push(parsed.tool_call);
      callbacks.onToolCall?.(parsed.tool_call);
    } else if (parsed.type === 'citations' && Array.isArray(parsed.citations)) {
      callbacks.onCitations?.(parsed.citations);
    } else if (parsed.type === 'confirmation_required' && Array.isArray(parsed.confirmations)) {
      callbacks.onConfirmationRequired?.(parsed.confirmations);
    } else if (parsed.type === 'delta' && parsed.content) {
      fullContent += parsed.content;
      callbacks.onDelta(parsed.content);
    } else if (parsed.type === 'error') {
      throw new Error(parsed.detail || 'Chat stream failed');
    } else if (parsed.type === 'done') {
      finalPayload = {
        message_id: parsed.message_id || `assistant-${Date.now()}`,
        role: 'assistant',
        content: parsed.content ?? fullContent,
        model: parsed.model ?? fallbackModel ?? '',
        usage: parsed.usage ?? { input_tokens: 0, output_tokens: 0 },
        citations: parsed.citations ?? [],
        tool_calls: parsed.tool_calls ?? collectedToolCalls,
        pending_confirmations: parsed.pending_confirmations ?? [],
        context_status: parsed.context_status ?? null,
      };
      callbacks.onDone?.(finalPayload);
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }

    buffer += decoder.decode(value, { stream: true });
    const events = buffer.split('\n\n');
    buffer = events.pop() ?? '';

    for (const block of events) {
      processEventBlock(block);
    }
  }

  if (buffer.trim()) {
    processEventBlock(buffer);
  }

  if (finalPayload) {
    return finalPayload;
  }

  return {
    message_id: `assistant-${Date.now()}`,
    role: 'assistant',
    content: fullContent,
    model: fallbackModel ?? '',
    usage: { input_tokens: 0, output_tokens: 0 },
    citations: [],
    tool_calls: collectedToolCalls,
  };
}

export async function streamChatMessage(
  conversationId: string,
  message: string,
  model: string | undefined,
  callbacks: StreamCallbacks,
  signal?: AbortSignal,
  toolOptions?: ChatToolOptions,
): Promise<ChatResponse> {
  const response = await apiStreamRequest('/chat/stream', {
    method: 'POST',
    body: {
      conversation_id: conversationId,
      message,
      model: model ?? '',
      ...buildToolPayload(toolOptions),
    },
    signal,
  });
  return readChatSseStream(response, model, callbacks);
}

export async function streamRegenerateChatMessage(
  conversationId: string,
  model: string | undefined,
  callbacks: StreamCallbacks,
  signal?: AbortSignal,
  userMessageId?: string,
  toolOptions?: ChatToolOptions,
): Promise<ChatResponse> {
  const response = await apiStreamRequest('/chat/regenerate/stream', {
    method: 'POST',
    body: {
      conversation_id: conversationId,
      model: model ?? '',
      ...(userMessageId ? { user_message_id: userMessageId } : {}),
      ...buildToolPayload(toolOptions),
    },
    signal,
  });
  return readChatSseStream(response, model, callbacks);
}
