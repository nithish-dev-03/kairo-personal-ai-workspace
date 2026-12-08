import type {
  ActiveCompactionSummary,
  CompactionAffectedMessage,
  CompactionHistoryItem,
  CompactionLifecycleState,
  CompactionPreview,
  ContextManagementSettings,
  ConversationContextStatus,
} from '@/types';
import { apiRequest } from './apiClient';

export interface BackendContextSettings {
  manual_min_pct: number;
  smart_threshold_pct: number;
  target_usage_pct: number;
  smart_recommendations_enabled: boolean;
  updated_at?: string | null;
}

export interface BackendActiveCompactionSummary {
  compaction_id: string;
  summary_text: string;
  is_user_edited: boolean;
  compacted_turn_count: number;
  compacted_message_count: number;
  retained_message_count: number;
  before_tokens: number;
  after_tokens: number;
  saved_tokens: number;
  before_usage_pct: number;
  after_usage_pct: number;
  summary_tokens: number;
  source_start_message_id?: string | null;
  source_end_message_id?: string | null;
  model_used: string;
  compaction_type: string;
  completed_at?: string | null;
}

export interface BackendConversationContextStatus {
  conversation_id: string;
  conversation_version: number;
  provider: string;
  model: string;
  model_context_capacity: number;
  reserved_output_tokens: number;
  safety_margin: number;
  effective_input_budget: number;
  budget_source: 'provider_catalog' | 'model_family_estimate' | 'conservative_fallback';
  estimated_input_tokens: number;
  provider_reported_input_tokens?: number | null;
  measurement_type: 'estimated' | 'hybrid_calibrated' | 'provider_reported';
  usage_pct: number;
  breakdown: {
    system_tokens: number;
    summary_tokens: number;
    history_tokens: number;
    tools_tokens: number;
    rag_tokens: number;
    attachment_tokens: number;
    total_projected_tokens: number;
  };
  lifecycle_state: CompactionLifecycleState;
  decision_reason: string;
  decision_explanation: string;
  manual_eligible: boolean;
  manual_ineligible_reason?: string | null;
  smart_recommended: boolean;
  smart_dismissed: boolean;
  approaching_hard_limit: boolean;
  eligible_turn_count: number;
  total_turn_count: number;
  settings: BackendContextSettings;
  active_summary?: BackendActiveCompactionSummary | null;
}

export interface BackendCompactionAffectedMessage {
  id: string;
  role: 'user' | 'assistant';
  content_preview: string;
  created_at: string;
  token_estimate: number;
  has_attachments: boolean;
  has_tool_calls: boolean;
}

export interface BackendCompactionPreview {
  compaction_id?: string | null;
  eligible: boolean;
  reason_code: string;
  reason_message: string;
  mode: 'MANUAL' | 'SMART_RECOMMENDATION';
  status: CompactionLifecycleState;
  conversation_id: string;
  conversation_version: number;
  model_used: string;
  budget_source: 'provider_catalog' | 'model_family_estimate' | 'conservative_fallback';
  effective_input_budget: number;
  before_tokens: number;
  after_tokens: number;
  estimated_saved_tokens: number;
  before_usage_pct: number;
  after_usage_pct: number;
  compacted_turn_count: number;
  compacted_message_count: number;
  retained_turn_count: number;
  retained_message_count: number;
  proposed_summary: string;
  has_existing_user_edited_summary: boolean;
  affected_messages: BackendCompactionAffectedMessage[];
  retained_messages: BackendCompactionAffectedMessage[];
  confirmation_required: boolean;
  hierarchical_used: boolean;
}

export interface BackendCompactionHistoryItem {
  id: string;
  conversation_id: string;
  compaction_type: string;
  status: string;
  summary_text: string;
  edited_summary_text?: string | null;
  is_user_edited: boolean;
  is_active: boolean;
  source_start_message_id?: string | null;
  source_end_message_id?: string | null;
  source_message_ids: string[];
  compacted_turn_count: number;
  compacted_message_count: number;
  retained_message_count: number;
  before_tokens: number;
  after_tokens: number;
  saved_tokens: number;
  before_usage_pct: number;
  after_usage_pct: number;
  effective_input_budget: number;
  model_used: string;
  provider_used: string;
  target_usage_pct: number;
  trigger_threshold_pct?: number | null;
  conversation_version_before: number;
  conversation_version_after?: number | null;
  failure_reason_code?: string | null;
  created_at: string;
  completed_at?: string | null;
}

