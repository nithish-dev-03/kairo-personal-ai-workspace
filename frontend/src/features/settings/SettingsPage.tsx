import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Bell,
  Brain,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  Palette,
  Plug,
  RefreshCw,
  RotateCcw,
  Settings,
  Shield,
  Sliders,
  Square,
  Trash2,
  User,
  Volume2,
} from 'lucide-react';
import { toast } from 'sonner';
import { ConfirmationDialog } from '@/components/common/confirmation-dialog';
import { PageHeader } from '@/components/common/page-header';
import { StatusBadge } from '@/components/common/status-badge';
import { PageContainer } from '@/components/layout/page-container';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import {
  applyWorkspaceThemeColors,
  DEFAULT_THEME_COLORS,
  THEME_COLOR_PRESETS,
  type WorkspaceThemeColors,
} from '@/lib/theme';
import { synthesizeVoiceSpeech } from '@/services/voiceApi';
import { useAuthStore } from '@/store/useAuthStore';
import {
  useWorkspaceStore,
  type DefaultDecayCurve,
  type ModelSection,
} from '@/store/useWorkspaceStore';
import {
  DEFAULT_WORKSPACE_ROLE,
  WORKSPACE_ROLES,
  type AIModelId,
  type WorkspaceRole,
} from '@/types';

type SettingsSection =
  | 'profile'
  | 'providers'
  | 'ai-preferences'
  | 'memory'
  | 'security'
  | 'notifications'
  | 'appearance';

const SECTIONS: Array<{ id: SettingsSection; label: string; icon: typeof User }> = [
  { id: 'profile', label: 'Profile', icon: User },
  { id: 'providers', label: 'AI Providers', icon: KeyRound },
  { id: 'ai-preferences', label: 'AI Preferences', icon: Sliders },
  { id: 'memory', label: 'Memory Settings', icon: Brain },
  { id: 'security', label: 'Security', icon: Shield },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'appearance', label: 'Appearance', icon: Palette },
];

const MODEL_SECTION_ROWS: Array<{ id: ModelSection; label: string }> = [
  { id: 'assistant', label: 'AI Assistant (Text Chat)' },
  { id: 'transcribe', label: 'Speech Transcribe (Audio Input)' },
  { id: 'tts', label: 'Text-to-Speech (Speaker Output)' },
  { id: 'voice', label: 'Voice Interface' },
  { id: 'dashboard', label: 'Dashboard Quick Prompt' },
  { id: 'knowledge', label: 'Knowledge Base (RAG)' },
  { id: 'workflows', label: 'Workflows Pipeline' },
];

function formatTimestamp(iso?: string | null): string {
  if (!iso) return 'Never';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString();
}

