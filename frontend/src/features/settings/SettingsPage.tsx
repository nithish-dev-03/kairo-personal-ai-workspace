import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Bell,
  Brain,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Palette,
  RefreshCw,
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
import { synthesizeVoiceSpeech } from '@/services/voiceApi';
import { useWorkspaceStore, type ModelSection } from '@/store/useWorkspaceStore';
import type { AIModelId } from '@/types';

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

export function SettingsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = (searchParams.get('tab') as SettingsSection) || 'profile';
  const [activeSection, setActiveSection] = useState<SettingsSection>(
    SECTIONS.some((s) => s.id === initialTab) ? initialTab : 'profile'
  );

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
  const getSectionModel = useWorkspaceStore((s) => s.getSectionModel);
  const setSectionModel = useWorkspaceStore((s) => s.setSectionModel);
  const availableVoices = useWorkspaceStore((s) => s.availableVoices);
  const voicesLoading = useWorkspaceStore((s) => s.voicesLoading);
  const voicesLoaded = useWorkspaceStore((s) => s.voicesLoaded);
  const ttsVoice = useWorkspaceStore((s) => s.ttsVoice);
  const setTtsVoice = useWorkspaceStore((s) => s.setTtsVoice);
  const loadAvailableVoices = useWorkspaceStore((s) => s.loadAvailableVoices);
  useWorkspaceStore((s) => s.sectionModels);

  // Dynamic TTS Voice filters & preview
  const [voiceLanguageFilter, setVoiceLanguageFilter] = useState('en-US');
  const [voiceSearchQuery, setVoiceSearchQuery] = useState('');
  const [voicePreviewLoading, setVoicePreviewLoading] = useState(false);
  const [voicePreviewPlaying, setVoicePreviewPlaying] = useState(false);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const previewUrlRef = useRef<string | null>(null);

  useEffect(() => {
    if (
      activeSection === 'ai-preferences' &&
      !voicesLoaded &&
      !voicesLoading &&
      (provider.status === 'connected' || availableModels.length > 0)
    ) {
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

  // Profile local draft
  const [nameDraft, setNameDraft] = useState(user.name);
  const [roleDraft, setRoleDraft] = useState(user.role);
  const [wsDraft, setWsDraft] = useState(user.workspaceName);

  // Provider API key dialog
  const [keyModalOpen, setKeyModalOpen] = useState(false);
  const [newKeyInput, setNewKeyInput] = useState('');
  const [showKeyInput, setShowKeyInput] = useState(false);
  const [removeKeyConfirmOpen, setRemoveKeyConfirmOpen] = useState(false);

  // Local demo toggles for security/memory
  const [twoFactorEnabled, setTwoFactorEnabled] = useState(true);
  const [defaultDecay, setDefaultDecay] = useState('logarithmic');

  useEffect(() => {
    void loadProviderSettings();
  }, [loadProviderSettings]);

  function selectSection(sec: SettingsSection) {
    setActiveSection(sec);
    setSearchParams({ tab: sec });
  }

  async function handleSaveProfile() {
    try {
      await updateUserProfile({
        name: nameDraft.trim() || user.name,
        role: roleDraft.trim() || user.role,
        workspaceName: wsDraft.trim() || user.workspaceName,
      });
      toast.success('Profile settings updated');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to update profile');
    }
  }

  async function handleSaveKey() {
    if (newKeyInput.trim().length < 8) {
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

  return (
    <PageContainer>
      <PageHeader
        eyebrow="Workspace Configuration"
        eyebrowIcon={<Settings className="h-3.5 w-3.5" />}
        title="Settings"
        description="Manage profile details, AI providers, memory retention, security, and workspace preferences."
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
        {/* Left Settings Navigation */}
        <nav
          aria-label="Settings sections"
          className="lg:col-span-3 flex flex-row lg:flex-col gap-1 overflow-x-auto rounded-xl border border-border-subtle bg-sidebar p-2"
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
                  'flex items-center gap-2.5 whitespace-nowrap rounded-lg px-3 py-2 text-[13px] transition-colors text-left',
                  active
                    ? 'bg-primary-muted text-primary font-medium'
                    : 'text-secondary-foreground hover:bg-surface-hover hover:text-foreground'
                )}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{sec.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Right Settings Panel */}
        <div className="lg:col-span-9 space-y-6">
          {activeSection === 'profile' && (
            <Card className="bg-sidebar p-6 space-y-5">
              <div>
                <h2 className="text-lg font-medium text-foreground">Profile Settings</h2>
                <p className="text-xs text-secondary-foreground">
                  Update your workspace display identity and role metadata.
                </p>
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
                  <Input
                    id="set-role"
                    value={roleDraft}
                    onChange={(e) => setRoleDraft(e.target.value)}
                  />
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
              <div className="flex justify-end">
                <Button onClick={handleSaveProfile}>Save Profile</Button>
              </div>
            </Card>
          )}

          {activeSection === 'providers' && (
            <Card className="bg-sidebar p-6 space-y-5">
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
                      Last validated: {provider.lastValidatedAt ?? 'Never'}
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
                  {availableModels.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {availableModels.slice(0, 8).map((m) => (
                        <Badge key={m.id} variant="secondary" className="font-mono text-[10px]">
                          {m.id}
                        </Badge>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </Card>
          )}

          {activeSection === 'ai-preferences' && (
            <Card className="bg-sidebar p-6 space-y-5">
              <div>
                <h2 className="text-lg font-medium text-foreground">AI Preferences</h2>
                <p className="text-xs text-secondary-foreground">
                  Choose default reasoning models and response behavior.
                </p>
              </div>
              <div className="space-y-1.5 max-w-md">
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
                    className="h-9 w-full rounded-lg border border-border bg-surface px-3 text-[13px] text-foreground focus:border-primary focus:outline-none"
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
                  <div>
                    <h3 className="text-sm font-medium text-foreground">
                      Per-Section Model Overrides
                    </h3>
                    <p className="text-xs text-secondary-foreground">
                      Choose independent models per feature section (stored in browser localStorage).
                    </p>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {(
                      [
                        { id: 'assistant', label: 'AI Assistant (Text Chat)' },
                        { id: 'transcribe', label: 'Speech Transcribe (Audio Input)' },
                        { id: 'tts', label: 'Text-to-Speech (Speaker Output)' },
                        { id: 'voice', label: 'Voice Interface' },
                        { id: 'dashboard', label: 'Dashboard Quick Prompt' },
                        { id: 'knowledge', label: 'Knowledge Base (RAG)' },
                        { id: 'workflows', label: 'Workflows Pipeline' },
                      ] satisfies Array<{ id: ModelSection; label: string }>
                    ).map((sec) => {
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
                          !lower.includes('omni')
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
                        <div key={sec.id} className="space-y-1">
                          <Label htmlFor={`sec-model-${sec.id}`}>{sec.label}</Label>
                          <select
                            id={`sec-model-${sec.id}`}
                            value={getSectionModel(sec.id)}
                            onChange={(e) => {
                              setSectionModel(sec.id, e.target.value);
                              toast.success(`Updated ${sec.label} model`);
                            }}
                            className="h-9 w-full rounded-lg border border-border bg-surface px-3 text-xs text-foreground focus:border-primary focus:outline-none"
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
                    <div className="sm:col-span-4">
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
                        className="h-9 w-full rounded-lg border border-border bg-surface px-3 text-xs text-foreground focus:border-primary focus:outline-none"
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
                    <div className="sm:col-span-5">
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
                        className="h-9 text-xs"
                      />
                    </div>
                    <div className="sm:col-span-3">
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

                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <select
                      id="tts-voice-select"
                      aria-label="TTS voice"
                      value={ttsVoice}
                      onChange={(e) => {
                        setTtsVoice(e.target.value);
                        toast.success(`Selected TTS voice "${e.target.value}"`);
                      }}
                      className="h-9 flex-1 rounded-lg border border-border bg-surface px-3 text-xs text-foreground focus:border-primary focus:outline-none"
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

              <div className="flex items-center justify-between rounded-lg border border-border-subtle bg-surface p-4">
                <div>
                  <p className="text-sm font-medium text-foreground">
                    Inline Source Citations
                  </p>
                  <p className="text-xs text-secondary-foreground">
                    Display matched memory and RAG chunk chips below AI replies.
                  </p>
                </div>
                <Switch
                  checked={preferences.citationChipsEnabled}
                  onCheckedChange={(v) =>
                    updatePreferences({ citationChipsEnabled: v })
                  }
                />
              </div>
            </Card>
          )}

          {activeSection === 'memory' && (
            <Card className="bg-sidebar p-6 space-y-4">
              <div>
                <h2 className="text-lg font-medium text-foreground">Memory Settings</h2>
                <p className="text-xs text-secondary-foreground">
                  Control autonomous extraction and default retention decay.
                </p>
              </div>

              <div className="flex items-center justify-between rounded-lg border border-border-subtle bg-surface p-4">
                <div>
                  <p className="text-sm font-medium text-foreground">
                    Autonomous Memory Extraction
                  </p>
                  <p className="text-xs text-secondary-foreground">
                    Suggest new semantic and preference nodes after assistant turns.
                  </p>
                </div>
                <Switch
                  checked={preferences.autoExtractMemories}
                  onCheckedChange={(v) =>
                    updatePreferences({ autoExtractMemories: v })
                  }
                />
              </div>

              <div className="flex items-center justify-between rounded-lg border border-border-subtle bg-surface p-4">
                <div>
                  <p className="text-sm font-medium text-foreground">
                    Default Decay Curve
                  </p>
                  <p className="text-xs text-secondary-foreground">
                    Applied to newly committed memories unless overridden.
                  </p>
                </div>
                <select
                  aria-label="Default decay curve"
                  value={defaultDecay}
                  onChange={(e) => {
                    setDefaultDecay(e.target.value);
                    toast.success('Updated default decay curve');
                  }}
                  className="h-9 rounded-lg border border-border bg-sidebar px-3 text-xs text-foreground"
                >
                  <option value="persistent">Persistent</option>
                  <option value="logarithmic">Logarithmic</option>
                  <option value="exponential">Exponential</option>
                </select>
              </div>
            </Card>
          )}

          {activeSection === 'security' && (
            <Card className="bg-sidebar p-6 space-y-4">
              <div>
                <h2 className="text-lg font-medium text-foreground">Security Settings</h2>
                <p className="text-xs text-secondary-foreground">
                  Frontend demonstration controls for session security and 2FA.
                </p>
              </div>

              <div className="flex items-center justify-between rounded-lg border border-border-subtle bg-surface p-4">
                <div>
                  <p className="text-sm font-medium text-foreground">
                    Require 2FA / Passkey Verification
                  </p>
                  <p className="text-xs text-secondary-foreground">
                    Simulated hardware passkey gate for workspace sign-in.
                  </p>
                </div>
                <Switch
                  checked={twoFactorEnabled}
                  onCheckedChange={setTwoFactorEnabled}
                />
              </div>

              <div className="rounded-lg border border-border-subtle bg-surface p-4 space-y-2">
                <p className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                  Active Demo Session
                </p>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-foreground">Linux Desktop · Browser Client</span>
                  <StatusBadge label="Current Session" tone="success" />
                </div>
              </div>
            </Card>
          )}

          {activeSection === 'notifications' && (
            <Card className="bg-sidebar p-6 space-y-4">
              <div>
                <h2 className="text-lg font-medium text-foreground">
                  Notification Preferences
                </h2>
                <p className="text-xs text-secondary-foreground">
                  Choose which workspace events trigger alerts.
                </p>
              </div>

              {[
                {
                  key: 'agentApprovalAlerts' as const,
                  title: 'Agent Approval Gates',
                  desc: 'Alert whenever a workflow pauses for human review.',
                },
                {
                  key: 'desktopAlerts' as const,
                  title: 'In-App Toast Notifications',
                  desc: 'Show Sonner notifications for completed actions.',
                },
                {
                  key: 'dailyDigest' as const,
                  title: 'Daily Workspace Digest',
                  desc: 'Receive a morning summary of pending tasks and memories.',
                },
              ].map((item) => (
                <div
                  key={item.key}
                  className="flex items-center justify-between rounded-lg border border-border-subtle bg-surface p-4"
                >
                  <div>
                    <p className="text-sm font-medium text-foreground">{item.title}</p>
                    <p className="text-xs text-secondary-foreground">{item.desc}</p>
                  </div>
                  <Switch
                    checked={preferences[item.key]}
                    onCheckedChange={(v) => updatePreferences({ [item.key]: v })}
                  />
                </div>
              ))}
            </Card>
          )}

          {activeSection === 'appearance' && (
            <Card className="bg-sidebar p-6 space-y-4">
              <div>
                <h2 className="text-lg font-medium text-foreground">
                  Appearance Settings
                </h2>
                <p className="text-xs text-secondary-foreground">
                  Kairo enforces its dark graphite &amp; sage precision theme across all routes.
                </p>
              </div>

              <div className="flex items-center justify-between rounded-lg border border-border-subtle bg-surface p-4">
                <div>
                  <p className="text-sm font-medium text-foreground">Compact Density</p>
                  <p className="text-xs text-secondary-foreground">
                    Tighter spacing in lists and inspector panels.
                  </p>
                </div>
                <Switch
                  checked={preferences.compactDensity}
                  onCheckedChange={(v) => updatePreferences({ compactDensity: v })}
                />
              </div>

              <div className="flex items-center justify-between rounded-lg border border-border-subtle bg-surface p-4">
                <div>
                  <p className="text-sm font-medium text-foreground">
                    Reduce UI Motion
                  </p>
                  <p className="text-xs text-secondary-foreground">
                    Minimize subtle entrance and indicator transitions.
                  </p>
                </div>
                <Switch
                  checked={preferences.reducedAnimations}
                  onCheckedChange={(v) =>
                    updatePreferences({ reducedAnimations: v })
                  }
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
            <Button onClick={handleSaveKey} disabled={newKeyInput.trim().length < 20}>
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
