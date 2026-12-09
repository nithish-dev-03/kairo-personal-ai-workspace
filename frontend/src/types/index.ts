// Core domain models for the Kairo frontend.
// Keeping types centralized makes it straightforward to align them with FastAPI Pydantic schemas later.

export type AIModelId = string;

export interface AIModelOption {
  id: AIModelId;
  name: string;
  contextWindow: string;
  latencyTier: 'Fast' | 'Balanced' | 'Reasoning';
  description: string;
  inputTokenLimit?: number | null;
  outputTokenLimit?: number | null;
}

export interface GeminiVoiceOption {
  id: string;
  displayName: string;
  languageCode: string;
  accent: string;
  gender: string;
  pitch: string;
  persona: string;
  description: string;
  voiceType: string;
}

export type ProviderConnectionStatus = 'connected' | 'disconnected' | 'error' | 'validating';

export interface AIProviderConfig {
  id: 'gemini';
  name: string;
  description: string;
  status: ProviderConnectionStatus;
  maskedKey: string | null;
  selectedModel: string;
  lastValidatedAt: string | null;
  errorMessage?: string;
}

// --- Assistant & Conversations ---

export type ConversationGroup = 'Today' | 'Yesterday' | 'Previous 7 days';

export interface ToolCallBadge {
  id: string;
  toolName: string;
  argumentsSummary: string;
  durationMs: number;
  status: 'completed' | 'running' | 'failed';
}

export type SearchMode = 'automatic' | 'always' | 'manual';

export interface CitationSource {
  id: string;
  label: string;
  type: 'document' | 'memory' | 'web';
  location?: string;
  confidence?: number;
  title?: string;
  url?: string;
  snippet?: string;
  source?: string;
  publishedAt?: string;
  domain?: string;
  supportedSegments?: string[];
}

export type SupportedImageMime =
  | 'image/png'
  | 'image/jpeg'
  | 'image/webp'
  | 'image/gif';

export interface ChatImageAttachment {
  id: string;
  name: string;
  mimeType: SupportedImageMime;
  dataUrl: string;
}

export interface PendingToolConfirmation {
  token: string;
  integration: string;
  tool_name: string;
  display_name: string;
  permission: 'read' | 'write' | 'admin';
  arguments: Record<string, unknown>;
  reason: string;
  resolved?: 'approved' | 'dismissed';
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  model?: string;
  attachments?: ChatImageAttachment[];
  toolCalls?: ToolCallBadge[];
  citations?: CitationSource[];
  pendingConfirmations?: PendingToolConfirmation[];
  feedback?: 'up' | 'down' | null;
}

export interface Conversation {
  id: string;
  sessionId: string;
  title: string;
  preview: string;
  tag: string;
  group: ConversationGroup;
  updatedAt: string;
  tokenCount: number;
  version?: number;
  pinned?: boolean;
  model: AIModelId;
  messages: ChatMessage[];
}

// --- Context Management & Compaction ---

export type CompactionLifecycleState =
  | 'IDLE'
  | 'ELIGIBLE'
  | 'RECOMMENDED'
  | 'PREVIEWING'
  | 'AWAITING_CONFIRMATION'
  | 'COMPACTING'
  | 'COMPLETED'
  | 'DISMISSED'
  | 'FAILED'
  | 'CANCELLED';

export interface ContextManagementSettings {
  manualMinPct: number;
  smartThresholdPct: number;
  targetUsagePct: number;
  smartRecommendationsEnabled: boolean;
  updatedAt?: string | null;
}

export interface ContextTokenBreakdown {
  systemTokens: number;
  summaryTokens: number;
  historyTokens: number;
  toolsTokens: number;
  ragTokens: number;
  attachmentTokens: number;
  totalProjectedTokens: number;
}

export interface ActiveCompactionSummary {
  compactionId: string;
  summaryText: string;
  isUserEdited: boolean;
  compactedTurnCount: number;
  compactedMessageCount: number;
  retainedMessageCount: number;
  beforeTokens: number;
  afterTokens: number;
  savedTokens: number;
  beforeUsagePct: number;
  afterUsagePct: number;
  summaryTokens: number;
  sourceStartMessageId?: string | null;
  sourceEndMessageId?: string | null;
  modelUsed: string;
  compactionType: string;
  completedAt?: string | null;
}