export function SettingsPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTabParam = searchParams.get('tab');
  const tabParam = (
    rawTabParam === 'context-management' ? 'ai-preferences' : rawTabParam
  ) as SettingsSection | null;
  const [activeSection, setActiveSection] = useState<SettingsSection>(
    tabParam && SECTIONS.some((s) => s.id === tabParam) ? tabParam : 'profile',
  );

  useEffect(() => {
    if (tabParam && SECTIONS.some((s) => s.id === tabParam) && tabParam !== activeSection) {
      setActiveSection(tabParam);
    }
  }, [tabParam, activeSection]);

  const authUser = useAuthStore((s) => s.user);
  const initializeAuth = useAuthStore((s) => s.initializeAuth);
  const logout = useAuthStore((s) => s.logout);

  const user = useWorkspaceStore((s) => s.user);
  const updateUserProfile = useWorkspaceStore((s) => s.updateUserProfile);
  const provider = useWorkspaceStore((s) => s.provider);
  const availableModels = useWorkspaceStore((s) => s.availableModels);
  const loadProviderSettings = useWorkspaceStore((s) => s.loadProviderSettings);
  const saveProviderKey = useWorkspaceStore((s) => s.saveProviderKey);
  const removeProviderKey = useWorkspaceStore((s) => s.removeProviderKey);
  const setProviderModel = useWorkspaceStore((s) => s.setProviderModel);
  const testProvider = useWorkspaceStore((s) => s.testProvider);
  const preferences = useWorkspaceStore((s) => s.preferences);
  const updatePreferences = useWorkspaceStore((s) => s.updatePreferences);
  const resetPreferences = useWorkspaceStore((s) => s.resetPreferences);
  const sectionModels = useWorkspaceStore((s) => s.sectionModels);
  const getSectionModel = useWorkspaceStore((s) => s.getSectionModel);
  const setSectionModel = useWorkspaceStore((s) => s.setSectionModel);
  const resetSectionModels = useWorkspaceStore((s) => s.resetSectionModels);
  const availableVoices = useWorkspaceStore((s) => s.availableVoices);
  const voicesLoading = useWorkspaceStore((s) => s.voicesLoading);
  const voicesLoaded = useWorkspaceStore((s) => s.voicesLoaded);
  const ttsVoice = useWorkspaceStore((s) => s.ttsVoice);
  const setTtsVoice = useWorkspaceStore((s) => s.setTtsVoice);
  const loadAvailableVoices = useWorkspaceStore((s) => s.loadAvailableVoices);
  const memories = useWorkspaceStore((s) => s.memories);
  const reindexMemories = useWorkspaceStore((s) => s.reindexMemories);
  const githubDetail = useWorkspaceStore((s) => s.githubDetail);
  const integrationsOverview = useWorkspaceStore((s) => s.integrationsOverview);
  const notifications = useWorkspaceStore((s) => s.notifications);
  const markAllNotificationsRead = useWorkspaceStore((s) => s.markAllNotificationsRead);
  const clearNotifications = useWorkspaceStore((s) => s.clearNotifications);
  const sidebarCollapsed = useWorkspaceStore((s) => s.sidebarCollapsed);
  const toggleSidebar = useWorkspaceStore((s) => s.toggleSidebar);
  const contextSettings = useWorkspaceStore((s) => s.contextSettings);
  const contextSettingsLoaded = useWorkspaceStore((s) => s.contextSettingsLoaded);
  const loadContextSettings = useWorkspaceStore((s) => s.loadContextSettings);
  const saveContextSettings = useWorkspaceStore((s) => s.saveContextSettings);

  // Context Management form state
  const [ctxManualMin, setCtxManualMin] = useState(contextSettings.manualMinPct);
  const [ctxSmartThreshold, setCtxSmartThreshold] = useState(
    contextSettings.smartThresholdPct,
  );
  const [ctxTargetUsage, setCtxTargetUsage] = useState(contextSettings.targetUsagePct);
  const [ctxSmartEnabled, setCtxSmartEnabled] = useState(
    contextSettings.smartRecommendationsEnabled,
  );
  const [savingContextSettings, setSavingContextSettings] = useState(false);

  // Voice & TTS preview
  const [voiceLanguageFilter, setVoiceLanguageFilter] = useState('en-US');
  const [voiceSearchQuery, setVoiceSearchQuery] = useState('');
  const [voicePreviewLoading, setVoicePreviewLoading] = useState(false);
  const [voicePreviewPlaying, setVoicePreviewPlaying] = useState(false);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const previewUrlRef = useRef<string | null>(null);
  const autoVoicesAttemptedRef = useRef(false);

  // Profile form state (synced when hydrated user arrives)
  const [nameDraft, setNameDraft] = useState(user.name);
  const [roleDraft, setRoleDraft] = useState<WorkspaceRole>(
    WORKSPACE_ROLES.includes(user.role) ? user.role : DEFAULT_WORKSPACE_ROLE,
  );
  const [wsDraft, setWsDraft] = useState(user.workspaceName);
  const [savingProfile, setSavingProfile] = useState(false);

  // Provider API key dialog & expansion
  const [keyModalOpen, setKeyModalOpen] = useState(false);
  const [newKeyInput, setNewKeyInput] = useState('');
  const [showKeyInput, setShowKeyInput] = useState(false);
  const [removeKeyConfirmOpen, setRemoveKeyConfirmOpen] = useState(false);
  const [showAllModels, setShowAllModels] = useState(false);

  // Memory & Security actions
  const [reindexingMemories, setReindexingMemories] = useState(false);
  const [refreshingSession, setRefreshingSession] = useState(false);

  useEffect(() => {
    setNameDraft(user.name);
    setRoleDraft(WORKSPACE_ROLES.includes(user.role) ? user.role : DEFAULT_WORKSPACE_ROLE);
    setWsDraft(user.workspaceName);
  }, [user.name, user.role, user.workspaceName]);

  useEffect(() => {
    void loadProviderSettings();
  }, [loadProviderSettings]);

  useEffect(() => {
    if (activeSection === 'ai-preferences' && !contextSettingsLoaded) {
      void loadContextSettings();
    }
  }, [activeSection, contextSettingsLoaded, loadContextSettings]);

  useEffect(() => {
    setCtxManualMin(contextSettings.manualMinPct);
    setCtxSmartThreshold(contextSettings.smartThresholdPct);
    setCtxTargetUsage(contextSettings.targetUsagePct);
    setCtxSmartEnabled(contextSettings.smartRecommendationsEnabled);
  }, [contextSettings]);

  const ctxValidationError = (() => {
    if (!Number.isInteger(ctxManualMin) || ctxManualMin < 1 || ctxManualMin > 30) {
      return 'Manual compaction minimum must be between 1% and 30%.';
    }
    if (
      !Number.isInteger(ctxSmartThreshold) ||
      ctxSmartThreshold < 50 ||
      ctxSmartThreshold > 95
    ) {
      return 'Smart compaction threshold must be between 50% and 95%.';
    }
    if (!Number.isInteger(ctxTargetUsage) || ctxTargetUsage < 30 || ctxTargetUsage > 80) {
      return 'Target context usage after compaction must be between 30% and 80%.';
    }
    if (ctxTargetUsage > ctxSmartThreshold - 10) {
      return `Target usage (${ctxTargetUsage}%) must be at least 10 percentage points below smart threshold (${ctxSmartThreshold}%).`;
    }
    return null;
  })();

  async function handleSaveContextSettings() {
    if (ctxValidationError) return;
    setSavingContextSettings(true);
    try {
      await saveContextSettings({
        manualMinPct: ctxManualMin,
        smartThresholdPct: ctxSmartThreshold,
        targetUsagePct: ctxTargetUsage,
        smartRecommendationsEnabled: ctxSmartEnabled,
      });
      toast.success('Context Management settings saved');
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Unable to save Context Management settings',
      );
    } finally {
      setSavingContextSettings(false);
    }
  }

  useEffect(() => {
    if (
      activeSection === 'ai-preferences' &&
      !autoVoicesAttemptedRef.current &&
      !voicesLoaded &&
      !voicesLoading &&
      (provider.status === 'connected' || availableModels.length > 0)
    ) {
      autoVoicesAttemptedRef.current = true;
      void loadAvailableVoices({ languageCode: voiceLanguageFilter });
    }
  }, [
    activeSection,
    availableModels.length,
    loadAvailableVoices,
    provider.status,
    voiceLanguageFilter,
    voicesLoaded,
    voicesLoading,
  ]);

  function stopVoicePreview() {
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
      previewAudioRef.current = null;
    }
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setVoicePreviewPlaying(false);
    setVoicePreviewLoading(false);
  }

  useEffect(() => {
    return () => stopVoicePreview();
  }, []);

  async function handlePreviewVoice() {
    if (voicePreviewPlaying) {
      stopVoicePreview();
      return;
    }
    stopVoicePreview();
    setVoicePreviewLoading(true);
    try {
      const ttsModel = useWorkspaceStore.getState().getSectionModel('tts');
      const activeVoiceObj = availableVoices.find((v) => v.id === ttsVoice);
      const sampleName = activeVoiceObj?.displayName || ttsVoice || 'Kore';
      const blob = await synthesizeVoiceSpeech(
        `Hello! I am ${sampleName}, your Kairo text-to-speech voice.`,
        { model: ttsModel, voice: ttsVoice },
      );
      const url = URL.createObjectURL(blob);
      previewUrlRef.current = url;
      const audio = new Audio(url);
      previewAudioRef.current = audio;
      audio.onended = () => stopVoicePreview();
      audio.onerror = () => {
        stopVoicePreview();
        toast.error('Unable to play voice preview.');
      };
      setVoicePreviewLoading(false);
      setVoicePreviewPlaying(true);
      await audio.play();
    } catch (err) {
      stopVoicePreview();
      toast.error(err instanceof Error ? err.message : 'Unable to preview voice');
    }
  }

  function selectSection(sec: SettingsSection) {
    setActiveSection(sec);
    setSearchParams({ tab: sec });
  }

  const profileDirty =
    nameDraft !== user.name ||
    roleDraft !== user.role ||
    wsDraft !== user.workspaceName;

  async function handleSaveProfile() {
    setSavingProfile(true);
    try {
      await updateUserProfile({
        name: nameDraft.trim() || user.name,
        role: roleDraft || DEFAULT_WORKSPACE_ROLE,
        workspaceName: wsDraft.trim() || user.workspaceName,
      });
      toast.success('Profile settings updated');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to update profile');
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleSaveKey() {
    if (newKeyInput.trim().length < 20) {
      toast.error('Enter a valid Google API key');
      return;
    }
    try {
      await saveProviderKey(newKeyInput);
      setNewKeyInput('');
      setKeyModalOpen(false);
      toast.success('Gemini API key saved securely');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to save API key');
    }
  }

  async function handleTestProvider() {
    const ok = await testProvider();
    if (ok) {
      toast.success('Gemini connection validated');
    } else {
      toast.error('Gemini validation failed');
    }
  }

  async function handleReindexMemories() {
    setReindexingMemories(true);
    try {
      const res = await reindexMemories(true);
      toast.success(`Reindexed ${res.reindexed} of ${res.total} memory vector(s)`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to reindex memories');
    } finally {
      setReindexingMemories(false);
    }
  }

  async function handleRefreshSession() {
    setRefreshingSession(true);
    try {
      await initializeAuth();
      toast.success('Authenticated session refreshed');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to refresh session');
    } finally {
      setRefreshingSession(false);
    }
  }

  const embeddedMemoriesCount = useMemo(
    () => memories.filter((m) => m.dimensions > 0).length,
    [memories],
  );
  const activeMemoryCategoriesCount = useMemo(
    () => new Set(memories.map((m) => m.category)).size,
    [memories],
  );
  const unreadNotificationsCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications],
  );
  const githubSummary = githubDetail?.integration ?? integrationsOverview?.github;
  const githubConnected = githubSummary?.connection_status === 'connected';
  const overrideCount = Object.keys(sectionModels).length;
  const visibleModels = showAllModels ? availableModels : availableModels.slice(0, 8);

  return (
    <PageContainer>
      <PageHeader
        eyebrow="Workspace Configuration"
        eyebrowIcon={<Settings className="h-3.5 w-3.5" />}
        title="Settings"
        description="Manage profile details, AI providers, memory retention, security, notifications, and workspace preferences."
      />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[220px_minmax(0,1fr)] xl:grid-cols-[240px_minmax(0,1fr)] items-start">
        {/* Left Settings Navigation */}
        <nav
          aria-label="Settings sections"
          className="min-w-0 flex flex-row lg:flex-col lg:sticky lg:top-4 gap-1 overflow-x-auto rounded-xl border border-border-subtle bg-sidebar p-2"
        >
          {SECTIONS.map((sec) => {
            const Icon = sec.icon;
            const active = activeSection === sec.id;
            return (
              <button
                key={sec.id}
                type="button"
                onClick={() => selectSection(sec.id)}
                className={cn(
                  'flex min-h-[40px] shrink-0 items-center justify-between gap-2.5 whitespace-nowrap rounded-lg px-3 py-2 text-[13px] transition-colors text-left',
                  active
                    ? 'bg-primary-muted text-primary font-medium'
                    : 'text-secondary-foreground hover:bg-surface-hover hover:text-foreground',
                )}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{sec.label}</span>
                </span>
                {sec.id === 'providers' && (
                  <span
                    className={cn(
                      'h-2 w-2 rounded-full shrink-0',
                      provider.status === 'connected'
                        ? 'bg-success'
                        : provider.status === 'error'
                          ? 'bg-destructive'
                          : 'bg-warning',
                    )}
                  />
                )}
                {sec.id === 'notifications' && unreadNotificationsCount > 0 && (
                  <span className="rounded-full bg-primary/20 px-1.5 py-0.5 font-mono text-[10px] text-primary">
                    {unreadNotificationsCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Right Settings Panel */}
        <div className="min-w-0 w-full space-y-6">
          {/* 1. PROFILE */}
          {activeSection === 'profile' && (
            <Card className="bg-sidebar p-4 sm:p-6 space-y-5 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border-subtle pb-4">
                <div className="flex items-center gap-3.5">
                  <div className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/20 border border-primary/40 text-sm font-semibold text-primary">
                    {user.avatarInitials}
                  </div>
                  <div>
                    <h2 className="text-lg font-medium text-foreground">Profile Settings</h2>
                    <p className="text-xs text-secondary-foreground">
                      Update your display identity and workspace metadata.
                    </p>
                  </div>
                </div>
                {user.workspaceSlug && (
                  <Badge variant="elevated" className="font-mono text-[11px]">
                    slug: {user.workspaceSlug}
                  </Badge>
                )}
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="set-name">Full Name</Label>
                  <Input
                    id="set-name"
                    value={nameDraft}
                    onChange={(e) => setNameDraft(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="set-email">Email</Label>
                  <Input
                    id="set-email"
                    type="email"
                    disabled
                    readOnly
                    value={user.email}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="set-role">Role</Label>
                  <select
                    id="set-role"
                    value={roleDraft}
                    onChange={(e) => setRoleDraft(e.target.value as WorkspaceRole)}
                    className="h-9 w-full min-w-0 max-w-full rounded-lg border border-border bg-sidebar glass-control px-3 py-1.5 text-sm text-foreground transition-colors duration-150 focus-visible:outline-none focus-visible:border-primary"
                  >
                    {WORKSPACE_ROLES.map((roleOption) => (
                      <option key={roleOption} value={roleOption}>
                        {roleOption}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="set-ws">Workspace Title</Label>
                  <Input
                    id="set-ws"
                    value={wsDraft}
                    onChange={(e) => setWsDraft(e.target.value)}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={!profileDirty || savingProfile}
                  onClick={() => {
                    setNameDraft(user.name);
                    setRoleDraft(
                      WORKSPACE_ROLES.includes(user.role) ? user.role : DEFAULT_WORKSPACE_ROLE,
                    );
                    setWsDraft(user.workspaceName);
                  }}
                >
                  Reset
                </Button>
                <Button
                  type="button"
                  disabled={savingProfile || !profileDirty}
                  onClick={() => void handleSaveProfile()}
                >
                  {savingProfile && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Save Profile</span>
                </Button>
              </div>
            </Card>
          )}

          {/* 2. AI PROVIDERS & EXTERNAL CONNECTORS */}
          {activeSection === 'providers' && (
            <div className="space-y-5">
              <Card className="bg-sidebar p-4 sm:p-6 space-y-5 min-w-0">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border-subtle pb-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-lg font-medium text-foreground">
                        Google Gemini Provider
                      </h2>
                      <StatusBadge
                        label={provider.status}
                        tone={
                          provider.status === 'connected'
                            ? 'success'
                            : provider.status === 'error'
                              ? 'destructive'
                              : provider.status === 'validating'
                                ? 'warning'
                                : 'neutral'
                        }
                        pulse={provider.status === 'validating'}
                      />
                    </div>
                    <p className="mt-1 text-xs text-secondary-foreground">
                      Your key is encrypted and stored by the backend. It is never returned to the browser.
                    </p>
                  </div>
                </div>

                {provider.status === 'error' && provider.errorMessage && (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive"
                  >
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{provider.errorMessage}</span>
                  </div>
                )}

                <div className="rounded-xl border border-border-subtle bg-surface p-4 space-y-4">
                  <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                    <div>
                      <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                        Stored API Key
                      </span>
                      <p className="mt-1 font-mono text-sm text-foreground">
                        {provider.maskedKey ?? 'No key configured'}
                      </p>
                      <p className="mt-0.5 font-mono text-[11px] text-secondary-foreground">
                        Last validated: {formatTimestamp(provider.lastValidatedAt)}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => setKeyModalOpen(true)}
                      >
                        {provider.maskedKey ? 'Replace Key' : 'Add API Key'}
                      </Button>
                      <Button
                        size="sm"
                        onClick={() => void handleTestProvider()}
                        disabled={provider.status === 'validating'}
                      >
                        {provider.status === 'validating' ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            <span>Testing...</span>
                          </>
                        ) : (
                          <>
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>Test Connection</span>
                          </>
                        )}
                      </Button>
                      {provider.maskedKey && (
                        <Button
                          size="sm"
                          variant="destructive"
                          onClick={() => setRemoveKeyConfirmOpen(true)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Remove</span>
                        </Button>
                      )}
                    </div>
                  </div>

                  <div className="border-t border-border-subtle pt-3 space-y-2 text-xs text-secondary-foreground">
                    <div className="flex items-center justify-between gap-2">
                      <span>
                        {provider.maskedKey
                          ? `Live models discovered (${availableModels.length})`
                          : 'Models are fetched live from Google after the key is saved.'}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {availableModels.length > 8 && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setShowAllModels((prev) => !prev)}
                          >
                            {showAllModels ? 'Show fewer' : `Show all (${availableModels.length})`}
                          </Button>
                        )}
                        {provider.maskedKey && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => void loadProviderSettings()}
                          >
                            Refresh Models
                          </Button>
                        )}
                      </div>
                    </div>
                    {visibleModels.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {visibleModels.map((m) => (
                          <Badge key={m.id} variant="secondary" className="font-mono text-[10px]">
                            {m.id}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </Card>

              {/* External MCP Connectors Overview */}
              <Card className="bg-sidebar p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <Plug className="h-4 w-4 text-primary" />
                      <h2 className="text-base font-medium text-foreground">
                        External MCP Connectors
                      </h2>
                      <StatusBadge
                        label={githubConnected ? 'GitHub Connected' : 'Not Connected'}
                        tone={githubConnected ? 'success' : 'neutral'}
                      />
                    </div>
                    <p className="text-xs text-secondary-foreground">
                      {githubConnected
                        ? `Connected to GitHub MCP as @${githubSummary?.account_identifier} (${githubSummary?.enabled_tools_count ?? 0}/${githubSummary?.available_tools_count ?? 0} tools enabled).`
                        : 'Connect GitHub Official Remote MCP to discover repository, issue, and pull-request tools.'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => navigate('/integrations')}
                    >
                      Open Integrations
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => navigate('/integrations/github')}
                    >
                      {githubConnected ? 'Manage GitHub MCP' : 'Configure GitHub MCP'}
                    </Button>
                  </div>
                </div>
              </Card>
            </div>
          )}

          {/* 3. AI PREFERENCES */}
          {activeSection === 'ai-preferences' && (
            <Card className="bg-sidebar p-4 sm:p-6 space-y-5 min-w-0 overflow-hidden">
              <div>
                <h2 className="text-lg font-medium text-foreground">AI Preferences</h2>
                <p className="text-xs text-secondary-foreground">
                  Choose default reasoning models, per-section overrides, voice output, and citation behavior.
                </p>
              </div>
              <div className="space-y-1.5 w-full max-w-md min-w-0">
                <Label htmlFor="pref-model">Default Workspace Model</Label>
                {availableModels.length === 0 ? (
                  <p className="rounded-lg border border-border-subtle bg-surface px-3 py-2 text-xs text-secondary-foreground">
                    Configure a Gemini API key under AI Providers to load live models.
                  </p>
                ) : (
                  <select
                    id="pref-model"
                    value={provider.selectedModel}
                    onChange={async (e) => {
                      try {
                        await setProviderModel(e.target.value as AIModelId);
                        toast.success('Updated default model');
                      } catch (error) {
                        toast.error(
                          error instanceof Error ? error.message : 'Unable to update default model',
                        );
                      }
                    }}
                    className="h-9 min-w-0 w-full max-w-full rounded-lg border border-border bg-surface px-3 text-[13px] text-foreground focus:border-primary focus:outline-none"
                  >
                    {availableModels.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} ({m.contextWindow})
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {availableModels.length > 0 && (
                <div className="space-y-3 border-t border-border-subtle pt-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-medium text-foreground">
                        Per-Section Model Overrides
                      </h3>
                      <p className="text-xs text-secondary-foreground">
                        Choose independent models per feature section (stored in browser localStorage).
                      </p>
                    </div>
                    {overrideCount > 0 && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          resetSectionModels();
                          toast.success('Reset all section model overrides to default');
                        }}
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>Reset Overrides ({overrideCount})</span>
                      </Button>
                    )}
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {MODEL_SECTION_ROWS.map((sec) => {
                      const ttsModels = availableModels.filter((m) =>
                        m.id.toLowerCase().includes('tts'),
                      );
                      const chatModels = availableModels.filter((m) => {
                        const lower = m.id.toLowerCase();
                        return (
                          !lower.includes('tts') &&
                          !lower.includes('-image') &&
                          !lower.includes('image-') &&
                          !lower.includes('lyria') &&
                          !lower.includes('omni') &&
                          !lower.includes('embedding')
                        );
                      });
                      const options =
                        sec.id === 'tts'
                          ? ttsModels.length > 0
                            ? ttsModels
                            : availableModels
                          : chatModels.length > 0
                            ? chatModels
                            : availableModels;
                      return (
                        <div key={sec.id} className="min-w-0 space-y-1">
                          <Label htmlFor={`sec-model-${sec.id}`}>{sec.label}</Label>
                          <select
                            id={`sec-model-${sec.id}`}
                            value={getSectionModel(sec.id)}
                            onChange={(e) => {
                              setSectionModel(sec.id, e.target.value);
                              toast.success(`Updated ${sec.label} model`);
                            }}
                            className="h-9 min-w-0 w-full max-w-full rounded-lg border border-border bg-surface px-3 text-xs text-foreground focus:border-primary focus:outline-none"
                          >
                            {options.map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.name} ({m.contextWindow})
                              </option>
                            ))}
                          </select>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Dynamic TTS Voice Selection */}
              {availableModels.length > 0 && (
                <div className="space-y-3 border-t border-border-subtle pt-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-medium text-foreground">
                        Text-to-Speech Voice (Live Gemini Library)
                      </h3>
                      <p className="text-xs text-secondary-foreground">
                        Dynamically loaded from your Gemini voice library for Speaker playback.
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={voicesLoading}
                      onClick={() =>
                        void loadAvailableVoices({
                          languageCode: voiceLanguageFilter,
                          search: voiceSearchQuery,
                          force: true,
                        })
                      }
                    >
                      <RefreshCw className={cn('h-3.5 w-3.5', voicesLoading && 'animate-spin')} />
                      <span>{voicesLoading ? 'Loading...' : 'Refresh Voices'}</span>
                    </Button>
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                    <div className="min-w-0 sm:col-span-4">
                      <select
                        aria-label="TTS voice language filter"
                        value={voiceLanguageFilter}
                        onChange={(e) => {
                          const nextLang = e.target.value;
                          setVoiceLanguageFilter(nextLang);
                          void loadAvailableVoices({
                            languageCode: nextLang,
                            search: voiceSearchQuery,
                            force: true,
                          });
                        }}
                        className="h-9 min-w-0 w-full max-w-full rounded-lg border border-border bg-surface px-3 text-xs text-foreground focus:border-primary focus:outline-none"
                      >
                        <option value="">All Languages</option>
                        <option value="en-US">English (US)</option>
                        <option value="en-GB">English (UK)</option>
                        <option value="en-IN">English (India)</option>
                        <option value="es-ES">Spanish (ES)</option>
                        <option value="fr-FR">French (FR)</option>
                        <option value="de-DE">German (DE)</option>
                        <option value="ja-JP">Japanese (JP)</option>
                      </select>
                    </div>
                    <div className="min-w-0 sm:col-span-5">
                      <Input
                        aria-label="Filter TTS voices"
                        value={voiceSearchQuery}
                        onChange={(e) => setVoiceSearchQuery(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            void loadAvailableVoices({
                              languageCode: voiceLanguageFilter,
                              search: voiceSearchQuery,
                              force: true,
                            });
                          }
                        }}
                        placeholder="Filter voice name or style (e.g. warm, Kore)..."
                        className="h-9 min-w-0 w-full text-xs"
                      />
                    </div>
                    <div className="min-w-0 sm:col-span-3">
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        className="h-9 w-full"
                        onClick={() =>
                          void loadAvailableVoices({
                            languageCode: voiceLanguageFilter,
                            search: voiceSearchQuery,
                            force: true,
                          })
                        }
                        disabled={voicesLoading}
                      >
                        Search Voices
                      </Button>
                    </div>
                  </div>

                  <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center">
                    <select
                      id="tts-voice-select"
                      aria-label="TTS voice"
                      value={ttsVoice}
                      onChange={(e) => {
                        setTtsVoice(e.target.value);
                        toast.success(`Selected TTS voice "${e.target.value}"`);
                      }}
                      className="h-9 min-w-0 w-full max-w-full sm:flex-1 rounded-lg border border-border bg-surface px-3 text-xs text-foreground focus:border-primary focus:outline-none"
                    >
                      {availableVoices.length === 0 && (
                        <option value={ttsVoice || 'kore'}>
                          {voicesLoading ? 'Loading live Gemini voices...' : `${ttsVoice || 'kore'} (default)`}
                        </option>
                      )}
                      {availableVoices.length > 0 &&
                        !availableVoices.some((v) => v.id === ttsVoice) && (
                          <option value={ttsVoice}>{ttsVoice}</option>
                        )}
                      {availableVoices.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.displayName}
                          {v.gender ? ` · ${v.gender}` : ''}
                          {v.accent || v.languageCode ? ` · ${v.accent || v.languageCode}` : ''}
                          {v.persona ? ` (${v.persona})` : ''}
                        </option>
                      ))}
                    </select>

                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={voicePreviewLoading}
                      onClick={() => void handlePreviewVoice()}
                      className="h-9 shrink-0"
                    >
                      {voicePreviewLoading ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-info" />
                      ) : voicePreviewPlaying ? (
                        <Square className="h-3.5 w-3.5 fill-current text-info" />
                      ) : (
                        <Volume2 className="h-3.5 w-3.5 text-info" />
                      )}
                      <span>
                        {voicePreviewLoading
                          ? 'Generating...'
                          : voicePreviewPlaying
                            ? 'Stop Preview'
                            : 'Preview Voice'}
                      </span>
                    </Button>
                  </div>

                  {(() => {
                    const currentVoice = availableVoices.find((v) => v.id === ttsVoice);
                    if (!currentVoice) return null;
                    return (
                      <p className="rounded-lg border border-border-subtle bg-surface-lowest px-3 py-2 text-[11px] text-secondary-foreground">
                        <span className="font-medium text-foreground">{currentVoice.displayName}</span>
                        {currentVoice.pitch ? ` · ${currentVoice.pitch} pitch` : ''}
                        {currentVoice.description ? ` — ${currentVoice.description}` : ''}
                      </p>
                    );
                  })()}
                </div>
              )}

              <div className="flex items-center justify-between gap-4 rounded-lg border border-border-subtle bg-surface p-4">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-foreground">
                    Inline Source Citations
                  </p>
                  <p className="text-xs text-secondary-foreground">
                    Display matched memory, web search, and RAG chunk chips below AI replies.
                  </p>
                </div>
                <Switch
                  aria-label="Inline Source Citations"
                  checked={preferences.citationChipsEnabled}
                  onCheckedChange={(v) =>
                    updatePreferences({ citationChipsEnabled: v })
                  }
                />
              </div>

              {/* Context Management Settings */}
              <div
                id="context-management"
                className="space-y-4 border-t border-border-subtle pt-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="text-base font-medium text-foreground">
                      Context Management
                    </h3>
                    <p className="text-xs text-secondary-foreground">
                      Control manual compaction eligibility, smart compaction recommendation thresholds, and target context usage. Original conversation messages are never deleted.
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setCtxManualMin(5);
                      setCtxSmartThreshold(85);
                      setCtxTargetUsage(65);
                      setCtxSmartEnabled(true);
                    }}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Reset Defaults</span>
                  </Button>
                </div>

                <div className="flex items-center justify-between gap-4 rounded-lg border border-border-subtle bg-surface p-4">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-foreground">
                      Smart Compaction Recommendations
                    </p>
                    <p className="text-xs text-secondary-foreground">
                      Notify when projected context usage reaches your threshold (always asks for confirmation before compacting; never affects manual Compact now).
                    </p>
                  </div>
                  <Switch
                    aria-label="Smart Compaction Recommendations"
                    checked={ctxSmartEnabled}
                    onCheckedChange={setCtxSmartEnabled}
                  />
                </div>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  <div className="min-w-0 space-y-1.5 rounded-lg border border-border-subtle bg-surface p-3.5">
                    <Label htmlFor="ctx-manual-min">
                      Manual Compaction Minimum (%)
                    </Label>
                    <Input
                      id="ctx-manual-min"
                      type="number"
                      min={1}
                      max={30}
                      value={Number.isNaN(ctxManualMin) ? '' : ctxManualMin}
                      onChange={(e) => setCtxManualMin(Number(e.target.value))}
                    />
                    <p className="text-[11px] text-muted-foreground">
                      1% – 30% (default 5%). Minimum usage to enable Compact now.
                    </p>
                  </div>

                  <div className="space-y-1.5 rounded-lg border border-border-subtle bg-surface p-3.5">
                    <Label htmlFor="ctx-smart-threshold">
                      Smart Compaction Threshold (%)
                    </Label>
                    <Input
                      id="ctx-smart-threshold"
                      type="number"
                      min={50}
                      max={95}
                      value={Number.isNaN(ctxSmartThreshold) ? '' : ctxSmartThreshold}
                      onChange={(e) => setCtxSmartThreshold(Number(e.target.value))}
                    />
                    <p className="text-[11px] text-muted-foreground">
                      50% – 95% (default 85%). Preserved even when smart alerts are off.
                    </p>
                  </div>

                  <div className="space-y-1.5 rounded-lg border border-border-subtle bg-surface p-3.5">
                    <Label htmlFor="ctx-target-usage">
                      Target Context Usage (%)
                    </Label>
                    <Input
                      id="ctx-target-usage"
                      type="number"
                      min={30}
                      max={80}
                      value={Number.isNaN(ctxTargetUsage) ? '' : ctxTargetUsage}
                      onChange={(e) => setCtxTargetUsage(Number(e.target.value))}
                    />
                    <p className="text-[11px] text-muted-foreground">
                      30% – 80% (default 65%). Must be ≥ 10 points below threshold.
                    </p>
                  </div>
                </div>

                {ctxValidationError && (
                  <div
                    role="alert"
                    className="flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
                  >
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>{ctxValidationError}</span>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-end gap-2">
                  <Button
                    type="button"
                    size="sm"
                    disabled={Boolean(ctxValidationError)}
                    loading={savingContextSettings}
                    loadingText="Saving..."
                    onClick={() => void handleSaveContextSettings()}
                  >
                    Save Context Settings
                  </Button>
                </div>
              </div>
            </Card>
          )}

          {/* 4. MEMORY SETTINGS */}
          {activeSection === 'memory' && (
            <Card className="bg-sidebar p-4 sm:p-6 space-y-4 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-medium text-foreground">Memory Settings</h2>
                  <p className="text-xs text-secondary-foreground">
                    Control autonomous extraction, persisted retention decay, and pgvector indexing.
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => navigate('/memory')}
                >
                  Open Memory Engine
                </Button>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 text-xs">
                <div className="rounded-lg border border-border-subtle bg-surface p-3.5">
                  <p className="text-muted-foreground">Stored Memories</p>
                  <p className="mt-1 text-xl font-semibold text-foreground">{memories.length}</p>
                </div>
                <div className="rounded-lg border border-border-subtle bg-surface p-3.5">
                  <p className="text-muted-foreground">pgvector Indexed</p>
                  <p className="mt-1 text-xl font-semibold text-primary">
                    {embeddedMemoriesCount}{' '}
                    <span className="text-xs font-normal text-secondary-foreground">(768d)</span>
                  </p>
                </div>
                <div className="rounded-lg border border-border-subtle bg-surface p-3.5">
                  <p className="text-muted-foreground">Active Categories</p>
                  <p className="mt-1 text-xl font-semibold text-foreground">
                    {activeMemoryCategoriesCount}
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-between gap-4 rounded-lg border border-border-subtle bg-surface p-4">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-foreground">
                    Autonomous Memory Extraction
                  </p>
                  <p className="text-xs text-secondary-foreground">
                    Suggest and extract semantic and preference nodes after assistant turns.
                  </p>
                </div>
                <Switch
                  aria-label="Autonomous Memory Extraction"
                  checked={preferences.autoExtractMemories}
                  onCheckedChange={(v) =>
                    updatePreferences({ autoExtractMemories: v })
                  }
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border-subtle bg-surface p-4">
                <div>
                  <p className="text-sm font-medium text-foreground">
                    Default Decay Curve
                  </p>
                  <p className="text-xs text-secondary-foreground">
                    Persisted default applied to new memory entries unless overridden.
                  </p>
                </div>
                <select
                  aria-label="Default decay curve"
                  value={preferences.defaultDecayCurve}
                  onChange={(e) => {
                    updatePreferences({
                      defaultDecayCurve: e.target.value as DefaultDecayCurve,
                    });
                    toast.success('Updated default decay curve');
                  }}
                  className="h-9 rounded-lg border border-border bg-sidebar px-3 text-xs text-foreground"
                >
                  <option value="persistent">Persistent</option>
                  <option value="logarithmic">Logarithmic</option>
                  <option value="exponential">Exponential</option>
                </select>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border-subtle bg-surface p-4">
                <div>
                  <p className="text-sm font-medium text-foreground">
                    Vector Index Synchronization
                  </p>
                  <p className="text-xs text-secondary-foreground">
                    Recompute Gemini embeddings across all stored memory records in PostgreSQL.
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={reindexingMemories}
                  onClick={() => void handleReindexMemories()}
                >
                  {reindexingMemories ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}
                  <span>{reindexingMemories ? 'Reindexing...' : 'Reindex Vectors'}</span>
                </Button>
              </div>
            </Card>
          )}

          {/* 5. SECURITY */}
          {activeSection === 'security' && (
            <Card className="bg-sidebar p-4 sm:p-6 space-y-5 min-w-0">
              <div>
                <h2 className="text-lg font-medium text-foreground">Security & Credentials</h2>
                <p className="text-xs text-secondary-foreground">
                  Review account verification, encrypted credential storage, and active session controls.
                </p>
              </div>

              <div className="rounded-xl border border-border-subtle bg-surface p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                      Authenticated Account
                    </p>
                    <p className="mt-1 text-sm font-medium text-foreground">
                      {authUser?.email ?? (user.email || 'Authenticated Workspace User')}
                    </p>
                  </div>
                  <StatusBadge
                    label={authUser?.is_verified === false ? 'Unverified' : 'Verified Session'}
                    tone={authUser?.is_verified === false ? 'warning' : 'success'}
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2 border-t border-border-subtle pt-3">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={refreshingSession}
                    onClick={() => void handleRefreshSession()}
                  >
                    <RefreshCw className={cn('h-3.5 w-3.5', refreshingSession && 'animate-spin')} />
                    <span>Refresh Session</span>
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    onClick={() => {
                      void logout().then(() => navigate('/login', { replace: true }));
                    }}
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>Sign Out</span>
                  </Button>
                </div>
              </div>

              <div className="space-y-2.5 text-xs">
                <div className="flex items-start justify-between gap-3 rounded-lg border border-border-subtle bg-surface p-4">
                  <div className="flex items-start gap-2.5">
                    <Lock className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                    <div>
                      <p className="text-sm font-medium text-foreground">
                        Fernet Credential Encryption
                      </p>
                      <p className="text-xs text-secondary-foreground">
                        Gemini API keys and GitHub MCP tokens are encrypted at rest on the backend and never exposed to browser storage.
                      </p>
                    </div>
                  </div>
                  <StatusBadge label="Enforced" tone="success" />
                </div>

                <div className="flex items-start justify-between gap-3 rounded-lg border border-border-subtle bg-surface p-4">
                  <div className="flex items-start gap-2.5">
                    <Shield className="mt-0.5 h-4 w-4 shrink-0 text-info" />
                    <div>
                      <p className="text-sm font-medium text-foreground">
                        GitHub MCP Read-Only & Write Approval Guard
                      </p>
                      <p className="text-xs text-secondary-foreground">
                        {githubConnected
                          ? githubSummary?.readonly_mode
                            ? 'Server-side X-MCP-Readonly enforcement is active for GitHub MCP.'
                            : 'Write tools remain gated by explicit user confirmation before execution.'
                          : 'No external MCP token connected.'}
                      </p>
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => navigate('/integrations/github')}
                  >
                    Inspect
                  </Button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border-subtle bg-surface p-4">
                <div>
                  <p className="text-sm font-medium text-foreground">
                    Local Browser Overrides
                  </p>
                  <p className="text-xs text-secondary-foreground">
                    Reset persisted UI preferences and per-section model overrides in this browser.
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    resetPreferences();
                    resetSectionModels();
                    toast.success('Reset local browser preferences and model overrides');
                  }}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reset Local State</span>
                </Button>
              </div>
            </Card>
          )}

          {/* 6. NOTIFICATIONS */}
          {activeSection === 'notifications' && (
            <Card className="bg-sidebar p-4 sm:p-6 space-y-4 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-medium text-foreground">
                    Notification Preferences
                  </h2>
                  <p className="text-xs text-secondary-foreground">
                    Manage persisted alert rules and your workspace notification inbox.
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => navigate('/notifications')}
                >
                  Open Inbox ({unreadNotificationsCount} unread)
                </Button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border-subtle bg-surface p-4 text-xs">
                <div>
                  <p className="font-medium text-foreground">
                    {notifications.length} notification(s) stored · {unreadNotificationsCount} unread
                  </p>
                  <p className="text-secondary-foreground">
                    Quickly mark all read or clear completed alerts without leaving Settings.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={unreadNotificationsCount === 0}
                    onClick={() => {
                      void markAllNotificationsRead().then(() =>
                        toast.success('Marked all notifications read'),
                      );
                    }}
                  >
                    Mark All Read
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={notifications.length === 0}
                    onClick={() => {
                      void clearNotifications().then(() =>
                        toast.info('Cleared notifications inbox'),
                      );
                    }}
                  >
                    Clear All
                  </Button>
                </div>
              </div>

              {[
                {
                  key: 'agentApprovalAlerts' as const,
                  title: 'Agent Approval Gates',
                  desc: 'Alert whenever a workflow or MCP write action pauses for human review.',
                },
                {
                  key: 'desktopAlerts' as const,
                  title: 'In-App Toast Notifications',
                  desc: 'Show toast confirmations for completed workspace and AI actions.',
                },
                {
                  key: 'dailyDigest' as const,
                  title: 'Daily Workspace Digest',
                  desc: 'Include a daily summary of pending tasks and extracted memories.',
                },
              ].map((item) => (
                <div
                  key={item.key}
                  className="flex items-center justify-between gap-4 rounded-lg border border-border-subtle bg-surface p-4"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-foreground">{item.title}</p>
                    <p className="text-xs text-secondary-foreground">{item.desc}</p>
                  </div>
                  <Switch
                    aria-label={item.title}
                    checked={preferences[item.key]}
                    onCheckedChange={(v) => updatePreferences({ [item.key]: v })}
                  />
                </div>
              ))}
            </Card>
          )}

          {/* 7. APPEARANCE */}
          {activeSection === 'appearance' && (
            <Card className="bg-sidebar p-4 sm:p-6 space-y-5 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-medium text-foreground">
                    Appearance Settings
                  </h2>
                  <p className="text-xs text-secondary-foreground">
                    Customize workspace theme colors, density, motion behavior, and sidebar layout.
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    updatePreferences({ themeColors: DEFAULT_THEME_COLORS });
                    applyWorkspaceThemeColors(DEFAULT_THEME_COLORS);
                    toast.success('Restored default theme colors');
                  }}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reset Colors</span>
                </Button>
              </div>

              {/* Curated Theme Color Presets */}
              <div className="rounded-xl border border-border-subtle bg-surface p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                    Color Presets
                  </span>
                  <Badge variant="elevated" className="font-mono text-[10px]">
                    {THEME_COLOR_PRESETS.find((p) => p.id === preferences.themeColors.presetId)?.name ??
                      'Custom Theme'}
                  </Badge>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">
                  {THEME_COLOR_PRESETS.map((preset) => {
                    const active = preferences.themeColors.presetId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          updatePreferences({ themeColors: preset.colors });
                          applyWorkspaceThemeColors(preset.colors);
                          toast.success(`Applied ${preset.name} palette`);
                        }}
                        className={cn(
                          'flex flex-col gap-2 rounded-lg border p-2.5 text-left text-xs transition-all',
                          active
                            ? 'border-primary bg-primary/15 text-foreground'
                            : 'border-border-subtle bg-background/60 text-secondary-foreground hover:border-border hover:text-foreground',
                        )}
                      >
                        <div className="flex items-center gap-1.5">
                          <span
                            className="h-3.5 w-3.5 rounded-full border border-white/20"
                            style={{ backgroundColor: preset.colors.background }}
                          />
                          <span
                            className="h-3.5 w-3.5 rounded-full"
                            style={{ backgroundColor: preset.colors.primary }}
                          />
                          <span
                            className="h-3.5 w-3.5 rounded-full"
                            style={{ backgroundColor: preset.colors.info }}
                          />
                        </div>
                        <span className="truncate font-medium">{preset.name}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Live Custom Color Pickers */}
                <div className="grid grid-cols-1 gap-3 border-t border-border-subtle pt-3 sm:grid-cols-3">
                  {(
                    [
                      {
                        key: 'primary' as const,
                        label: 'Primary Accent',
                        value: preferences.themeColors.primary,
                      },
                      {
                        key: 'info' as const,
                        label: 'Secondary Highlight',
                        value: preferences.themeColors.info,
                      },
                      {
                        key: 'background' as const,
                        label: 'Canvas Background',
                        value: preferences.themeColors.background,
                      },
                    ] satisfies Array<{
                      key: keyof Omit<WorkspaceThemeColors, 'presetId'>;
                      label: string;
                      value: string;
                    }>
                  ).map((item) => (
                    <label
                      key={item.key}
                      className="flex items-center justify-between gap-2 rounded-lg border border-border-subtle bg-background/70 px-3 py-2 cursor-pointer hover:border-border"
                    >
                      <div className="min-w-0">
                        <span className="block text-[11px] font-medium text-foreground">
                          {item.label}
                        </span>
                        <span className="font-mono text-[10px] text-muted-foreground">
                          {item.value}
                        </span>
                      </div>
                      <input
                        type="color"
                        aria-label={item.label}
                        value={item.value}
                        onChange={(e) => {
                          const nextColors: WorkspaceThemeColors = {
                            ...preferences.themeColors,
                            presetId: 'custom',
                            [item.key]: e.target.value.toUpperCase(),
                          };
                          updatePreferences({ themeColors: nextColors });
                          applyWorkspaceThemeColors(nextColors);
                        }}
                        className="h-7 w-9 shrink-0 cursor-pointer rounded border border-border bg-transparent p-0.5"
                      />
                    </label>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between gap-4 rounded-lg border border-border-subtle bg-surface p-4">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-foreground">Compact Density</p>
                  <p className="text-xs text-secondary-foreground">
                    Tighter spacing and compact typography across panels and lists (persisted).
                  </p>
                </div>
                <Switch
                  aria-label="Compact Density"
                  checked={preferences.compactDensity}
                  onCheckedChange={(v) => updatePreferences({ compactDensity: v })}
                />
              </div>

              <div className="flex items-center justify-between gap-4 rounded-lg border border-border-subtle bg-surface p-4">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-foreground">
                    Reduce UI Motion
                  </p>
                  <p className="text-xs text-secondary-foreground">
                    Disable subtle entrance and hover transition animations globally.
                  </p>
                </div>
                <Switch
                  aria-label="Reduce UI Motion"
                  checked={preferences.reducedAnimations}
                  onCheckedChange={(v) =>
                    updatePreferences({ reducedAnimations: v })
                  }
                />
              </div>

              <div className="flex items-center justify-between gap-4 rounded-lg border border-border-subtle bg-surface p-4">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-foreground">
                    Compact Left Navigation Rail
                  </p>
                  <p className="text-xs text-secondary-foreground">
                    Collapse the desktop sidebar to icon-only width for more canvas room.
                  </p>
                </div>
                <Switch
                  aria-label="Compact Left Navigation Rail"
                  checked={sidebarCollapsed}
                  onCheckedChange={() => toggleSidebar()}
                />
              </div>
            </Card>
          )}
        </div>
      </div>

      {/* Add / Replace API Key Dialog */}
      <Dialog open={keyModalOpen} onOpenChange={setKeyModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {provider.maskedKey ? 'Replace Gemini API Key' : 'Add Gemini API Key'}
            </DialogTitle>
            <DialogDescription>
              The key is sent over HTTPS to the backend and encrypted at rest. It is never stored in browser state.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <Label htmlFor="modal-api-key">API Key</Label>
            <div className="relative">
              <Input
                id="modal-api-key"
                type={showKeyInput ? 'text' : 'password'}
                value={newKeyInput}
                onChange={(e) => setNewKeyInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && newKeyInput.trim().length >= 20) {
                    e.preventDefault();
                    void handleSaveKey();
                  }
                }}
                placeholder="Paste your Google AI Studio API key"
                className="pr-10 font-mono text-xs"
              />
              <button
                type="button"
                onClick={() => setShowKeyInput((v) => !v)}
                aria-label="Toggle API key visibility"
                className="absolute right-2.5 top-2 text-secondary-foreground hover:text-foreground"
              >
                {showKeyInput ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setKeyModalOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => void handleSaveKey()} disabled={newKeyInput.trim().length < 20}>
              Save Key
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmationDialog
        open={removeKeyConfirmOpen}
        onOpenChange={setRemoveKeyConfirmOpen}
        title="Remove Gemini API key?"
        description="This removes the encrypted Gemini credential from the backend."
        confirmLabel="Remove Key"
        onConfirm={() => {
          void removeProviderKey().then(
            () => toast.info('Gemini API key removed'),
            (error) => toast.error(error instanceof Error ? error.message : 'Unable to remove API key'),
          );
        }}
      />
    </PageContainer>
  );
}