export interface BackendCompactionConfirmResponse {
  compaction_id: string;
  status: CompactionLifecycleState;
  conversation_id: string;
  conversation_version: number;
  context_status: BackendConversationContextStatus;
  history_item: BackendCompactionHistoryItem;
}

export function mapContextSettings(raw: BackendContextSettings): ContextManagementSettings {
  return {
    manualMinPct: raw.manual_min_pct,
    smartThresholdPct: raw.smart_threshold_pct,
    targetUsagePct: raw.target_usage_pct,
    smartRecommendationsEnabled: raw.smart_recommendations_enabled,
    updatedAt: raw.updated_at ?? null,
  };
}

function mapActiveSummary(
  raw: BackendActiveCompactionSummary | null | undefined,
): ActiveCompactionSummary | null {
  if (!raw) return null;
  return {
    compactionId: raw.compaction_id,
    summaryText: raw.summary_text,
    isUserEdited: raw.is_user_edited,
    compactedTurnCount: raw.compacted_turn_count,
    compactedMessageCount: raw.compacted_message_count,
    retainedMessageCount: raw.retained_message_count,
    beforeTokens: raw.before_tokens,
    afterTokens: raw.after_tokens,
    savedTokens: raw.saved_tokens,
    beforeUsagePct: raw.before_usage_pct,
    afterUsagePct: raw.after_usage_pct,
    summaryTokens: raw.summary_tokens,
    sourceStartMessageId: raw.source_start_message_id ?? null,
    sourceEndMessageId: raw.source_end_message_id ?? null,
    modelUsed: raw.model_used,
    compactionType: raw.compaction_type,
    completedAt: raw.completed_at ?? null,
  };
}

export function mapConversationContextStatus(
  raw: BackendConversationContextStatus,
): ConversationContextStatus {
  return {
    conversationId: raw.conversation_id,
    conversationVersion: raw.conversation_version,
    provider: raw.provider,
    model: raw.model,
    modelContextCapacity: raw.model_context_capacity,
    reservedOutputTokens: raw.reserved_output_tokens,
    safetyMargin: raw.safety_margin,
    effectiveInputBudget: raw.effective_input_budget,
    budgetSource: raw.budget_source,
    estimatedInputTokens: raw.estimated_input_tokens,
    providerReportedInputTokens: raw.provider_reported_input_tokens ?? null,
    measurementType: raw.measurement_type,
    usagePct: raw.usage_pct,
    breakdown: {
      systemTokens: raw.breakdown.system_tokens,
      summaryTokens: raw.breakdown.summary_tokens,
      historyTokens: raw.breakdown.history_tokens,
      toolsTokens: raw.breakdown.tools_tokens,
      ragTokens: raw.breakdown.rag_tokens,
      attachmentTokens: raw.breakdown.attachment_tokens,
      totalProjectedTokens: raw.breakdown.total_projected_tokens,
    },
    lifecycleState: raw.lifecycle_state,
    decisionReason: raw.decision_reason,
    decisionExplanation: raw.decision_explanation,
    manualEligible: raw.manual_eligible,
    manualIneligibleReason: raw.manual_ineligible_reason ?? null,
    smartRecommended: raw.smart_recommended,
    smartDismissed: raw.smart_dismissed,
    approachingHardLimit: raw.approaching_hard_limit,
    eligibleTurnCount: raw.eligible_turn_count,
    totalTurnCount: raw.total_turn_count,
    settings: mapContextSettings(raw.settings),
    activeSummary: mapActiveSummary(raw.active_summary),
  };
}

function mapAffectedMessage(raw: BackendCompactionAffectedMessage): CompactionAffectedMessage {
  return {
    id: raw.id,
    role: raw.role,
    contentPreview: raw.content_preview,
    createdAt: raw.created_at,
    tokenEstimate: raw.token_estimate,
    hasAttachments: raw.has_attachments,
    hasToolCalls: raw.has_tool_calls,
  };
}

