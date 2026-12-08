import { create } from 'zustand';
import {
  createConversation as createConversationApi,
  deleteConversation as deleteConversationApi,
  deleteConversationMessage as deleteConversationMessageApi,
  fetchConversation,
  fetchConversations,
  streamChatMessage,
  streamRegenerateChatMessage,
  updateConversation as updateConversationApi,
  updateConversationMessage as updateConversationMessageApi,
  type BackendCitation,
  type BackendConversation,
  type BackendToolCall,
  type ChatToolOptions,
  type StreamCallbacks,
} from '@/services/chatApi';
import {
  cancelConversationCompactionPreview,
  confirmConversationCompaction,
  dismissSmartCompactionRecommendation,
  fetchCompactionHistory,
  fetchConversationContextStatus,
  mapConversationContextStatus,
  previewConversationCompaction,
  restoreCompactionVersion,
  updateActiveCompactionSummary,
} from '@/services/contextApi';
import type {
  AIModelId,
  ChatImageAttachment,
  ChatMessage,
  CitationSource,
  CompactionHistoryItem,
  CompactionPreview,
  Conversation,
  ConversationContextStatus,
  ToolCallBadge,
} from '@/types';
import { useWorkspaceStore } from './useWorkspaceStore';

interface AssistantState {
  conversations: Conversation[];
  activeConversationId: string;
  draftPrompt: string;
  isLoading: boolean;
  isStreaming: boolean;
  error: string | null;
  streamAbortController: AbortController | null;

  // Context Management & Compaction state (server-authoritative + transient preview UI)
  contextStatusByConvId: Record<string, ConversationContextStatus>;
  contextLoadingByConvId: Record<string, boolean>;
  contextErrorByConvId: Record<string, string | null>;
  compactionHistoryByConvId: Record<string, CompactionHistoryItem[]>;
  compactionHistoryLoadingByConvId: Record<string, boolean>;
  sessionSnoozedVersionByConvId: Record<string, number>;
  activePreview: CompactionPreview | null;
  previewModalOpen: boolean;
  previewLoading: boolean;
  previewError: string | null;
  confirmingCompaction: boolean;
  confirmError: string | null;
  updatingSummary: boolean;
  restoringCompactionId: string | null;

  initialize: () => Promise<void>;
  resetAssistant: () => void;
  setActiveConversation: (id: string) => void;
  loadConversationDetail: (id: string) => Promise<void>;
  loadContextStatus: (id: string, modelOverride?: string) => Promise<void>;
  loadCompactionHistory: (id: string) => Promise<void>;
  openCompactionPreview: (
    id: string,
    mode: 'MANUAL' | 'SMART_RECOMMENDATION',
    options?: { regenerate?: boolean },
  ) => Promise<CompactionPreview | null>;
  confirmCompaction: (editedSummary?: string) => Promise<void>;
  cancelCompactionPreview: () => void;
  dismissSmartRecommendation: (id: string) => Promise<void>;
  snoozeSmartRecommendation: (id: string) => void;
  updateActiveSummary: (id: string, summaryText: string) => Promise<void>;
  restoreCompaction: (id: string, compactionId: string) => Promise<void>;
  setDraftPrompt: (prompt: string) => void;
  createConversation: (initialTitle?: string, modelOverride?: string) => Promise<string>;
  renameConversation: (id: string, title: string) => Promise<void>;
  togglePinConversation: (id: string) => Promise<void>;
  deleteConversation: (id: string) => Promise<void>;
  setConversationModel: (id: string, model: AIModelId) => Promise<void>;
  setMessageFeedback: (
    convId: string,
    msgId: string,
    feedback: 'up' | 'down' | null,
  ) => void;
  editMessage: (
    convId: string,
    msgId: string,
    content: string,
    options?: { regenerate?: boolean },
  ) => Promise<void>;
  deleteMessage: (convId: string, msgId: string) => Promise<void>;
  sendMessage: (
    text: string,
    attachments?: ChatImageAttachment[],
    options?: { forceWebSearch?: boolean; approvedActionTokens?: string[] },
  ) => Promise<void>;
  resolvePendingConfirmation: (
    convId: string,
    msgId: string,
    token: string,
    approved: boolean,
    toolName?: string,
  ) => Promise<void>;
  stopStreaming: () => void;
  regenerateLastResponse: () => Promise<void>;
}