export interface ConversationContextStatus {
  conversationId: string;
  conversationVersion: number;
  provider: string;
  model: string;
  modelContextCapacity: number;
  reservedOutputTokens: number;
  safetyMargin: number;
  effectiveInputBudget: number;
  budgetSource: 'provider_catalog' | 'model_family_estimate' | 'conservative_fallback';
  estimatedInputTokens: number;
  providerReportedInputTokens?: number | null;
  measurementType: 'estimated' | 'hybrid_calibrated' | 'provider_reported';
  usagePct: number;
  breakdown: ContextTokenBreakdown;
  lifecycleState: CompactionLifecycleState;
  decisionReason: string;
  decisionExplanation: string;
  manualEligible: boolean;
  manualIneligibleReason?: string | null;
  smartRecommended: boolean;
  smartDismissed: boolean;
  approachingHardLimit: boolean;
  eligibleTurnCount: number;
  totalTurnCount: number;
  settings: ContextManagementSettings;
  activeSummary?: ActiveCompactionSummary | null;
}

export interface CompactionAffectedMessage {
  id: string;
  role: 'user' | 'assistant';
  contentPreview: string;
  createdAt: string;
  tokenEstimate: number;
  hasAttachments: boolean;
  hasToolCalls: boolean;
}

export interface CompactionPreview {
  compactionId?: string | null;
  eligible: boolean;
  reasonCode: string;
  reasonMessage: string;
  mode: 'MANUAL' | 'SMART_RECOMMENDATION';
  status: CompactionLifecycleState;
  conversationId: string;
  conversationVersion: number;
  modelUsed: string;
  budgetSource: 'provider_catalog' | 'model_family_estimate' | 'conservative_fallback';
  effectiveInputBudget: number;
  beforeTokens: number;
  afterTokens: number;
  estimatedSavedTokens: number;
  beforeUsagePct: number;
  afterUsagePct: number;
  compactedTurnCount: number;
  compactedMessageCount: number;
  retainedTurnCount: number;
  retainedMessageCount: number;
  proposedSummary: string;
  hasExistingUserEditedSummary: boolean;
  affectedMessages: CompactionAffectedMessage[];
  retainedMessages: CompactionAffectedMessage[];
  confirmationRequired: boolean;
  hierarchicalUsed: boolean;
}

export interface CompactionHistoryItem {
  id: string;
  conversationId: string;
  compactionType: string;
  status: string;
  summaryText: string;
  editedSummaryText?: string | null;
  isUserEdited: boolean;
  isActive: boolean;
  sourceStartMessageId?: string | null;
  sourceEndMessageId?: string | null;
  sourceMessageIds: string[];
  compactedTurnCount: number;
  compactedMessageCount: number;
  retainedMessageCount: number;
  beforeTokens: number;
  afterTokens: number;
  savedTokens: number;
  beforeUsagePct: number;
  afterUsagePct: number;
  effectiveInputBudget: number;
  modelUsed: string;
  providerUsed: string;
  targetUsagePct: number;
  triggerThresholdPct?: number | null;
  conversationVersionBefore: number;
  conversationVersionAfter?: number | null;
  failureReasonCode?: string | null;
  createdAt: string;
  completedAt?: string | null;
}

// --- Memory Management ---

export type MemoryCategory =
  | 'semantic'
  | 'episodic'
  | 'procedural'
  | 'preferences'
  | 'working';

export type DecayCurve = 'persistent' | 'logarithmic' | 'exponential';

export interface MemoryRecord {
  id: string;
  vectorId: string;
  category: MemoryCategory;
  content: string;
  source: string;
  sourceSnippet: string;
  confidence: number; // 0 to 100
  importance: number; // 0 to 100
  decayCurve: DecayCurve;
  dimensions: number;
  embeddingPreview: string;
  relatedEntities: string[];
  updatedAt: string;
}

// --- Knowledge Base / RAG ---

export type DocumentStatus = 'indexed' | 'processing' | 'queued' | 'pending' | 'error';

export type ChunkStrategy = 'sliding' | 'paragraph' | 'sentence';

export interface KnowledgeChunk {
  id: string;
  index: number;
  content: string;
  tokenCount: number;
  pageOrSection: string;
}

export interface KnowledgeDocument {
  id: string;
  collectionId: string;
  filename: string;
  fileType: 'pdf' | 'md' | 'csv' | 'txt' | 'docx';
  sizeLabel: string;
  status: DocumentStatus;
  progress: number;
  vectorCount: number;
  uploadedAt: string;
  previewExcerpt: string;
  chunkSize: number;
  chunkOverlap: number;
  chunkStrategy: ChunkStrategy;
  charCount: number;
  chunks: KnowledgeChunk[];
}