export function mapCompactionPreview(raw: BackendCompactionPreview): CompactionPreview {
  return {
    compactionId: raw.compaction_id ?? null,
    eligible: raw.eligible,
    reasonCode: raw.reason_code,
    reasonMessage: raw.reason_message,
    mode: raw.mode,
    status: raw.status,
    conversationId: raw.conversation_id,
    conversationVersion: raw.conversation_version,
    modelUsed: raw.model_used,
    budgetSource: raw.budget_source,
    effectiveInputBudget: raw.effective_input_budget,
    beforeTokens: raw.before_tokens,
    afterTokens: raw.after_tokens,
    estimatedSavedTokens: raw.estimated_saved_tokens,
    beforeUsagePct: raw.before_usage_pct,
    afterUsagePct: raw.after_usage_pct,
    compactedTurnCount: raw.compacted_turn_count,
    compactedMessageCount: raw.compacted_message_count,
    retainedTurnCount: raw.retained_turn_count,
    retainedMessageCount: raw.retained_message_count,
    proposedSummary: raw.proposed_summary,
    hasExistingUserEditedSummary: raw.has_existing_user_edited_summary,
    affectedMessages: (raw.affected_messages ?? []).map(mapAffectedMessage),
    retainedMessages: (raw.retained_messages ?? []).map(mapAffectedMessage),
    confirmationRequired: raw.confirmation_required,
    hierarchicalUsed: raw.hierarchical_used,
  };
}

export function mapCompactionHistoryItem(raw: BackendCompactionHistoryItem): CompactionHistoryItem {
  return {
    id: raw.id,
    conversationId: raw.conversation_id,
    compactionType: raw.compaction_type,
    status: raw.status,
    summaryText: raw.summary_text,
    editedSummaryText: raw.edited_summary_text ?? null,
    isUserEdited: raw.is_user_edited,
    isActive: raw.is_active,
    sourceStartMessageId: raw.source_start_message_id ?? null,
    sourceEndMessageId: raw.source_end_message_id ?? null,
    sourceMessageIds: raw.source_message_ids ?? [],
    compactedTurnCount: raw.compacted_turn_count,
    compactedMessageCount: raw.compacted_message_count,
    retainedMessageCount: raw.retained_message_count,
    beforeTokens: raw.before_tokens,
    afterTokens: raw.after_tokens,
    savedTokens: raw.saved_tokens,
    beforeUsagePct: raw.before_usage_pct,
    afterUsagePct: raw.after_usage_pct,
    effectiveInputBudget: raw.effective_input_budget,
    modelUsed: raw.model_used,
    providerUsed: raw.provider_used,
    targetUsagePct: raw.target_usage_pct,
    triggerThresholdPct: raw.trigger_threshold_pct ?? null,
    conversationVersionBefore: raw.conversation_version_before,
    conversationVersionAfter: raw.conversation_version_after ?? null,
    failureReasonCode: raw.failure_reason_code ?? null,
    createdAt: raw.created_at,
    completedAt: raw.completed_at ?? null,
  };
}

export async function fetchContextSettings(): Promise<ContextManagementSettings> {
  const raw = await apiRequest<BackendContextSettings>('/settings/context');
  return mapContextSettings(raw);
}

export async function updateContextSettings(patch: {
  manual_min_pct?: number;
  smart_threshold_pct?: number;
  target_usage_pct?: number;
  smart_recommendations_enabled?: boolean;
}): Promise<ContextManagementSettings> {
  const raw = await apiRequest<BackendContextSettings>('/settings/context', {
    method: 'PATCH',
    body: patch,
  });
  return mapContextSettings(raw);
}

export async function fetchConversationContextStatus(
  conversationId: string,
  model?: string,
): Promise<ConversationContextStatus> {
  const query = model ? `?model=${encodeURIComponent(model)}` : '';
  const raw = await apiRequest<BackendConversationContextStatus>(
    `/conversations/${encodeURIComponent(conversationId)}/context${query}`,
  );
  return mapConversationContextStatus(raw);
}