function formatTimestamp(value: string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function mapCitations(rawCitations: BackendCitation[] | undefined): CitationSource[] {
  return (rawCitations ?? []).map((c) => ({
    id: c.id,
    label: c.title || c.label,
    type: c.citation_type || c.source_type,
    location: c.location ?? c.domain ?? undefined,
    confidence: c.confidence ?? undefined,
    title: c.title ?? c.label,
    url: c.url ?? undefined,
    snippet: c.snippet ?? undefined,
    source: c.source ?? undefined,
    publishedAt: c.published_at ?? undefined,
    domain: c.domain ?? c.location ?? undefined,
    supportedSegments: c.supported_segments ?? undefined,
  }));
}

function mapToolCalls(rawToolCalls: BackendToolCall[] | undefined): ToolCallBadge[] {
  return (rawToolCalls ?? []).map((tc) => ({
    id: tc.id,
    toolName: tc.tool_name,
    argumentsSummary: tc.arguments_summary,
    durationMs: tc.duration_ms,
    status: 'completed',
  }));
}

function buildChatToolOptions(
  forceWebSearch?: boolean,
  approvedActionTokens?: string[],
): ChatToolOptions {
  const ws = useWorkspaceStore.getState();
  const clientTimezone =
    Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  const webSearchTool = ws.workspaceTools.find((t) => t.id === 'web_search');
  const rawMode = String(webSearchTool?.config?.search_mode ?? '').trim();
  const searchMode =
    rawMode === 'automatic' || rawMode === 'always' || rawMode === 'manual'
      ? rawMode
      : undefined;
  const githubEnabledTools =
    ws.githubDetail?.integration.connection_status === 'connected'
      ? ws.githubDetail.tools
          .filter((t) => t.enabled)
          .map((t) => t.gemini_tool_name)
      : [];
  const enabledBuiltinTools = ws.workspaceTools
    .filter((t) => t.enabled)
    .map((t) => t.id);

  return {
    ...(ws.toolsLoaded || githubEnabledTools.length > 0
      ? { enabledTools: [...enabledBuiltinTools, ...githubEnabledTools] }
      : {}),
    ...(clientTimezone ? { clientTimezone } : {}),
    ...(ws.clientLocation
      ? { clientLocation: ws.clientLocation as Record<string, unknown> }
      : {}),
    ...(searchMode ? { searchMode } : {}),
    ...(forceWebSearch ? { forceWebSearch: true } : {}),
    ...(approvedActionTokens?.length ? { approvedActionTokens } : {}),
  };
}

function mapConversation(apiConversation: BackendConversation): Conversation {
  const messages: ChatMessage[] = (apiConversation.messages ?? []).map((message) => {
    const citations = mapCitations(message.citations);
    const toolCalls = mapToolCalls(message.tool_calls);
    const attachments: ChatImageAttachment[] = (message.attachments ?? []).map((att) => ({
      id: att.id,
      name: att.name,
      mimeType: att.mime_type,
      dataUrl: att.data_url,
    }));

    return {
      id: message.id,
      role: message.role,
      content: message.content,
      timestamp: formatTimestamp(message.created_at),
      model: message.role === 'assistant' ? apiConversation.model : undefined,
      attachments: attachments.length > 0 ? attachments : undefined,
      citations: citations.length > 0 ? citations : undefined,
      toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
      feedback: null,
    };
  });

  const tokenCount = (apiConversation.messages ?? []).reduce(
    (total, message) => {
      const recorded = (message.input_tokens || 0) + (message.output_tokens || 0);
      return total + (recorded > 0 ? recorded : Math.ceil(message.content.length / 4));
    },
    0,
  );

  return {
    id: apiConversation.id,
    sessionId: apiConversation.id.slice(0, 8),
    title: apiConversation.title,
    preview: apiConversation.preview,
    tag: 'Gemini',
    group: 'Today',
    updatedAt: formatTimestamp(apiConversation.updated_at),
    tokenCount,
    version: apiConversation.version ?? 1,
    pinned: apiConversation.pinned,
    model: apiConversation.model as AIModelId,
    messages,
  };
}

function replaceConversation(
  conversations: Conversation[],
  updatedConversation: Conversation,
): Conversation[] {
  return conversations.map((conversation) =>
    conversation.id === updatedConversation.id ? updatedConversation : conversation,
  );
}

export const useAssistantStore = create<AssistantState>((set, get) => ({
  conversations: [],
  activeConversationId: '',
  draftPrompt: '',
  isLoading: false,
  isStreaming: false,
  error: null,
  streamAbortController: null,
  contextStatusByConvId: {},
  contextLoadingByConvId: {},
  contextErrorByConvId: {},
  compactionHistoryByConvId: {},
  compactionHistoryLoadingByConvId: {},
  sessionSnoozedVersionByConvId: {},
  activePreview: null,
  previewModalOpen: false,
  previewLoading: false,
  previewError: null,
  confirmingCompaction: false,
  confirmError: null,
  updatingSummary: false,
  restoringCompactionId: null,

  resetAssistant: () => {
    get().streamAbortController?.abort();
    set({
      conversations: [],
      activeConversationId: '',
      draftPrompt: '',
      isLoading: false,
      isStreaming: false,
      error: null,
      streamAbortController: null,
      contextStatusByConvId: {},
      contextLoadingByConvId: {},
      contextErrorByConvId: {},
      compactionHistoryByConvId: {},
      compactionHistoryLoadingByConvId: {},
      sessionSnoozedVersionByConvId: {},
      activePreview: null,
      previewModalOpen: false,
      previewLoading: false,
      previewError: null,
      confirmingCompaction: false,
      confirmError: null,
      updatingSummary: false,
      restoringCompactionId: null,
    });
  },

  initialize: async () => {
    set({ isLoading: true, error: null });
    try {
      const page = await fetchConversations(0, 50);
      const conversations = page.items.map(mapConversation);
      const activeId = get().activeConversationId;
      const nextActive = conversations.some((c) => c.id === activeId)
        ? activeId
        : conversations[0]?.id ?? '';

      set({
        conversations,
        activeConversationId: nextActive,
        isLoading: false,
      });

      if (nextActive) {
        await get().loadConversationDetail(nextActive);
      }
    } catch (error) {
      set({
        isLoading: false,
        error:
          error instanceof Error ? error.message : 'Unable to load conversations',
      });
    }
  },

  loadConversationDetail: async (id) => {
    try {
      const detail = await fetchConversation(id);
      const mapped = mapConversation(detail);
      set((state) => {
        const nextStatusMap = { ...state.contextStatusByConvId };
        if (detail.context_status) {
          nextStatusMap[id] = mapConversationContextStatus(detail.context_status);
        }
        return {
          conversations: replaceConversation(state.conversations, mapped),
          contextStatusByConvId: nextStatusMap,
        };
      });
    } catch {
      // Keep list preview if detail fetch fails transiently.
    }
  },

  loadContextStatus: async (id, modelOverride) => {
    if (!id) return;
    set((state) => ({
      contextLoadingByConvId: { ...state.contextLoadingByConvId, [id]: true },
      contextErrorByConvId: { ...state.contextErrorByConvId, [id]: null },
    }));
    try {
      const status = await fetchConversationContextStatus(id, modelOverride);
      set((state) => ({
        contextStatusByConvId: { ...state.contextStatusByConvId, [id]: status },
        contextLoadingByConvId: { ...state.contextLoadingByConvId, [id]: false },
      }));
    } catch (err) {
      set((state) => ({
        contextLoadingByConvId: { ...state.contextLoadingByConvId, [id]: false },
        contextErrorByConvId: {
          ...state.contextErrorByConvId,
          [id]: err instanceof Error ? err.message : null,
        },
      }));
    }
  },

  loadCompactionHistory: async (id) => {
    if (!id) return;
    set((state) => ({
      compactionHistoryLoadingByConvId: {
        ...state.compactionHistoryLoadingByConvId,
        [id]: true,
      },
    }));
    try {
      const page = await fetchCompactionHistory(id, 0, 25);
      set((state) => ({
        compactionHistoryByConvId: {
          ...state.compactionHistoryByConvId,
          [id]: page.items,
        },
        compactionHistoryLoadingByConvId: {
          ...state.compactionHistoryLoadingByConvId,
          [id]: false,
        },
      }));
    } catch {
      set((state) => ({
        compactionHistoryLoadingByConvId: {
          ...state.compactionHistoryLoadingByConvId,
          [id]: false,
        },
      }));
    }
  },

  openCompactionPreview: async (id, mode, options) => {
    if (!id || get().previewLoading || get().isStreaming) return null;
    const conv = get().conversations.find((c) => c.id === id);
    set({
      previewLoading: true,
      previewError: null,
      confirmError: null,
      previewModalOpen: true,
    });
    try {
      const preview = await previewConversationCompaction(id, {
        mode,
        model: conv?.model || undefined,
        regenerate: options?.regenerate ?? false,
      });
      if (get().activeConversationId !== id) {
        // User switched away while preview was running; cancel orphan preview silently.
        if (preview.compactionId) {
          void cancelConversationCompactionPreview(id, preview.compactionId).catch(() => undefined);
        }
        set({ previewLoading: false });
        return null;
      }
      set({
        activePreview: preview,
        previewLoading: false,
        previewError: preview.eligible ? null : preview.reasonMessage,
      });
      return preview;
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to generate compaction preview.';
      set({
        previewLoading: false,
        previewError: msg,
      });
      return null;
    }
  },

  confirmCompaction: async (editedSummary) => {
    const preview = get().activePreview;
    if (!preview || !preview.compactionId || get().confirmingCompaction) return;
    const convId = preview.conversationId;
    set({ confirmingCompaction: true, confirmError: null });
    try {
      const result = await confirmConversationCompaction(convId, {
        compaction_id: preview.compactionId,
        expected_conversation_version: preview.conversationVersion,
        confirm: true,
        ...(editedSummary !== undefined && editedSummary.trim() !== preview.proposedSummary.trim()
          ? { edited_summary: editedSummary.trim() }
          : {}),
      });

      set((state) => {
        const nextHistory = [
          result.historyItem,
          ...(state.compactionHistoryByConvId[convId] ?? [])
            .filter((h) => h.id !== result.historyItem.id)
            .map((h) => ({ ...h, isActive: false })),
        ];
        const nextSnoozed = { ...state.sessionSnoozedVersionByConvId };
        delete nextSnoozed[convId];
        return {
          confirmingCompaction: false,
          confirmError: null,
          previewModalOpen: false,
          activePreview: null,
          contextStatusByConvId: {
            ...state.contextStatusByConvId,
            [convId]: result.contextStatus,
          },
          compactionHistoryByConvId: {
            ...state.compactionHistoryByConvId,
            [convId]: nextHistory,
          },
          sessionSnoozedVersionByConvId: nextSnoozed,
          conversations: state.conversations.map((c) =>
            c.id === convId ? { ...c, version: result.conversationVersion } : c,
          ),
        };
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to apply compaction.';
      set({ confirmingCompaction: false, confirmError: msg });
      throw err;
    }
  },

  cancelCompactionPreview: () => {
    const preview = get().activePreview;
    set({
      previewModalOpen: false,
      activePreview: null,
      previewError: null,
      confirmError: null,
    });
    if (preview?.compactionId) {
      void cancelConversationCompactionPreview(
        preview.conversationId,
        preview.compactionId,
      ).catch(() => undefined);
    }
  },

  dismissSmartRecommendation: async (id) => {
    if (!id) return;
    const currentStatus = get().contextStatusByConvId[id];
    const updated = await dismissSmartCompactionRecommendation(
      id,
      currentStatus?.conversationVersion,
    );
    set((state) => ({
      contextStatusByConvId: { ...state.contextStatusByConvId, [id]: updated },
    }));
  },

  snoozeSmartRecommendation: (id) => {
    const ver =
      get().contextStatusByConvId[id]?.conversationVersion ??
      get().conversations.find((c) => c.id === id)?.version ??
      1;
    set((state) => ({
      sessionSnoozedVersionByConvId: {
        ...state.sessionSnoozedVersionByConvId,
        [id]: ver,
      },
    }));
  },

  updateActiveSummary: async (id, summaryText) => {
    set({ updatingSummary: true });
    try {
      const currentVersion = get().contextStatusByConvId[id]?.conversationVersion;
      const updated = await updateActiveCompactionSummary(
        id,
        summaryText,
        currentVersion,
      );
      set((state) => ({
        updatingSummary: false,
        contextStatusByConvId: { ...state.contextStatusByConvId, [id]: updated },
      }));
      void get().loadCompactionHistory(id);
    } catch (err) {
      set({ updatingSummary: false });
      throw err;
    }
  },

  restoreCompaction: async (id, compactionId) => {
    set({ restoringCompactionId: compactionId });
    try {
      const result = await restoreCompactionVersion(id, compactionId);
      set((state) => ({
        restoringCompactionId: null,
        contextStatusByConvId: {
          ...state.contextStatusByConvId,
          [id]: result.contextStatus,
        },
        compactionHistoryByConvId: {
          ...state.compactionHistoryByConvId,
          [id]: (state.compactionHistoryByConvId[id] ?? []).map((item) => ({
            ...item,
            isActive: item.id === result.compactionId,
          })),
        },
        conversations: state.conversations.map((c) =>
          c.id === id ? { ...c, version: result.conversationVersion } : c,
        ),
      }));
    } catch (err) {
      set({ restoringCompactionId: null });
      throw err;
    }
  },

  setActiveConversation: (id) => {
    set({
      activeConversationId: id,
      previewModalOpen: false,
      activePreview: null,
      previewError: null,
      confirmError: null,
    });
    void get().loadConversationDetail(id);
    void get().loadContextStatus(id);
  },

  setDraftPrompt: (prompt) => set({ draftPrompt: prompt }),

  createConversation: async (initialTitle, modelOverride) => {
    const workspaceState = useWorkspaceStore.getState();
    const model =
      modelOverride ||
      workspaceState.getSectionModel('assistant') ||
      workspaceState.provider.selectedModel ||
      workspaceState.availableModels[0]?.id ||
      '';
    if (!model) {
      const error = new Error(
        'Configure a Gemini API key and select a live model in Settings first.',
      );
      set({ error: error.message });
      throw error;
    }

    const conversation = await createConversationApi(
      initialTitle?.trim() || 'New conversation',
      model,
    );
    const mapped = mapConversation(conversation);

    set((state) => ({
      conversations: [mapped, ...state.conversations],
      activeConversationId: mapped.id,
      error: null,
    }));

    return mapped.id;
  },

  renameConversation: async (id, title) => {
    const clean = title.trim();
    if (!clean) return;
    const updated = await updateConversationApi(id, { title: clean });
    set((state) => ({
      conversations: state.conversations.map((c) =>
        c.id === id ? { ...c, title: updated.title } : c,
      ),
    }));
  },

  togglePinConversation: async (id) => {
    const current = get().conversations.find((c) => c.id === id);
    if (!current) return;
    const updated = await updateConversationApi(id, { pinned: !current.pinned });
    set((state) => ({
      conversations: state.conversations.map((c) =>
        c.id === id ? { ...c, pinned: updated.pinned } : c,
      ),
    }));
  },

  deleteConversation: async (id) => {
    await deleteConversationApi(id);
    set((state) => {
      const remaining = state.conversations.filter((c) => c.id !== id);
      const nextActive =
        state.activeConversationId === id
          ? remaining[0]?.id ?? ''
          : state.activeConversationId;
      return {
        conversations: remaining,
        activeConversationId: nextActive,
      };
    });
  },

  setConversationModel: async (id, model) => {
    const updated = await updateConversationApi(id, { model });
    useWorkspaceStore.getState().setSectionModel('assistant', updated.model);
    set((state) => ({
      conversations: state.conversations.map((c) =>
        c.id === id
          ? {
              ...c,
              model: updated.model as AIModelId,
              version: updated.version ?? c.version,
            }
          : c,
      ),
    }));
    void get().loadContextStatus(id, updated.model);
  },

  setMessageFeedback: (convId, msgId, feedback) =>
    set((state) => ({
      conversations: state.conversations.map((conversation) =>
        conversation.id === convId
          ? {
              ...conversation,
              messages: conversation.messages.map((message) =>
                message.id === msgId ? { ...message, feedback } : message,
              ),
            }
          : conversation,
      ),
    })),

  editMessage: async (convId, msgId, content, options) => {
    const clean = content.trim();
    if (!clean || get().isStreaming) return;

    const conversation = get().conversations.find((item) => item.id === convId);
    if (!conversation) return;
    const targetIdx = conversation.messages.findIndex((msg) => msg.id === msgId);
    if (targetIdx === -1 || conversation.messages[targetIdx]?.role !== 'user') return;

    const updated = await updateConversationMessageApi(convId, msgId, clean);
    set((state) => ({
      error: null,
      conversations: state.conversations.map((item) => {
        if (item.id !== convId) return item;
        const nextMessages = item.messages.map((msg) =>
          msg.id === msgId ? { ...msg, content: updated.content } : msg,
        );
        return {
          ...item,
          preview: nextMessages.at(-1)?.content.slice(0, 90) ?? '',
          messages: nextMessages,
        };
      }),
    }));

    const editedConversation = get().conversations.find((item) => item.id === convId);
    const editedMsg = editedConversation?.messages[targetIdx];
    if (options?.regenerate && editedConversation && editedMsg?.role === 'user') {
      await streamRegenerateIntoStore(
        set,
        editedConversation,
        targetIdx,
        msgId,
      );
    } else {
      void get().loadContextStatus(convId);
    }
  },

  deleteMessage: async (convId, msgId) => {
    if (get().isStreaming) return;
    await deleteConversationMessageApi(convId, msgId);
    set((state) => ({
      error: null,
      conversations: state.conversations.map((conversation) => {
        if (conversation.id !== convId) return conversation;
        const remaining = conversation.messages.filter((msg) => msg.id !== msgId);
        return {
          ...conversation,
          preview: remaining.at(-1)?.content.slice(0, 90) ?? '',
          messages: remaining,
        };
      }),
    }));
    void get().loadContextStatus(convId);
  },

  stopStreaming: () => {
    get().streamAbortController?.abort();
    set({ isStreaming: false, streamAbortController: null });
  },

  sendMessage: async (rawText, attachments = [], options) => {
    const text = rawText.trim();
    if (!text && attachments.length === 0) return;

    let conversationId = get().activeConversationId;
    if (!conversationId) {
      conversationId = await get().createConversation(
        text.slice(0, 42) || attachments[0]?.name || 'Image prompt',
      );
    }

    const conversation = get().conversations.find(
      (item) => item.id === conversationId,
    );
    if (!conversation) return;

    const messageText = text;

    const nowLabel = formatTimestamp(new Date().toISOString());
    const optimisticUserMessage: ChatMessage = {
      id: `pending-user-${Date.now()}`,
      role: 'user',
      content: messageText,
      timestamp: nowLabel,
      attachments: attachments.length > 0 ? attachments : undefined,
    };

    const streamingAssistantId = `streaming-assistant-${Date.now()}`;
    const streamingAssistantMessage: ChatMessage = {
      id: streamingAssistantId,
      role: 'assistant',
      content: '',
      timestamp: nowLabel,
      model: conversation.model,
      feedback: null,
    };

    const controller = new AbortController();

    set((state) => ({
      draftPrompt: '',
      isStreaming: true,
      error: null,
      streamAbortController: controller,
      conversations: state.conversations.map((item) =>
        item.id === conversationId
          ? {
              ...item,
              preview: messageText.slice(0, 90),
              messages: [
                ...item.messages,
                optimisticUserMessage,
                streamingAssistantMessage,
              ],
            }
          : item,
      ),
    }));

    try {
      const serializedAttachments = attachments.map((att) => ({
        id: att.id,
        name: att.name,
        mime_type: att.mimeType,
        data_url: att.dataUrl,
      }));
      const doneResponse = await streamChatMessage(
        conversationId,
        messageText,
        conversation.model,
        buildStreamCallbacks(set, conversationId, streamingAssistantId),
        controller.signal,
        {
          ...buildChatToolOptions(
            options?.forceWebSearch,
            options?.approvedActionTokens,
          ),
          ...(serializedAttachments.length > 0
            ? { attachments: serializedAttachments }
            : {}),
        },
      );

      const updatedApiConversation = await fetchConversation(conversationId);
      const updatedConversation = mapConversation(updatedApiConversation);
      const pendingConfirmations = doneResponse.pending_confirmations ?? [];
      if (pendingConfirmations.length > 0) {
        updatedConversation.messages = updatedConversation.messages.map((msg, idx, arr) =>
          msg.id === doneResponse.message_id || idx === arr.length - 1
            ? { ...msg, pendingConfirmations }
            : msg,
        );
      }

      const rawContextStatus =
        updatedApiConversation.context_status ?? doneResponse.context_status ?? null;
      set((state) => ({
        conversations: replaceConversation(state.conversations, updatedConversation),
        isStreaming: false,
        streamAbortController: null,
        contextStatusByConvId: rawContextStatus
          ? {
              ...state.contextStatusByConvId,
              [conversationId]: mapConversationContextStatus(rawContextStatus),
            }
          : state.contextStatusByConvId,
      }));

      // Honor Settings -> Autonomous Memory Extraction when user shares personal facts/preferences
      const ws = useWorkspaceStore.getState();
      if (
        ws.workspaceBootstrapped &&
        ws.preferences.autoExtractMemories &&
        ws.provider.status === 'connected' &&
        text.length >= 20 &&
        /\b(i am|i'm|my name|i live|i prefer|i like|remember|always use|never use|my role|i work)\b/i.test(
          text,
        )
      ) {
        const lastAssistant = updatedConversation.messages
          .slice()
          .reverse()
          .find((m) => m.role === 'assistant');
        const transcript = lastAssistant
          ? `user: ${messageText}\nassistant: ${lastAssistant.content}`
          : `user: ${messageText}`;
        void ws
          .extractMemories({
            text: transcript,
            source: `Auto: ${updatedConversation.title.slice(0, 48)}`,
            model: updatedConversation.model,
          })
          .catch(() => {});
      }
    } catch (error) {
      set((state) => ({
        isStreaming: false,
        streamAbortController: null,
        error: error instanceof Error ? error.message : 'Unable to send message',
        conversations: state.conversations.map((item) =>
          item.id === conversationId
            ? {
                ...item,
                messages: item.messages.filter(
                  (message) =>
                    message.id !== optimisticUserMessage.id &&
                    message.id !== streamingAssistantId,
                ),
              }
            : item,
        ),
      }));
    }
  },

  regenerateLastResponse: async () => {
    const conversation = get().conversations.find(
      (item) => item.id === get().activeConversationId,
    );
    if (!conversation || get().isStreaming) return;

    const lastUserIndex = (() => {
      for (let i = conversation.messages.length - 1; i >= 0; i -= 1) {
        if (conversation.messages[i]?.role === 'user') return i;
      }
      return -1;
    })();
    if (lastUserIndex === -1) return;

    await streamRegenerateIntoStore(set, conversation, lastUserIndex).catch(
      () => undefined,
    );
  },

  resolvePendingConfirmation: async (convId, msgId, token, approved, toolName) => {
    set((state) => ({
      conversations: state.conversations.map((conv) =>
        conv.id === convId
          ? {
              ...conv,
              messages: conv.messages.map((msg) =>
                msg.id === msgId
                  ? {
                      ...msg,
                      pendingConfirmations: (msg.pendingConfirmations ?? []).map((item) =>
                        item.token === token
                          ? { ...item, resolved: approved ? 'approved' : 'dismissed' }
                          : item,
                      ),
                    }
                  : msg,
              ),
            }
          : conv,
      ),
    }));
    if (approved) {
      const label = toolName || 'requested GitHub action';
      await get().sendMessage(
        `Confirmed: please proceed with executing the approved GitHub action (${label}).`,
        [],
        { approvedActionTokens: [token] },
      );
    }
  },
}));

function buildStreamCallbacks(
  set: (
    partial:
      | Partial<AssistantState>
      | ((state: AssistantState) => Partial<AssistantState>),
  ) => void,
  conversationId: string,
  streamingMessageId: string,
): StreamCallbacks {
  return {
    onToolCall: (toolCall) => {
      const mapped = mapToolCalls([toolCall])[0];
      if (!mapped) return;
      set((state) => ({
        conversations: state.conversations.map((item) =>
          item.id === conversationId
            ? {
                ...item,
                messages: item.messages.map((msg) =>
                  msg.id === streamingMessageId
                    ? {
                        ...msg,
                        toolCalls: [...(msg.toolCalls ?? []), mapped],
                      }
                    : msg,
                ),
              }
            : item,
        ),
      }));
    },
    onCitations: (rawCitations) => {
      const citations = mapCitations(rawCitations);
      set((state) => ({
        conversations: state.conversations.map((item) =>
          item.id === conversationId
            ? {
                ...item,
                messages: item.messages.map((msg) =>
                  msg.id === streamingMessageId
                    ? {
                        ...msg,
                        citations: citations.length > 0 ? citations : msg.citations,
                      }
                    : msg,
                ),
              }
            : item,
        ),
      }));
    },
    onConfirmationRequired: (confirmations) => {
      set((state) => ({
        conversations: state.conversations.map((item) =>
          item.id === conversationId
            ? {
                ...item,
                messages: item.messages.map((msg) =>
                  msg.id === streamingMessageId
                    ? {
                        ...msg,
                        pendingConfirmations: confirmations,
                      }
                    : msg,
                ),
              }
            : item,
        ),
      }));
    },
    onDelta: (delta) => {
      set((state) => ({
        conversations: state.conversations.map((item) =>
          item.id === conversationId
            ? {
                ...item,
                messages: item.messages.map((msg) =>
                  msg.id === streamingMessageId
                    ? { ...msg, content: msg.content + delta }
                    : msg,
                ),
              }
            : item,
        ),
      }));
    },
    onDone: (payload) => {
      const citations = mapCitations(payload.citations);
      const toolCalls = mapToolCalls(payload.tool_calls);
      set((state) => ({
        conversations: state.conversations.map((item) =>
          item.id === conversationId
            ? {
                ...item,
                messages: item.messages.map((msg) =>
                  msg.id === streamingMessageId
                    ? {
                        ...msg,
                        id: payload.message_id || msg.id,
                        content: payload.content || msg.content,
                        citations: citations.length > 0 ? citations : undefined,
                        toolCalls:
                          toolCalls.length > 0 ? toolCalls : msg.toolCalls,
                        pendingConfirmations:
                          payload.pending_confirmations && payload.pending_confirmations.length > 0
                            ? payload.pending_confirmations
                            : msg.pendingConfirmations,
                      }
                    : msg,
                ),
              }
            : item,
        ),
      }));
    },
  };
}

async function streamRegenerateIntoStore(
  set: (
    partial:
      | Partial<AssistantState>
      | ((state: AssistantState) => Partial<AssistantState>),
  ) => void,
  conversation: Conversation,
  userMessageIndex: number,
  userMessageId?: string,
): Promise<void> {
  const previousMessages = conversation.messages;
  const baseMessages = conversation.messages.slice(0, userMessageIndex + 1);
  const streamingAssistantId = `streaming-regenerate-${Date.now()}`;
  const streamingAssistantMessage: ChatMessage = {
    id: streamingAssistantId,
    role: 'assistant',
    content: '',
    timestamp: formatTimestamp(new Date().toISOString()),
    model: conversation.model,
    feedback: null,
  };
  const controller = new AbortController();

  set((state) => ({
    isStreaming: true,
    error: null,
    streamAbortController: controller,
    conversations: state.conversations.map((item) =>
      item.id === conversation.id
        ? {
            ...item,
            messages: [...baseMessages, streamingAssistantMessage],
          }
        : item,
    ),
  }));

  try {
    const doneResponse = await streamRegenerateChatMessage(
      conversation.id,
      conversation.model,
      buildStreamCallbacks(set, conversation.id, streamingAssistantId),
      controller.signal,
      userMessageId,
      buildChatToolOptions(),
    );

    const updatedApiConversation = await fetchConversation(conversation.id);
    const updatedConversation = mapConversation(updatedApiConversation);
    const pendingConfirmations = doneResponse.pending_confirmations ?? [];
    if (pendingConfirmations.length > 0) {
      updatedConversation.messages = updatedConversation.messages.map((msg, idx, arr) =>
        msg.id === doneResponse.message_id || idx === arr.length - 1
          ? { ...msg, pendingConfirmations }
          : msg,
      );
    }

    const rawContextStatus =
      updatedApiConversation.context_status ?? doneResponse.context_status ?? null;
    set((state) => ({
      conversations: replaceConversation(state.conversations, updatedConversation),
      isStreaming: false,
      streamAbortController: null,
      contextStatusByConvId: rawContextStatus
        ? {
            ...state.contextStatusByConvId,
            [conversation.id]: mapConversationContextStatus(rawContextStatus),
          }
        : state.contextStatusByConvId,
    }));
  } catch (error) {
    set((state) => ({
      isStreaming: false,
      streamAbortController: null,
      error:
        error instanceof Error ? error.message : 'Unable to regenerate response',
      conversations: state.conversations.map((item) =>
        item.id === conversation.id
          ? { ...item, messages: previousMessages }
          : item,
      ),
    }));
    throw error;
  }
}
