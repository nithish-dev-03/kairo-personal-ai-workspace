import { create } from 'zustand';
import { ApiError } from '@/services/apiClient';
import {
  createCollection,
  createDocument,
  deleteCollection,
  deleteDocument,
  fetchCollections,
  fetchDocuments,
  ingestDocument as ingestDocumentApi,
  searchKnowledge,
  uploadDocumentFile as uploadDocumentFileApi,
  type BackendCollection,
  type BackendDocument,
  type BackendKnowledgeSearchResult,
} from '@/services/knowledgeApi';
import {
  consolidateMemories as consolidateMemoriesApi,
  createMemory,
  deleteMemory,
  extractMemories as extractMemoriesApi,
  fetchMemories,
  fetchRelatedMemories,
  reindexMemories as reindexMemoriesApi,
  searchMemories as searchMemoriesApi,
  updateMemory,
  type BackendMemory,
  type ConsolidateMemoriesResponse,
} from '@/services/memoriesApi';
import {
  clearNotifications as clearNotificationsApi,
  fetchNotifications,
  markAllNotificationsRead as markAllNotificationsReadApi,
  markNotificationRead as markNotificationReadApi,
  type BackendNotification,
} from '@/services/notificationsApi';
import {
  fetchGoogleModels,
  fetchProviderSettings,
  removeProviderApiKey,
  saveProviderApiKey,
  testProviderConnection,
  updateSelectedProviderModel,
  type GoogleModelResponse,
} from '@/services/providerApi';
import { fetchGeminiVoices } from '@/services/voiceApi';
import {
  createTask,
  deleteTask,
  fetchTasks,
  updateTask,
  type BackendTask,
} from '@/services/tasksApi';
import { fetchCurrentUser, updateCurrentUser } from '@/services/userApi';
import {
  bulkUpdateGitHubTools,
  connectGitHubPat,
  disconnectGitHubIntegration,
  discoverGitHubTools,
  fetchGitHubIntegration,
  fetchIntegrationsOverview,
  updateGitHubSettings,
  updateGitHubTool,
  verifyGitHubIntegration,
  type GitHubIntegrationDetailResponse,
  type IntegrationsOverviewResponse,
} from '@/services/integrationsApi';
import {
  fetchTools,
  testWorkspaceTool,
  updateWorkspaceTool,
  type BackendWorkspaceTool,
} from '@/services/toolsApi';
import {
  fetchContextSettings,
  updateContextSettings,
} from '@/services/contextApi';
import type { BackendUser } from '@/services/authApi';
import {
  DEFAULT_THEME_COLORS,
  normalizeHexColor,
  type WorkspaceThemeColors,
} from '@/lib/theme';
import { useAuthStore } from '@/store/useAuthStore';
import {
  DEFAULT_WORKSPACE_ROLE,
  WORKSPACE_ROLES,
  type AIModelOption,
  type AIProviderConfig,
  type ChunkStrategy,
  type ClientLocationSnapshot,
  type ContextManagementSettings,
  type GeminiVoiceOption,
  type KnowledgeCollection,
  type KnowledgeDocument,
  type MemoryRecord,
  type NotificationItem,
  type TaskItem,
  type ToolTestExecutionResult,
  type UserProfile,
  type WorkspaceRole,
  type WorkspaceTool,
} from '@/types';

export type ModelSection =
  | 'assistant'
  | 'voice'
  | 'transcribe'
  | 'tts'
  | 'dashboard'
  | 'workflows'
  | 'knowledge';

const SECTION_MODELS_STORAGE_KEY = 'kairo.section_models';
const TTS_VOICE_STORAGE_KEY = 'kairo.tts_voice';
const PREFERENCES_STORAGE_KEY = 'kairo.workspace_preferences';

function readStoredTtsVoice(): string {
  try {
    const val = window.localStorage.getItem(TTS_VOICE_STORAGE_KEY);
    return val && val.trim() ? val.trim() : 'kore';
  } catch {
    return 'kore';
  }
}

function writeStoredTtsVoice(voiceId: string): void {
  try {
    window.localStorage.setItem(TTS_VOICE_STORAGE_KEY, voiceId);
  } catch {
    // Ignore storage access errors.
  }
}

function isTtsModelId(id: string): boolean {
  return id.toLowerCase().includes('tts');
}

function isNonChatSpecialModel(id: string): boolean {
  const lower = id.toLowerCase();
  return (
    lower.includes('tts') ||
    lower.includes('-image') ||
    lower.includes('image-') ||
    lower.includes('lyria') ||
    lower.includes('omni')
  );
}

const PREFERRED_TTS_ORDER = [
  'gemini-3.8-flash-tts',
  'gemini-3.8-flash-lite-tts',
  'gemini-2.5-flash-preview-tts',
  'gemini-2.5-pro-preview-tts',
  'gemini-3.1-flash-tts-preview',
] as const;

const ALL_MODEL_SECTIONS: readonly ModelSection[] = [
  'assistant',
  'voice',
  'transcribe',
  'tts',
  'dashboard',
  'workflows',
  'knowledge',
];