export async function previewConversationCompaction(
  conversationId: string,
  options: {
    mode: 'MANUAL' | 'SMART_RECOMMENDATION';
    model?: string;
    regenerate?: boolean;
  },
): Promise<CompactionPreview> {
  const raw = await apiRequest<BackendCompactionPreview>(
    `/conversations/${encodeURIComponent(conversationId)}/compactions/preview`,
    {
      method: 'POST',
      body: options,
      timeoutMs: 90_000,
    },
  );
  return mapCompactionPreview(raw);
}

export async function confirmConversationCompaction(
  conversationId: string,
  payload: {
    compaction_id: string;
    expected_conversation_version: number;
    confirm: boolean;
    edited_summary?: string | null;
  },
): Promise<{
  compactionId: string;
  conversationVersion: number;
  contextStatus: ConversationContextStatus;
  historyItem: CompactionHistoryItem;
}> {
  const raw = await apiRequest<BackendCompactionConfirmResponse>(
    `/conversations/${encodeURIComponent(conversationId)}/compactions/confirm`,
    {
      method: 'POST',
      body: payload,
    },
  );
  return {
    compactionId: raw.compaction_id,
    conversationVersion: raw.conversation_version,
    contextStatus: mapConversationContextStatus(raw.context_status),
    historyItem: mapCompactionHistoryItem(raw.history_item),
  };
}

export async function cancelConversationCompactionPreview(
  conversationId: string,
  compactionId: string,
): Promise<void> {
  await apiRequest<void>(
    `/conversations/${encodeURIComponent(conversationId)}/compactions/cancel`,
    {
      method: 'POST',
      body: { compaction_id: compactionId },
    },
  );
}

export async function dismissSmartCompactionRecommendation(
  conversationId: string,
  expectedConversationVersion?: number,
): Promise<ConversationContextStatus> {
  const raw = await apiRequest<BackendConversationContextStatus>(
    `/conversations/${encodeURIComponent(conversationId)}/compactions/dismiss`,
    {
      method: 'POST',
      body:
        expectedConversationVersion !== undefined
          ? { expected_conversation_version: expectedConversationVersion }
          : {},
    },
  );
  return mapConversationContextStatus(raw);
}

export async function updateActiveCompactionSummary(
  conversationId: string,
  summaryText: string,
  expectedConversationVersion?: number,
): Promise<ConversationContextStatus> {
  const raw = await apiRequest<BackendConversationContextStatus>(
    `/conversations/${encodeURIComponent(conversationId)}/compactions/summary`,
    {
      method: 'PATCH',
      body: {
        summary_text: summaryText,
        ...(expectedConversationVersion !== undefined
          ? { expected_conversation_version: expectedConversationVersion }
          : {}),
      },
    },
  );
  return mapConversationContextStatus(raw);
}

export async function fetchCompactionHistory(
  conversationId: string,
  offset = 0,
  limit = 25,
): Promise<{ items: CompactionHistoryItem[]; total: number }> {
  const raw = await apiRequest<{
    items: BackendCompactionHistoryItem[];
    total: number;
  }>(
    `/conversations/${encodeURIComponent(conversationId)}/compactions?offset=${offset}&limit=${limit}`,
  );
  return {
    items: (raw.items ?? []).map(mapCompactionHistoryItem),
    total: raw.total ?? 0,
  };
}

export async function restoreCompactionVersion(
  conversationId: string,
  compactionId: string,
): Promise<{
  compactionId: string;
  conversationVersion: number;
  contextStatus: ConversationContextStatus;
  historyItem: CompactionHistoryItem;
}> {
  const raw = await apiRequest<BackendCompactionConfirmResponse>(
    `/conversations/${encodeURIComponent(conversationId)}/compactions/${encodeURIComponent(compactionId)}/restore`,
    { method: 'POST' },
  );
  return {
    compactionId: raw.compaction_id,
    conversationVersion: raw.conversation_version,
    contextStatus: mapConversationContextStatus(raw.context_status),
    historyItem: mapCompactionHistoryItem(raw.history_item),
  };
}