export interface KnowledgeCollection {
  id: string;
  name: string;
  description: string;
  embeddingModel: string;
  documentCount: number;
  totalVectors: number;
  updatedAt: string;
}

// --- Tasks ---

export type TaskPriority = 'high' | 'medium' | 'low';
export type TaskStatus = 'today' | 'upcoming' | 'in_progress' | 'completed';

export interface TaskItem {
  id: string;
  title: string;
  description?: string;
  status: TaskStatus;
  priority: TaskPriority;
  dueDate: string; // ISO date YYYY-MM-DD
  dueTimeLabel: string;
  reminder?: string;
  tags: string[];
}

// --- Workflows & AI Agents ---

export type AgentStatus = 'idle' | 'running' | 'waiting_approval' | 'completed' | 'error';

export interface AIAgent {
  id: string;
  name: string;
  role: string;
  description: string;
  model: AIModelId;
  temperature: number;
  systemPrompt: string;
  tools: string[];
  status: AgentStatus;
  avgLatency: string;
}

export type WorkflowNodeKind =
  | 'trigger'
  | 'memory'
  | 'knowledge'
  | 'orchestrator'
  | 'agent'
  | 'tool'
  | 'approval'
  | 'output';

export interface WorkflowNodeData {
  id: string;
  kind: WorkflowNodeKind;
  title: string;
  subtitle: string;
  status: AgentStatus;
  model?: string;
  runtime?: string;
  footerLabel?: string;
  footerValue?: string;
  agentId?: string;
  config?: Record<string, unknown>;
}

export interface WorkflowRunLog {
  id: string;
  timestamp: string;
  nodeCode: string;
  message: string;
  level: 'info' | 'success' | 'warning' | 'error';
}

export interface WorkflowExecution {
  id: string;
  workflowName: string;
  status: 'running' | 'paused' | 'waiting_approval' | 'completed' | 'failed';
  startedAt: string;
  duration: string;
  stepSummary: string;
}

// --- Integrations & MCP ---

export type MCPServerStatus = 'connected' | 'disconnected' | 'error';

export interface MCPTool {
  id: string;
  name: string;
  description: string;
  permission: 'read' | 'write' | 'admin';
  enabled: boolean;
}

export interface MCPServer {
  id: string;
  name: string;
  transport: 'stdio' | 'sse' | 'http';
  endpoint: string;
  description: string;
  status: MCPServerStatus;
  enabled: boolean;
  lastSynced: string;
  errorDetail?: string;
  tools: MCPTool[];
}

// --- Voice Assistant ---

export type VoiceState = 'idle' | 'listening' | 'processing' | 'speaking';

export interface VoiceTranscriptEntry {
  id: string;
  speaker: 'user' | 'kairo';
  text: string;
  timestamp: string;
  durationSec?: number;
}

// --- Notifications ---

export type NotificationCategory = 'agent' | 'memory' | 'task' | 'system';

export interface NotificationItem {
  id: string;
  title: string;
  description: string;
  category: NotificationCategory;
  timestamp: string;
  read: boolean;
  actionRoute?: string;
}

// --- User Profile & Preferences ---

export const WORKSPACE_ROLES = ['Member', 'Admin', 'Owner', 'Viewer'] as const;
export type WorkspaceRole = (typeof WORKSPACE_ROLES)[number];
export const DEFAULT_WORKSPACE_ROLE: WorkspaceRole = 'Member';

export const PLATFORM_ROLES = ['OWNER', 'ADMIN', 'USER'] as const;
export type PlatformRole = (typeof PLATFORM_ROLES)[number];

export interface UserProfile {
  name: string;
  email: string;
  role: WorkspaceRole;
  platformRole: PlatformRole;
  platformRoles: string[];
  workspaceRole: WorkspaceRole;
  permissions: string[];
  workspaceName: string;
  workspaceSlug: string;
  avatarInitials: string;
}

// --- AI Tools & Execution ---

export interface WorkspaceTool {
  id: string;
  name: string;
  description: string;
  category: string;
  enabled: boolean;
  parametersSchema: Record<string, unknown>;
  config: Record<string, unknown>;
  metadata?: Record<string, unknown>;
}

export interface ClientLocationSnapshot {
  latitude?: number;
  longitude?: number;
  accuracy?: number;
  city?: string;
  country?: string;
  timezone?: string;
}

export interface ToolTestExecutionResult {
  toolId: string;
  toolName: string;
  argumentsSummary: string;
  durationMs: number;
  result: Record<string, unknown>;
}