function readStoredSectionModels(): Partial<Record<ModelSection, string>> {
  try {
    const raw = window.localStorage.getItem(SECTION_MODELS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const clean: Partial<Record<ModelSection, string>> = {};
    for (const key of ALL_MODEL_SECTIONS) {
      if (typeof parsed[key] === 'string' && parsed[key].trim()) {
        clean[key] = parsed[key];
      }
    }
    return clean;
  } catch {
    return {};
  }
}

function writeStoredSectionModels(models: Partial<Record<ModelSection, string>>): void {
  try {
    window.localStorage.setItem(SECTION_MODELS_STORAGE_KEY, JSON.stringify(models));
  } catch {
    // Ignore storage access errors in restricted environments.
  }
}

export type DefaultDecayCurve = 'persistent' | 'logarithmic' | 'exponential';

export interface WorkspacePreferences {
  autoExtractMemories: boolean;
  citationChipsEnabled: boolean;
  defaultDecayCurve: DefaultDecayCurve;
  agentApprovalAlerts: boolean;
  desktopAlerts: boolean;
  dailyDigest: boolean;
  compactDensity: boolean;
  reducedAnimations: boolean;
  themeColors: WorkspaceThemeColors;
}

const DEFAULT_USER: UserProfile = {
  name: '',
  email: '',
  role: DEFAULT_WORKSPACE_ROLE,
  platformRole: 'USER',
  platformRoles: ['platform_user'],
  workspaceRole: DEFAULT_WORKSPACE_ROLE,
  permissions: [],
  workspaceName: '',
  workspaceSlug: '',
  avatarInitials: 'K',
};

const DEFAULT_PROVIDER: AIProviderConfig = {
  id: 'gemini',
  name: 'Google Gemini',
  description: 'Encrypted user-scoped Gemini API access with live model discovery and RAG.',
  status: 'disconnected',
  maskedKey: null,
  selectedModel: '',
  lastValidatedAt: null,
};

const DEFAULT_PREFERENCES: WorkspacePreferences = {
  autoExtractMemories: true,
  citationChipsEnabled: true,
  defaultDecayCurve: 'logarithmic',
  agentApprovalAlerts: true,
  desktopAlerts: true,
  dailyDigest: false,
  compactDensity: false,
  reducedAnimations: false,
  themeColors: DEFAULT_THEME_COLORS,
};

function readStoredPreferences(): WorkspacePreferences {
  try {
    const raw = window.localStorage.getItem(PREFERENCES_STORAGE_KEY);
    if (!raw) return DEFAULT_PREFERENCES;
    const parsed = JSON.parse(raw) as Partial<WorkspacePreferences>;
    const decay =
      parsed.defaultDecayCurve === 'persistent' ||
      parsed.defaultDecayCurve === 'logarithmic' ||
      parsed.defaultDecayCurve === 'exponential'
        ? parsed.defaultDecayCurve
        : DEFAULT_PREFERENCES.defaultDecayCurve;
    const rawTheme = parsed.themeColors;
    const themeColors: WorkspaceThemeColors = {
      presetId:
        typeof rawTheme?.presetId === 'string' && rawTheme.presetId
          ? rawTheme.presetId
          : DEFAULT_THEME_COLORS.presetId,
      primary: normalizeHexColor(rawTheme?.primary, DEFAULT_THEME_COLORS.primary),
      info: normalizeHexColor(rawTheme?.info, DEFAULT_THEME_COLORS.info),
      background: normalizeHexColor(rawTheme?.background, DEFAULT_THEME_COLORS.background),
    };
    return {
      autoExtractMemories:
        typeof parsed.autoExtractMemories === 'boolean'
          ? parsed.autoExtractMemories
          : DEFAULT_PREFERENCES.autoExtractMemories,
      citationChipsEnabled:
        typeof parsed.citationChipsEnabled === 'boolean'
          ? parsed.citationChipsEnabled
          : DEFAULT_PREFERENCES.citationChipsEnabled,
      defaultDecayCurve: decay,
      agentApprovalAlerts:
        typeof parsed.agentApprovalAlerts === 'boolean'
          ? parsed.agentApprovalAlerts
          : DEFAULT_PREFERENCES.agentApprovalAlerts,
      desktopAlerts:
        typeof parsed.desktopAlerts === 'boolean'
          ? parsed.desktopAlerts
          : DEFAULT_PREFERENCES.desktopAlerts,
      dailyDigest:
        typeof parsed.dailyDigest === 'boolean'
          ? parsed.dailyDigest
          : DEFAULT_PREFERENCES.dailyDigest,
      compactDensity:
        typeof parsed.compactDensity === 'boolean'
          ? parsed.compactDensity
          : DEFAULT_PREFERENCES.compactDensity,
      reducedAnimations:
        typeof parsed.reducedAnimations === 'boolean'
          ? parsed.reducedAnimations
          : DEFAULT_PREFERENCES.reducedAnimations,
      themeColors,
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

function writeStoredPreferences(prefs: WorkspacePreferences): void {
  try {
    window.localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage access errors.
  }
}

function computeInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2);
  if (parts.length === 0) return 'K';
  return parts.map((p) => p[0]?.toUpperCase() ?? '').join('') || 'K';
}

function normalizeWorkspaceRole(role: string | undefined): WorkspaceRole {
  return WORKSPACE_ROLES.includes(role as WorkspaceRole)
    ? (role as WorkspaceRole)
    : DEFAULT_WORKSPACE_ROLE;
}

function mapUser(u: BackendUser): UserProfile {
  const wsRole = normalizeWorkspaceRole(u.workspace_role ?? u.role);
  return {
    name: u.name,
    email: u.email,
    role: wsRole,
    platformRole: u.platform_role ?? 'USER',
    platformRoles: u.platform_roles ?? ['platform_user'],
    workspaceRole: wsRole,
    permissions: u.permissions ?? [],
    workspaceName: u.workspace_name,
    workspaceSlug: u.workspace_slug,
    avatarInitials: computeInitials(u.name),
  };
}

function mapModel(model: GoogleModelResponse): AIModelOption {
  const contextK = model.input_token_limit
    ? `${Math.round(model.input_token_limit / 1000)}k context`
    : 'Unknown context';
  const tier: AIModelOption['latencyTier'] = model.name.includes('pro')
    ? 'Reasoning'
    : model.name.includes('flash')
      ? 'Fast'
      : 'Balanced';
  return {
    id: model.name,
    name: model.display_name || model.name,
    contextWindow: contextK,
    latencyTier: tier,
    description: model.description || 'Live Gemini generateContent model',
    inputTokenLimit: model.input_token_limit ?? null,
    outputTokenLimit: model.output_token_limit ?? null,
  };
}

function formatRelativeTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function mapTask(t: BackendTask): TaskItem {
  return {
    id: t.id,
    title: t.title,
    description: t.description ?? undefined,
    status: t.status,
    priority: t.priority,
    dueDate: t.due_date ?? '',
    dueTimeLabel: t.due_time_label ?? (t.due_date || 'No due date'),
    reminder: t.reminder ?? undefined,
    tags: t.tags ?? [],
  };
}

function mapMemory(m: BackendMemory): MemoryRecord {
  return {
    id: m.id,
    vectorId: `vec_${m.id.slice(0, 8)}`,
    category: m.category,
    content: m.content,
    source: m.source,
    sourceSnippet: m.source_snippet ?? m.content,
    confidence: m.confidence,
    importance: m.importance,
    decayCurve: m.decay_curve,
    dimensions: m.has_embedding ? 768 : 0,
    embeddingPreview: m.embedding_model
      ? `model: ${m.embedding_model} (pgvector 768d)`
      : 'not embedded yet',
    relatedEntities: m.related_entities ?? [],
    updatedAt: formatRelativeTime(m.updated_at),
  };
}

function mapCollection(c: BackendCollection): KnowledgeCollection {
  return {
    id: c.id,
    name: c.name,
    description: c.description,
    embeddingModel: c.embedding_model ?? 'gemini-embedding',
    documentCount: c.document_count,
    totalVectors: c.total_vectors,
    updatedAt: formatRelativeTime(c.updated_at),
  };
}

function mapDocument(d: BackendDocument): KnowledgeDocument {
  return {
    id: d.id,
    collectionId: d.collection_id,
    filename: d.filename,
    fileType: d.file_type,
    sizeLabel: formatBytes(d.size_bytes),
    status: d.status,
    progress: d.progress,
    vectorCount: d.chunks.length,
    uploadedAt: formatRelativeTime(d.created_at),
    previewExcerpt: d.preview_excerpt,
    chunkSize: d.chunk_size ?? 600,
    chunkOverlap: d.chunk_overlap ?? 80,
    chunkStrategy: d.chunk_strategy ?? 'sliding',
    charCount: d.char_count ?? d.preview_excerpt.length,
    chunks: d.chunks.map((c) => ({
      id: c.id,
      index: c.chunk_index,
      content: c.content,
      tokenCount: c.token_count,
      pageOrSection: c.page_or_section,
    })),
  };
}

function mapNotification(n: BackendNotification): NotificationItem {
  return {
    id: n.id,
    title: n.title,
    description: n.description,
    category: n.category,
    timestamp: formatRelativeTime(n.created_at),
    read: n.read,
    actionRoute: n.action_route ?? undefined,
  };
}

function mapWorkspaceTool(tool: BackendWorkspaceTool): WorkspaceTool {
  return {
    id: tool.id,
    name: tool.name,
    description: tool.description,
    category: tool.category,
    enabled: tool.enabled,
    parametersSchema: tool.parameters_schema ?? {},
    config: tool.config ?? {},
    metadata: tool.metadata ?? {},
  };
}

interface WorkspaceState {
  // Layout & UI
  sidebarCollapsed: boolean;
  mobileNavOpen: boolean;
  commandPaletteOpen: boolean;
  toggleSidebar: () => void;
  setMobileNavOpen: (open: boolean) => void;
  setCommandPaletteOpen: (open: boolean) => void;

  // Global hydration
  workspaceBootstrapped: boolean;
  workspaceLoading: boolean;
  workspaceError: string | null;
  bootstrapWorkspace: () => Promise<void>;
  resetWorkspace: () => void;

  // User & Preferences
  user: UserProfile;
  updateUserProfile: (patch: Partial<UserProfile>) => Promise<void>;
  preferences: WorkspacePreferences;
  updatePreferences: (patch: Partial<WorkspacePreferences>) => void;
  resetPreferences: () => void;

  // Context Management Settings (server-authoritative)
  contextSettings: ContextManagementSettings;
  contextSettingsLoading: boolean;
  contextSettingsLoaded: boolean;
  contextSettingsError: string | null;
  loadContextSettings: () => Promise<void>;
  saveContextSettings: (
    patch: Partial<Omit<ContextManagementSettings, 'updatedAt'>>,
  ) => Promise<ContextManagementSettings>;

  // Provider & Live Models
  provider: AIProviderConfig;
  availableModels: AIModelOption[];
  availableVoices: GeminiVoiceOption[];
  voicesLoading: boolean;
  voicesLoaded: boolean;
  ttsVoice: string;
  sectionModels: Partial<Record<ModelSection, string>>;
  getSectionModel: (section: ModelSection) => string;
  setSectionModel: (section: ModelSection, model: string) => void;
  resetSectionModels: () => void;
  setTtsVoice: (voiceId: string) => void;
  loadAvailableVoices: (options?: {
    languageCode?: string;
    search?: string;
    force?: boolean;
  }) => Promise<void>;
  providerLoading: boolean;
  providerLoaded: boolean;
  providerError: string | null;
  loadProviderSettings: () => Promise<void>;
  saveProviderKey: (rawKey: string) => Promise<void>;
  removeProviderKey: () => Promise<void>;
  setProviderModel: (model: string) => Promise<void>;
  testProvider: () => Promise<boolean>;

  // Tasks
  tasks: TaskItem[];
  tasksLoading: boolean;
  tasksLoaded: boolean;
  tasksError: string | null;
  loadTasks: () => Promise<void>;
  addTask: (input: Omit<TaskItem, 'id'>) => Promise<TaskItem>;
  updateTask: (
    id: string,
    patch: Partial<Omit<TaskItem, 'description' | 'reminder'>> & {
      description?: string | null;
      reminder?: string | null;
    },
  ) => Promise<void>;
  toggleTaskStatus: (id: string) => Promise<void>;
  deleteTask: (id: string) => Promise<void>;

  // Memories
  memories: MemoryRecord[];
  memoriesLoading: boolean;
  memoriesLoaded: boolean;
  memoriesError: string | null;
  loadMemories: () => Promise<void>;
  searchMemories: (query: string) => Promise<Array<{ memory: MemoryRecord; score: number }>>;
  getRelatedMemories: (id: string) => Promise<Array<{ memory: MemoryRecord; score: number }>>;
  extractMemories: (input: {
    text?: string;
    conversationId?: string;
    model?: string;
    source?: string;
  }) => Promise<{ created: MemoryRecord[]; skippedDuplicates: number; model: string }>;
  reindexMemories: (force?: boolean) => Promise<{ reindexed: number; total: number }>;
  consolidateMemories: (options?: {
    dryRun?: boolean;
    similarityThreshold?: number;
    promoteWorking?: boolean;
    pruneDecayed?: boolean;
    minRetentionScore?: number;
    model?: string;
  }) => Promise<ConsolidateMemoriesResponse>;
  addMemory: (input: {
    category: MemoryRecord['category'];
    content: string;
    confidence: number;
    importance: number;
    decayCurve: MemoryRecord['decayCurve'];
    source?: string;
    sourceSnippet?: string;
    relatedEntities?: string[];
  }) => Promise<MemoryRecord>;
  updateMemory: (id: string, patch: Partial<MemoryRecord>) => Promise<void>;
  deleteMemory: (id: string) => Promise<void>;

  // Knowledge Base
  collections: KnowledgeCollection[];
  documents: KnowledgeDocument[];
  knowledgeLoading: boolean;
  knowledgeError: string | null;
  loadKnowledge: () => Promise<void>;
  addCollection: (name: string, description?: string) => Promise<KnowledgeCollection>;
  removeCollection: (id: string) => Promise<void>;
  uploadDocument: (input: {
    collectionId: string;
    filename: string;
    fileType: KnowledgeDocument['fileType'];
    content: string;
    autoIngest?: boolean;
    chunkSize?: number;
    chunkOverlap?: number;
    chunkStrategy?: ChunkStrategy;
  }) => Promise<KnowledgeDocument>;
  uploadDocumentFile: (
    collectionId: string,
    file: File,
    options?: {
      autoIngest?: boolean;
      chunkSize?: number;
      chunkOverlap?: number;
      chunkStrategy?: ChunkStrategy;
    },
  ) => Promise<KnowledgeDocument>;
  ingestDocument: (
    documentId: string,
    config: {
      chunkSize: number;
      chunkOverlap: number;
      chunkStrategy: ChunkStrategy;
    },
  ) => Promise<KnowledgeDocument>;
  removeDocument: (id: string) => Promise<void>;
  searchKnowledgeBase: (
    query: string,
    collectionId?: string,
  ) => Promise<BackendKnowledgeSearchResult[]>;

  // Notifications
  notifications: NotificationItem[];
  notificationsLoading: boolean;
  notificationsError: string | null;
  loadNotifications: () => Promise<void>;
  markNotificationRead: (id: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
  clearNotifications: () => Promise<void>;

  // Workspace Tools
  workspaceTools: WorkspaceTool[];
  toolsLoading: boolean;
  toolsLoaded: boolean;
  toolsError: string | null;
  clientLocation: ClientLocationSnapshot | null;
  browserLocationStatus: 'idle' | 'requesting' | 'granted' | 'denied' | 'unsupported';
  browserLocationError: string | null;
  loadTools: () => Promise<void>;
  toggleTool: (toolId: string, enabled: boolean) => Promise<WorkspaceTool>;
  updateToolConfig: (
    toolId: string,
    config: Record<string, unknown>,
  ) => Promise<WorkspaceTool>;
  runToolTest: (
    toolId: string,
    args?: Record<string, unknown>,
  ) => Promise<ToolTestExecutionResult>;
  detectBrowserLocation: () => Promise<ClientLocationSnapshot | null>;

  // External MCP Integrations (GitHub)
  integrationsOverview: IntegrationsOverviewResponse | null;
  githubDetail: GitHubIntegrationDetailResponse | null;
  integrationsLoading: boolean;
  integrationsLoaded: boolean;
  integrationsError: string | null;
  loadIntegrations: () => Promise<void>;
  loadGitHubDetail: () => Promise<GitHubIntegrationDetailResponse | null>;
  connectGitHubWithPat: (
    token: string,
    readonlyMode?: boolean,
  ) => Promise<GitHubIntegrationDetailResponse>;
  verifyGitHub: () => Promise<void>;
  discoverGitHub: () => Promise<void>;
  toggleGitHubTool: (toolId: string, enabled: boolean) => Promise<void>;
  bulkGitHubTools: (
    action: 'enable_readonly' | 'disable_all',
    readonlyMode?: boolean,
  ) => Promise<void>;
  updateGitHubReadonlyMode: (readonlyMode: boolean) => Promise<void>;
  disconnectGitHubAccount: () => Promise<void>;
}

export const useWorkspaceStore = create<WorkspaceState>((set, get) => ({
  sidebarCollapsed: false,
  mobileNavOpen: false,
  commandPaletteOpen: false,
  toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
  setMobileNavOpen: (open) => set({ mobileNavOpen: open }),
  setCommandPaletteOpen: (open) => set({ commandPaletteOpen: open }),

  workspaceBootstrapped: false,
  workspaceLoading: false,
  workspaceError: null,

  bootstrapWorkspace: async () => {
    set({ workspaceLoading: true, workspaceError: null });
    const authUser = useAuthStore.getState().user;
    if (authUser) {
      set({ user: mapUser(authUser) });
    }

    const results = await Promise.allSettled([
      fetchCurrentUser().then((u) => {
        useAuthStore.getState().setUser(u);
        set({ user: mapUser(u) });
      }),
      get().loadProviderSettings(),
      get().loadTasks(),
      get().loadMemories(),
      get().loadKnowledge(),
      get().loadNotifications(),
      get().loadTools(),
      get().loadGitHubDetail(),
      get().loadContextSettings(),
    ]);

    const rejected = results.find((r) => r.status === 'rejected');
    set({
      workspaceBootstrapped: true,
      workspaceLoading: false,
      workspaceError:
        rejected && rejected.status === 'rejected'
          ? rejected.reason instanceof Error
            ? rejected.reason.message
            : 'Some workspace data failed to load'
          : null,
    });
  },

  resetWorkspace: () =>
    set({
      workspaceBootstrapped: false,
      workspaceLoading: false,
      workspaceError: null,
      user: DEFAULT_USER,
      provider: DEFAULT_PROVIDER,
      availableModels: [],
      availableVoices: [],
      voicesLoading: false,
      voicesLoaded: false,
      providerLoading: false,
      providerLoaded: false,
      providerError: null,
      tasks: [],
      tasksLoading: false,
      tasksLoaded: false,
      tasksError: null,
      memories: [],
      memoriesLoading: false,
      memoriesLoaded: false,
      memoriesError: null,
      collections: [],
      documents: [],
      knowledgeLoading: false,
      knowledgeError: null,
      notifications: [],
      notificationsLoading: false,
      notificationsError: null,
      workspaceTools: [],
      toolsLoading: false,
      toolsLoaded: false,
      toolsError: null,
      clientLocation: null,
      browserLocationStatus: 'idle',
      browserLocationError: null,
      integrationsOverview: null,
      githubDetail: null,
      integrationsLoading: false,
      integrationsLoaded: false,
      integrationsError: null,
      contextSettings: {
        manualMinPct: 5,
        smartThresholdPct: 85,
        targetUsagePct: 65,
        smartRecommendationsEnabled: true,
        updatedAt: null,
      },
      contextSettingsLoading: false,
      contextSettingsLoaded: false,
      contextSettingsError: null,
    }),

  user: DEFAULT_USER,
  updateUserProfile: async (patch) => {
    const updated = await updateCurrentUser({
      name: patch.name,
      workspace_name: patch.workspaceName,
      workspace_slug: patch.workspaceSlug,
    });
    useAuthStore.getState().setUser(updated);
    set({ user: mapUser(updated) });
  },

  preferences: readStoredPreferences(),
  updatePreferences: (patch) =>
    set((s) => {
      const next = { ...s.preferences, ...patch };
      writeStoredPreferences(next);
      return { preferences: next };
    }),
  resetPreferences: () => {
    try {
      window.localStorage.removeItem(PREFERENCES_STORAGE_KEY);
    } catch {
      // Ignore storage access errors.
    }
    set({ preferences: DEFAULT_PREFERENCES });
  },

  contextSettings: {
    manualMinPct: 5,
    smartThresholdPct: 85,
    targetUsagePct: 65,
    smartRecommendationsEnabled: true,
    updatedAt: null,
  },
  contextSettingsLoading: false,
  contextSettingsLoaded: false,
  contextSettingsError: null,

  loadContextSettings: async () => {
    if (get().contextSettingsLoading) return;
    set({ contextSettingsLoading: true, contextSettingsError: null });
    try {
      const settings = await fetchContextSettings();
      set({
        contextSettings: settings,
        contextSettingsLoaded: true,
        contextSettingsLoading: false,
      });
    } catch (err) {
      set({
        contextSettingsLoading: false,
        contextSettingsError:
          err instanceof ApiError && err.status === 404
            ? null
            : err instanceof Error
              ? err.message
              : 'Unable to load context settings',
      });
    }
  },

  saveContextSettings: async (patch) => {
    const current = get().contextSettings;
    const nextThreshold = patch.smartThresholdPct ?? current.smartThresholdPct;
    const nextTarget = patch.targetUsagePct ?? current.targetUsagePct;
    if (nextTarget > nextThreshold - 10) {
      const msg = `Target context usage (${nextTarget}%) must be at least 10 percentage points below the smart compaction threshold (${nextThreshold}%).`;
      set({ contextSettingsError: msg });
      throw new Error(msg);
    }
    set({ contextSettingsLoading: true, contextSettingsError: null });
    try {
      const saved = await updateContextSettings({
        ...(patch.manualMinPct !== undefined ? { manual_min_pct: patch.manualMinPct } : {}),
        ...(patch.smartThresholdPct !== undefined
          ? { smart_threshold_pct: patch.smartThresholdPct }
          : {}),
        ...(patch.targetUsagePct !== undefined
          ? { target_usage_pct: patch.targetUsagePct }
          : {}),
        ...(patch.smartRecommendationsEnabled !== undefined
          ? { smart_recommendations_enabled: patch.smartRecommendationsEnabled }
          : {}),
      });
      set({
        contextSettings: saved,
        contextSettingsLoaded: true,
        contextSettingsLoading: false,
        contextSettingsError: null,
      });
      return saved;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save context settings';
      set({ contextSettingsLoading: false, contextSettingsError: msg });
      throw err;
    }
  },

  provider: DEFAULT_PROVIDER,
  availableModels: [],
  availableVoices: [],
  voicesLoading: false,
  voicesLoaded: false,
  ttsVoice: readStoredTtsVoice(),
  sectionModels: readStoredSectionModels(),
  providerLoading: false,
  providerLoaded: false,
  providerError: null,

  getSectionModel: (section) => {
    const state = get();
    const chosen = state.sectionModels[section];
    if (chosen) {
      if (
        state.availableModels.length === 0 ||
        state.availableModels.some((m) => m.id === chosen)
      ) {
        return chosen;
      }
    }
    if (section === 'tts') {
      for (const candidate of PREFERRED_TTS_ORDER) {
        if (state.availableModels.some((m) => m.id === candidate)) {
          return candidate;
        }
      }
      const ttsCandidate = state.availableModels.find((m) => isTtsModelId(m.id));
      if (ttsCandidate) {
        return ttsCandidate.id;
      }
    } else {
      if (
        state.provider.selectedModel &&
        !isNonChatSpecialModel(state.provider.selectedModel)
      ) {
        return state.provider.selectedModel;
      }
      const chatCandidate = state.availableModels.find(
        (m) => !isNonChatSpecialModel(m.id),
      );
      if (chatCandidate) {
        return chatCandidate.id;
      }
    }
    return state.provider.selectedModel || state.availableModels[0]?.id || '';
  },

  setSectionModel: (section, model) => {
    set((s) => {
      const next = { ...s.sectionModels, [section]: model };
      writeStoredSectionModels(next);
      return { sectionModels: next };
    });
  },
  resetSectionModels: () => {
    try {
      window.localStorage.removeItem(SECTION_MODELS_STORAGE_KEY);
    } catch {
      // Ignore storage access errors.
    }
    set({ sectionModels: {} });
  },

  setTtsVoice: (voiceId) => {
    writeStoredTtsVoice(voiceId);
    set({ ttsVoice: voiceId });
  },

  loadAvailableVoices: async (options) => {
    const state = get();
    if (state.voicesLoading && !options?.force) return;
    set({ voicesLoading: true });
    try {
      const voices = await fetchGeminiVoices({
        languageCode: options?.languageCode,
        search: options?.search,
        pageSize: 120,
      });
      set({ availableVoices: voices, voicesLoading: false, voicesLoaded: true });
    } catch {
      set({ voicesLoading: false });
    }
  },

  loadProviderSettings: async () => {
    if (get().providerLoading) return;
    set({ providerLoading: true, providerError: null });
    try {
      const settings = await fetchProviderSettings();
      const baseProvider: AIProviderConfig = {
        ...get().provider,
        status: settings.status,
        maskedKey: settings.masked_api_key,
        selectedModel: settings.selected_model ?? '',
        lastValidatedAt: settings.last_validated_at,
        errorMessage: settings.error_message ?? undefined,
      };
      set({ provider: baseProvider });

      if (settings.configured || settings.masked_api_key) {
        try {
          const models = await fetchGoogleModels();
          const mapped = models.map(mapModel);
          const currentSelected = baseProvider.selectedModel;
          const resolvedModel =
            mapped.some((m) => m.id === currentSelected)
              ? currentSelected
              : mapped[0]?.id ?? currentSelected;

          set({
            availableModels: mapped,
            provider: {
              ...baseProvider,
              selectedModel: resolvedModel,
              errorMessage: settings.error_message ?? undefined,
            },
            providerLoaded: true,
            providerError: null,
          });
          if (!get().voicesLoaded) {
            void get().loadAvailableVoices();
          }
        } catch (err) {
          const msg =
            err instanceof Error ? err.message : 'Unable to fetch live Gemini models';
          set({
            availableModels: [],
            provider: {
              ...baseProvider,
              status: 'error',
              errorMessage: msg,
            },
            providerLoaded: true,
            providerError: msg,
          });
        }
      } else {
        set({
          availableModels: [],
          providerLoaded: true,
          providerError: null,
        });
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to load provider settings';
      set({
        providerError: msg,
        providerLoaded: true,
      });
    } finally {
      set({ providerLoading: false });
    }
  },

  saveProviderKey: async (rawKey) => {
    set({ providerLoading: true, providerError: null, availableModels: [] });
    try {
      const currentModel = get().provider.selectedModel || undefined;
      const settings = await saveProviderApiKey(rawKey.trim(), currentModel);
      const models = await fetchGoogleModels();
      const mapped = models.map(mapModel);
      const selectedModel = settings.selected_model ?? mapped[0]?.id ?? '';

      set((s) => ({
        provider: {
          ...s.provider,
          status: settings.status,
          maskedKey: settings.masked_api_key,
          selectedModel,
          lastValidatedAt: settings.last_validated_at,
          errorMessage: settings.error_message ?? undefined,
        },
        availableModels: mapped,
        providerLoading: false,
        providerLoaded: true,
        providerError: null,
      }));
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unable to save API key';
      set((s) => ({
        providerLoading: false,
        providerError: msg,
        provider: {
          ...s.provider,
          status: 'error',
          errorMessage: msg,
        },
      }));
      throw error;
    }
  },

  removeProviderKey: async () => {
    await removeProviderApiKey();
    set((s) => ({
      provider: {
        ...s.provider,
        status: 'disconnected',
        maskedKey: null,
        selectedModel: '',
        lastValidatedAt: null,
        errorMessage: undefined,
      },
      availableModels: [],
      providerLoaded: true,
      providerError: null,
    }));
  },

  setProviderModel: async (model) => {
    const previous = get().provider.selectedModel;
    set((s) => ({
      provider: { ...s.provider, selectedModel: model },
    }));
    if (get().provider.maskedKey) {
      try {
        const updated = await updateSelectedProviderModel(model);
        set((s) => ({
          provider: {
            ...s.provider,
            selectedModel: updated.selected_model ?? model,
            status: updated.status,
            lastValidatedAt: updated.last_validated_at,
            errorMessage: updated.error_message ?? undefined,
          },
        }));
      } catch (err) {
        set((s) => ({
          provider: { ...s.provider, selectedModel: previous },
        }));
        throw err;
      }
    }
  },

  testProvider: async () => {
    set((s) => ({
      provider: { ...s.provider, status: 'validating', errorMessage: undefined },
      providerError: null,
    }));
    try {
      const result = await testProviderConnection();
      set((s) => ({
        provider: {
          ...s.provider,
          status: result.status,
          lastValidatedAt: result.last_validated_at,
          errorMessage: result.status === 'error' ? result.message : undefined,
        },
        providerError: result.status === 'error' ? result.message : null,
      }));
      if (result.status === 'connected') {
        const models = await fetchGoogleModels();
        set({ availableModels: models.map(mapModel), providerLoaded: true });
      }
      return result.status === 'connected';
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Validation failed';
      set((s) => ({
        provider: {
          ...s.provider,
          status: 'error',
          errorMessage: msg,
        },
        providerError: msg,
      }));
      return false;
    }
  },

  tasks: [],
  tasksLoading: false,
  tasksLoaded: false,
  tasksError: null,

  loadTasks: async () => {
    set({ tasksLoading: true, tasksError: null });
    try {
      const page = await fetchTasks(0, 100);
      set({ tasks: page.items.map(mapTask), tasksLoading: false, tasksLoaded: true });
    } catch (err) {
      set({
        tasksLoading: false,
        tasksLoaded: true,
        tasksError: err instanceof Error ? err.message : 'Failed to load tasks',
      });
    }
  },

  addTask: async (input) => {
    const created = await createTask({
      title: input.title,
      description: input.description || null,
      status: input.status,
      priority: input.priority,
      due_date: input.dueDate || null,
      due_time_label: input.dueTimeLabel,
      reminder: input.reminder || null,
      tags: input.tags,
    });
    const mapped = mapTask(created);
    set((s) => ({ tasks: [mapped, ...s.tasks] }));
    return mapped;
  },

  updateTask: async (id, patch) => {
    const updated = await updateTask(id, {
      title: patch.title,
      description: patch.description !== undefined ? patch.description || null : undefined,
      status: patch.status,
      priority: patch.priority,
      due_date: patch.dueDate !== undefined ? patch.dueDate || null : undefined,
      due_time_label: patch.dueTimeLabel,
      reminder: patch.reminder !== undefined ? patch.reminder || null : undefined,
      tags: patch.tags,
    });
    const mapped = mapTask(updated);
    set((s) => ({
      tasks: s.tasks.map((t) => (t.id === id ? mapped : t)),
    }));
  },

  toggleTaskStatus: async (id) => {
    const current = get().tasks.find((t) => t.id === id);
    if (!current) return;
    const now = new Date();
    const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const reopenedStatus =
      current.dueDate && current.dueDate > todayIso ? 'upcoming' : 'today';
    const nextStatus = current.status === 'completed' ? reopenedStatus : 'completed';
    await get().updateTask(id, { status: nextStatus });
  },

  deleteTask: async (id) => {
    await deleteTask(id);
    set((s) => ({ tasks: s.tasks.filter((t) => t.id !== id) }));
  },

  memories: [],
  memoriesLoading: false,
  memoriesLoaded: false,
  memoriesError: null,

  loadMemories: async () => {
    set({ memoriesLoading: true, memoriesError: null });
    try {
      const page = await fetchMemories(0, 100);
      set({
        memories: page.items.map(mapMemory),
        memoriesLoading: false,
        memoriesLoaded: true,
      });
    } catch (err) {
      set({
        memoriesLoading: false,
        memoriesLoaded: true,
        memoriesError: err instanceof Error ? err.message : 'Failed to load memories',
      });
    }
  },

  searchMemories: async (query) => {
    const hits = await searchMemoriesApi(query, 20);
    return hits.map((hit) => ({
      memory: mapMemory(hit.memory),
      score: hit.score,
    }));
  },

  getRelatedMemories: async (id) => {
    const hits = await fetchRelatedMemories(id, 4);
    return hits.map((hit) => ({
      memory: mapMemory(hit.memory),
      score: hit.score,
    }));
  },

  extractMemories: async (input) => {
    const chosenModel =
      input.model ||
      get().getSectionModel('assistant') ||
      get().provider.selectedModel ||
      '';
    const res = await extractMemoriesApi({
      text: input.text,
      conversation_id: input.conversationId,
      model: chosenModel,
      source: input.source,
    });
    const created = res.created.map(mapMemory);
    if (created.length > 0) {
      set((s) => ({
        memories: [...created, ...s.memories],
      }));
    }
    return {
      created,
      skippedDuplicates: res.skipped_duplicates,
      model: res.model,
    };
  },

  reindexMemories: async (force = false) => {
    const res = await reindexMemoriesApi(force);
    await get().loadMemories();
    return res;
  },

  consolidateMemories: async (options = {}) => {
    const chosenModel =
      options.model ||
      get().getSectionModel('assistant') ||
      get().provider.selectedModel ||
      '';
    const res = await consolidateMemoriesApi({
      dry_run: options.dryRun ?? false,
      similarity_threshold: options.similarityThreshold ?? 0.78,
      promote_working: options.promoteWorking ?? true,
      prune_decayed: options.pruneDecayed ?? false,
      min_retention_score: options.minRetentionScore ?? 20,
      model: chosenModel,
    });
    if (!res.dry_run) {
      await get().loadMemories();
    }
    return res;
  },

  addMemory: async (input) => {
    const created = await createMemory({
      category: input.category,
      content: input.content,
      source: input.source ?? 'Manual Entry',
      source_snippet:
        input.sourceSnippet ?? `Manually committed by user: "${input.content}"`,
      confidence: input.confidence,
      importance: input.importance,
      decay_curve: input.decayCurve,
      related_entities: input.relatedEntities ?? [],
    });
    const mapped = mapMemory(created);
    set((s) => ({ memories: [mapped, ...s.memories] }));
    return mapped;
  },

  updateMemory: async (id, patch) => {
    const updated = await updateMemory(id, {
      category: patch.category,
      content: patch.content,
      source: patch.source,
      source_snippet: patch.sourceSnippet,
      confidence: patch.confidence,
      importance: patch.importance,
      decay_curve: patch.decayCurve,
      related_entities: patch.relatedEntities,
    });
    const mapped = mapMemory(updated);
    set((s) => ({
      memories: s.memories.map((m) => (m.id === id ? mapped : m)),
    }));
  },

  deleteMemory: async (id) => {
    try {
      await deleteMemory(id);
      set((s) => ({ memories: s.memories.filter((m) => m.id !== id) }));
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        set((s) => ({ memories: s.memories.filter((m) => m.id !== id) }));
      }
      throw err;
    }
  },

  collections: [],
  documents: [],
  knowledgeLoading: false,
  knowledgeError: null,

  loadKnowledge: async () => {
    set({ knowledgeLoading: true, knowledgeError: null });
    try {
      const [cols, docs] = await Promise.all([
        fetchCollections(0, 100),
        fetchDocuments(undefined, 0, 100),
      ]);
      set({
        collections: cols.items.map(mapCollection),
        documents: docs.items.map(mapDocument),
        knowledgeLoading: false,
      });
    } catch (err) {
      set({
        knowledgeLoading: false,
        knowledgeError:
          err instanceof Error ? err.message : 'Failed to load knowledge base',
      });
    }
  },

  addCollection: async (name, description = '') => {
    const created = await createCollection({ name, description });
    const mapped = mapCollection(created);
    set((s) => ({ collections: [mapped, ...s.collections] }));
    return mapped;
  },

  removeCollection: async (id) => {
    await deleteCollection(id);
    set((s) => ({
      collections: s.collections.filter((c) => c.id !== id),
      documents: s.documents.filter((d) => d.collectionId !== id),
    }));
  },

  uploadDocument: async (input) => {
    const created = await createDocument({
      collection_id: input.collectionId,
      filename: input.filename,
      file_type: input.fileType,
      content: input.content,
      auto_ingest: input.autoIngest,
      chunk_size: input.chunkSize,
      chunk_overlap: input.chunkOverlap,
      chunk_strategy: input.chunkStrategy,
    });
    const mapped = mapDocument(created);
    set((s) => ({
      documents: [mapped, ...s.documents],
    }));
    await get().loadKnowledge();
    return mapped;
  },

  uploadDocumentFile: async (collectionId, file, options) => {
    const created = await uploadDocumentFileApi(collectionId, file, options);
    const mapped = mapDocument(created);
    set((s) => ({
      documents: [mapped, ...s.documents],
    }));
    await get().loadKnowledge();
    return mapped;
  },

  ingestDocument: async (documentId, config) => {
    const updated = await ingestDocumentApi(documentId, {
      chunk_size: config.chunkSize,
      chunk_overlap: config.chunkOverlap,
      chunk_strategy: config.chunkStrategy,
    });
    const mapped = mapDocument(updated);
    set((s) => ({
      documents: s.documents.map((doc) => (doc.id === documentId ? mapped : doc)),
    }));
    await get().loadKnowledge();
    return mapped;
  },

  removeDocument: async (id) => {
    await deleteDocument(id);
    set((s) => ({
      documents: s.documents.filter((d) => d.id !== id),
    }));
    await get().loadKnowledge();
  },

  searchKnowledgeBase: async (query, collectionId) =>
    searchKnowledge(query, collectionId, 10),

  notifications: [],
  notificationsLoading: false,
  notificationsError: null,

  loadNotifications: async () => {
    set({ notificationsLoading: true, notificationsError: null });
    try {
      const page = await fetchNotifications(0, 100);
      set({
        notifications: page.items.map(mapNotification),
        notificationsLoading: false,
      });
    } catch (err) {
      set({
        notificationsLoading: false,
        notificationsError:
          err instanceof Error ? err.message : 'Failed to load notifications',
      });
    }
  },

  markNotificationRead: async (id) => {
    await markNotificationReadApi(id);
    set((s) => ({
      notifications: s.notifications.map((n) =>
        n.id === id ? { ...n, read: true } : n,
      ),
    }));
  },

  markAllNotificationsRead: async () => {
    await markAllNotificationsReadApi();
    set((s) => ({
      notifications: s.notifications.map((n) => ({ ...n, read: true })),
    }));
  },

  clearNotifications: async () => {
    await clearNotificationsApi();
    set({ notifications: [] });
  },

  workspaceTools: [],
  toolsLoading: false,
  toolsLoaded: false,
  toolsError: null,
  clientLocation: null,
  browserLocationStatus: 'idle',
  browserLocationError: null,

  loadTools: async () => {
    set({ toolsLoading: true, toolsError: null });
    try {
      const items = await fetchTools();
      set({
        workspaceTools: items.map(mapWorkspaceTool),
        toolsLoading: false,
        toolsLoaded: true,
      });
    } catch (err) {
      set({
        toolsLoading: false,
        toolsLoaded: true,
        toolsError: err instanceof Error ? err.message : 'Failed to load workspace tools',
      });
    }
  },

  toggleTool: async (toolId, enabled) => {
    const previous = get().workspaceTools;
    set({
      toolsError: null,
      workspaceTools: previous.map((tool) =>
        tool.id === toolId ? { ...tool, enabled } : tool,
      ),
    });
    try {
      const updated = await updateWorkspaceTool(toolId, { enabled });
      const mapped = mapWorkspaceTool(updated);
      set((s) => ({
        workspaceTools: s.workspaceTools.map((tool) =>
          tool.id === toolId ? mapped : tool,
        ),
        toolsLoaded: true,
      }));
      return mapped;
    } catch (err) {
      set({
        workspaceTools: previous,
        toolsError: err instanceof Error ? err.message : 'Failed to update tool setting',
      });
      throw err;
    }
  },

  updateToolConfig: async (toolId, config) => {
    const previous = get().workspaceTools;
    set({
      toolsError: null,
      workspaceTools: previous.map((tool) =>
        tool.id === toolId ? { ...tool, config: { ...tool.config, ...config } } : tool,
      ),
    });
    try {
      const updated = await updateWorkspaceTool(toolId, { config });
      const mapped = mapWorkspaceTool(updated);
      set((s) => ({
        workspaceTools: s.workspaceTools.map((tool) =>
          tool.id === toolId ? mapped : tool,
        ),
        toolsLoaded: true,
      }));
      return mapped;
    } catch (err) {
      set({
        workspaceTools: previous,
        toolsError: err instanceof Error ? err.message : 'Failed to update tool configuration',
      });
      throw err;
    }
  },

  runToolTest: async (toolId, args = {}) => {
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
    const response = await testWorkspaceTool(toolId, {
      args,
      client_timezone: timezone,
      client_location: (get().clientLocation ?? undefined) as
        | Record<string, unknown>
        | undefined,
    });
    return {
      toolId: response.tool_id,
      toolName: response.tool_name,
      argumentsSummary: response.arguments_summary,
      durationMs: response.duration_ms,
      result: response.result,
    };
  },

  detectBrowserLocation: async () => {
    if (
      typeof navigator === 'undefined' ||
      !navigator.geolocation ||
      typeof navigator.geolocation.getCurrentPosition !== 'function'
    ) {
      set({
        browserLocationStatus: 'unsupported',
        browserLocationError: 'Browser geolocation API is unavailable in this environment.',
      });
      return null;
    }

    set({ browserLocationStatus: 'requesting', browserLocationError: null });
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;

    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          const snapshot: ClientLocationSnapshot = {
            latitude: Number(position.coords.latitude.toFixed(6)),
            longitude: Number(position.coords.longitude.toFixed(6)),
            accuracy: Math.round(position.coords.accuracy),
            ...(timezone ? { timezone } : {}),
          };
          set({
            clientLocation: snapshot,
            browserLocationStatus: 'granted',
            browserLocationError: null,
          });
          resolve(snapshot);
        },
        (error) => {
          set({
            browserLocationStatus: 'denied',
            browserLocationError: error.message || 'Location permission was denied.',
          });
          resolve(null);
        },
        { enableHighAccuracy: false, timeout: 10_000, maximumAge: 300_000 },
      );
    });
  },

  integrationsOverview: null,
  githubDetail: null,
  integrationsLoading: false,
  integrationsLoaded: false,
  integrationsError: null,

  loadIntegrations: async () => {
    set({ integrationsLoading: true, integrationsError: null });
    try {
      const overview = await fetchIntegrationsOverview();
      set({
        integrationsOverview: overview,
        integrationsLoading: false,
        integrationsLoaded: true,
      });
    } catch (err) {
      set({
        integrationsLoading: false,
        integrationsLoaded: true,
        integrationsError:
          err instanceof Error ? err.message : 'Failed to load integrations',
      });
    }
  },

  loadGitHubDetail: async () => {
    try {
      const detail = await fetchGitHubIntegration();
      set((s) => ({
        githubDetail: detail,
        integrationsLoaded: true,
        integrationsOverview: s.integrationsOverview
          ? { ...s.integrationsOverview, github: detail.integration }
          : s.integrationsOverview,
      }));
      return detail;
    } catch {
      return null;
    }
  },

  connectGitHubWithPat: async (token, readonlyMode = true) => {
    const detail = await connectGitHubPat(token, readonlyMode);
    set((s) => ({
      githubDetail: detail,
      integrationsLoaded: true,
      integrationsError: null,
      integrationsOverview: s.integrationsOverview
        ? { ...s.integrationsOverview, github: detail.integration }
        : s.integrationsOverview,
    }));
    return detail;
  },

  verifyGitHub: async () => {
    await verifyGitHubIntegration();
    await Promise.all([get().loadIntegrations(), get().loadGitHubDetail()]);
  },

  discoverGitHub: async () => {
    await discoverGitHubTools();
    await Promise.all([get().loadIntegrations(), get().loadGitHubDetail()]);
  },

  toggleGitHubTool: async (toolId, enabled) => {
    const updated = await updateGitHubTool(toolId, enabled);
    set((s) => {
      if (!s.githubDetail) return s;
      const nextTools = s.githubDetail.tools.map((t) =>
        t.id === toolId ? updated : t,
      );
      const nextSummary = {
        ...s.githubDetail.integration,
        enabled_tools_count: nextTools.filter((t) => t.enabled).length,
      };
      return {
        githubDetail: {
          ...s.githubDetail,
          integration: nextSummary,
          tools: nextTools,
        },
        integrationsOverview: s.integrationsOverview
          ? { ...s.integrationsOverview, github: nextSummary }
          : s.integrationsOverview,
      };
    });
  },

  bulkGitHubTools: async (action, readonlyMode) => {
    const detail = await bulkUpdateGitHubTools(action, readonlyMode);
    set((s) => ({
      githubDetail: detail,
      integrationsOverview: s.integrationsOverview
        ? { ...s.integrationsOverview, github: detail.integration }
        : s.integrationsOverview,
    }));
  },

  updateGitHubReadonlyMode: async (readonlyMode) => {
    const detail = await updateGitHubSettings(readonlyMode);
    set((s) => ({
      githubDetail: detail,
      integrationsOverview: s.integrationsOverview
        ? { ...s.integrationsOverview, github: detail.integration }
        : s.integrationsOverview,
    }));
  },

  disconnectGitHubAccount: async () => {
    const summary = await disconnectGitHubIntegration();
    set((s) => ({
      githubDetail: {
        integration: summary,
        tools: [],
        activity: [],
        permissions_summary: {
          access_level: 'not_connected',
          readonly_mode: true,
          read_tools_enabled: 0,
          write_tools_enabled: 0,
          admin_tools_enabled: 0,
        },
      },
      integrationsOverview: s.integrationsOverview
        ? { ...s.integrationsOverview, github: summary }
        : s.integrationsOverview,
    }));
  },
}));
