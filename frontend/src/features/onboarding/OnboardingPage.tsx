import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Brain,
  CheckCircle2,
  Eye,
  EyeOff,
  GitBranch,
  KeyRound,
  Loader2,
  MessageSquare,
  Sliders,
  Sparkles,
  User,
} from 'lucide-react';
import { toast } from 'sonner';
import { StatusBadge } from '@/components/common/status-badge';
import { FadeContent } from '@/components/reactbits/FadeContent';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';
import {
  DEFAULT_WORKSPACE_ROLE,
  WORKSPACE_ROLES,
  type AIModelId,
  type WorkspaceRole,
} from '@/types';

const STEPS = [
  { id: 'welcome', label: 'Welcome' },
  { id: 'profile', label: 'Profile' },
  { id: 'provider', label: 'AI Provider' },
  { id: 'preferences', label: 'Preferences' },
  { id: 'complete', label: 'Ready' },
] as const;

export function OnboardingPage() {
  const navigate = useNavigate();
  const user = useWorkspaceStore((s) => s.user);
  const updateUserProfile = useWorkspaceStore((s) => s.updateUserProfile);
  const provider = useWorkspaceStore((s) => s.provider);
  const availableModels = useWorkspaceStore((s) => s.availableModels);
  const saveProviderKey = useWorkspaceStore((s) => s.saveProviderKey);
  const setProviderModel = useWorkspaceStore((s) => s.setProviderModel);
  const testProvider = useWorkspaceStore((s) => s.testProvider);
  const preferences = useWorkspaceStore((s) => s.preferences);
  const updatePreferences = useWorkspaceStore((s) => s.updatePreferences);

  const [stepIndex, setStepIndex] = useState(0);
  const [name, setName] = useState(user.name);
  const [role, setRole] = useState<WorkspaceRole>(
    WORKSPACE_ROLES.includes(user.role) ? user.role : DEFAULT_WORKSPACE_ROLE,
  );
  const [workspaceName, setWorkspaceName] = useState(user.workspaceName);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [showKey, setShowKey] = useState(false);

  const currentStep = STEPS[stepIndex];

  async function handleTestProvider() {
    try {
      if (apiKeyInput.trim()) {
        await saveProviderKey(apiKeyInput.trim());
        setApiKeyInput('');
      }
      const ok = await testProvider();
      if (ok) {
        toast.success('Gemini connection verified');
      } else {
        toast.error('Gemini validation failed — check your API key');
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to validate Gemini API key');
    }
  }

  async function handleNext() {
    try {
      if (currentStep.id === 'profile') {
        await updateUserProfile({
          name: name.trim() || user.name,
          role: role || DEFAULT_WORKSPACE_ROLE,
          workspaceName: workspaceName.trim() || user.workspaceName,
        });
      }
      if (currentStep.id === 'provider' && apiKeyInput.trim()) {
        await saveProviderKey(apiKeyInput.trim());
        setApiKeyInput('');
      }
      setStepIndex((i) => Math.min(i + 1, STEPS.length - 1));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to save step settings');
    }
  }

  return (
    <div className="relative min-h-screen bg-transparent text-foreground flex flex-col">
      <div className="pointer-events-none fixed inset-0 -z-10 overflow-hidden" aria-hidden="true">
        <div className="absolute -left-24 -top-24 h-[440px] w-[440px] rounded-full bg-[#38bdf8]/[0.09] blur-[140px]" />
        <div className="absolute right-[-6%] top-[20%] h-[380px] w-[380px] rounded-full bg-[#8b5cf6]/[0.10] blur-[140px]" />
      </div>
      {/* Top Bar */}
      <header className="flex h-14 items-center justify-between border-b border-border px-4 md:px-8 bg-sidebar glass-surface">
        <div className="flex items-center gap-2.5">
          <img src="/kairo-emblem.svg" alt="Kairo" className="h-7 w-7 rounded-md" />
          <span className="text-[15px] font-medium">Kairo Setup</span>
        </div>

        <div className="flex items-center gap-2">
          <span className="hidden sm:inline font-mono text-[11px] text-secondary-foreground">
            Step {stepIndex + 1} of {STEPS.length}
          </span>
          <Button variant="ghost" size="sm" onClick={() => navigate('/dashboard')}>
            Skip to Workspace
          </Button>
        </div>
      </header>

      {/* Progress Stepper */}
      <div className="border-b border-border-subtle bg-sidebar/60 glass-control px-4 py-3">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-2 overflow-x-auto">
          {STEPS.map((step, idx) => {
            const done = idx < stepIndex;
            const active = idx === stepIndex;
            return (
              <button
                key={step.id}
                type="button"
                onClick={() => setStepIndex(idx)}
                className={cn(
                  'flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap',
                  active && 'bg-primary-muted text-primary',
                  done && 'text-success',
                  !active && !done && 'text-muted-foreground hover:text-foreground'
                )}
              >
                <span
                  className={cn(
                    'flex h-5 w-5 items-center justify-center rounded-full font-mono text-[11px]',
                    active && 'bg-primary text-primary-foreground',
                    done && 'bg-success/20 text-success',
                    !active && !done && 'bg-surface border border-border'
                  )}
                >
                  {done ? '✓' : idx + 1}
                </span>
                <span>{step.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Step Card */}
      <main className="flex-1 flex items-center justify-center p-4 md:p-8">
        <div className="w-full max-w-2xl">
          <FadeContent key={currentStep.id} yOffset={8}>
            {currentStep.id === 'welcome' && (
              <Card className="p-6 md:p-8 space-y-6">
                <div className="space-y-3">
                  <Badge variant="default">Personal AI Workspace</Badge>
                  <h1 className="text-2xl md:text-3xl font-semibold tracking-[-0.02em]">
                    Welcome to Kairo, {user.name}.
                  </h1>
                  <p className="text-sm leading-relaxed text-secondary-foreground">
                    Kairo unifies your AI conversations, long-term memory graph, knowledge
                    documents, tasks, and multi-agent workflows in one calm, local-first interface.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {[
                    {
                      icon: MessageSquare,
                      title: 'AI Assistant',
                      desc: 'Grounded chat with citations, code blocks, and context inspector.',
                    },
                    {
                      icon: Brain,
                      title: 'Cognitive Memory',
                      desc: 'Semantic, episodic, and procedural recall with decay weights.',
                    },
                    {
                      icon: BookOpen,
                      title: 'Knowledge Base',
                      desc: 'Collection management, chunk previews, and RAG indexing UI.',
                    },
                    {
                      icon: GitBranch,
                      title: 'Agents & Workflows',
                      desc: 'Visual multi-agent orchestration with human approval gates.',
                    },
                  ].map((item) => {
                    const Icon = item.icon;
                    return (
                      <div
                        key={item.title}
                        className="rounded-lg border border-border-subtle bg-sidebar p-4 space-y-1.5"
                      >
                        <Icon className="h-4 w-4 text-primary" />
                        <p className="text-sm font-medium text-foreground">{item.title}</p>
                        <p className="text-xs text-secondary-foreground">{item.desc}</p>
                      </div>
                    );
                  })}
                </div>

                <div className="flex justify-end">
                  <Button size="lg" onClick={handleNext}>
                    <span>Configure Workspace</span>
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                </div>
              </Card>
            )}

            {currentStep.id === 'profile' && (
              <Card>
                <CardHeader>
                  <div className="flex items-center gap-2 text-primary font-mono text-xs uppercase">
                    <User className="h-4 w-4" />
                    <span>Step 2 · Profile Setup</span>
                  </div>
                  <CardTitle className="text-xl">Personalize your workspace identity</CardTitle>
                  <CardDescription>
                    Kairo uses your role and workspace name as context hints across memory and assistant sessions.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="onb-name">Display Name</Label>
                    <Input
                      id="onb-name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Nithish S."
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="onb-role">Primary Role</Label>
                    <select
                      id="onb-role"
                      value={role}
                      onChange={(e) => setRole(e.target.value as WorkspaceRole)}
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
                    <Label htmlFor="onb-ws">Workspace Title</Label>
                    <Input
                      id="onb-ws"
                      value={workspaceName}
                      onChange={(e) => setWorkspaceName(e.target.value)}
                      placeholder="Personal Workspace"
                    />
                  </div>
                  <div className="flex items-center justify-between pt-4">
                    <Button variant="secondary" onClick={() => setStepIndex(0)}>
                      <ArrowLeft className="h-4 w-4" />
                      <span>Back</span>
                    </Button>
                    <Button onClick={handleNext}>
                      <span>Continue</span>
                      <ArrowRight className="h-4 w-4" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )}

            {currentStep.id === 'provider' && (
              <Card>
                <CardHeader>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-primary font-mono text-xs uppercase">
                      <KeyRound className="h-4 w-4" />
                      <span>Step 3 · AI Provider & Model</span>
                    </div>
                    <StatusBadge
                      label={
                        provider.status === 'connected'
                          ? 'Connected'
                          : provider.status === 'validating'
                            ? 'Validating...'
                            : provider.status === 'error'
                              ? 'Connection Error'
                              : 'Not Configured'
                      }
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
                  <CardTitle className="text-xl">Connect Google Gemini</CardTitle>
                  <CardDescription>
                    Your API key is encrypted at rest in the backend and validated against Google&apos;s live model catalog.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-5">
                  <div className="space-y-1.5">
                    <Label htmlFor="gemini-key">Gemini API Key</Label>
                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <Input
                          id="gemini-key"
                          type={showKey ? 'text' : 'password'}
                          value={apiKeyInput}
                          onChange={(e) => setApiKeyInput(e.target.value)}
                          placeholder={provider.maskedKey ?? 'Paste your Google Gemini API key (AIza...)'}
                          className="pr-10 font-mono text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => setShowKey((v) => !v)}
                          aria-label={showKey ? 'Hide API key' : 'Show API key'}
                          className="absolute right-2.5 top-2 text-secondary-foreground hover:text-foreground"
                        >
                          {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={handleTestProvider}
                        disabled={provider.status === 'validating'}
                      >
                        {provider.status === 'validating' ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          'Test Connection'
                        )}
                      </Button>
                    </div>
                    {provider.errorMessage && (
                      <p className="text-xs text-destructive">{provider.errorMessage}</p>
                    )}
                  </div>

                  <div className="space-y-2">
                    <Label>Default Model</Label>
                    {availableModels.length === 0 ? (
                      <p className="rounded-lg border border-border-subtle bg-sidebar p-3 text-xs text-secondary-foreground">
                        Save and test your Gemini API key above to load live generateContent models.
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {availableModels.map((model) => {
                          const selected = provider.selectedModel === model.id;
                          return (
                            <button
                              key={model.id}
                              type="button"
                              onClick={() => void setProviderModel(model.id as AIModelId)}
                              className={cn(
                                'rounded-lg border p-3 text-left transition-colors',
                                selected
                                ? 'border-primary bg-primary-muted/50'
                                : 'border-border-subtle bg-sidebar hover:bg-surface-hover'
                            )}
                          >
                            <div className="flex items-center justify-between">
                              <span className="text-[13px] font-medium text-foreground">
                                {model.name}
                              </span>
                              <span className="font-mono text-[10px] text-primary">
                                {model.latencyTier}
                              </span>
                            </div>
                            <p className="mt-1 text-xs text-secondary-foreground">
                              {model.description}
                            </p>
                          </button>
                        );
                      })}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                    <Button variant="secondary" onClick={() => setStepIndex(1)}>
                      <ArrowLeft className="h-4 w-4" />
                      <span>Back</span>
                    </Button>
                    <Button onClick={handleNext}>
                      <span>Continue</span>
                      <ArrowRight className="h-4 w-4" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )}

            {currentStep.id === 'preferences' && (
              <Card>
                <CardHeader>
                  <div className="flex items-center gap-2 text-primary font-mono text-xs uppercase">
                    <Sliders className="h-4 w-4" />
                    <span>Step 4 · Workspace Preferences</span>
                  </div>
                  <CardTitle className="text-xl">Tune memory & interface behavior</CardTitle>
                  <CardDescription>
                    You can adjust any of these toggles later in Settings.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {[
                    {
                      key: 'autoExtractMemories' as const,
                      title: 'Autonomous Memory Extraction',
                      desc: 'Highlight candidate preferences and constraints from assistant conversations.',
                    },
                    {
                      key: 'citationChipsEnabled' as const,
                      title: 'Inline Source Citations',
                      desc: 'Show document chunk and memory attribution chips under AI replies.',
                    },
                    {
                      key: 'agentApprovalAlerts' as const,
                      title: 'Human Approval Notifications',
                      desc: 'Notify when an agent pauses at a gatekeeper before external writes.',
                    },
                  ].map((item) => (
                    <div
                      key={item.key}
                      className="flex items-start justify-between gap-4 rounded-lg border border-border-subtle bg-sidebar p-3.5"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-foreground">{item.title}</p>
                        <p className="text-xs text-secondary-foreground">{item.desc}</p>
                      </div>
                      <Switch
                        checked={preferences[item.key]}
                        onCheckedChange={(val) =>
                          updatePreferences({ [item.key]: val })
                        }
                      />
                    </div>
                  ))}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-3">
                    <Button variant="secondary" onClick={() => setStepIndex(2)}>
                      <ArrowLeft className="h-4 w-4" />
                      <span>Back</span>
                    </Button>
                    <Button onClick={handleNext}>
                      <span>Finish Setup</span>
                      <ArrowRight className="h-4 w-4" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )}

            {currentStep.id === 'complete' && (
              <Card className="p-6 md:p-8 text-center space-y-5">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-primary-muted text-primary">
                  <CheckCircle2 className="h-6 w-6" />
                </div>
                <div className="space-y-2">
                  <h2 className="text-2xl font-semibold">Workspace ready, {user.name}</h2>
                  <p className="mx-auto max-w-md text-sm text-secondary-foreground">
                    Your simulated workspace is configured with{' '}
                    <span className="font-mono text-primary">{provider.selectedModel}</span>.
                    Explore the dashboard, chat with the mock assistant, or inspect your memory graph.
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                  <Button
                    size="lg"
                    onClick={() => {
                      toast.success('Onboarding completed');
                      navigate('/dashboard');
                    }}
                  >
                    <Sparkles className="h-4 w-4" />
                    <span>Enter Dashboard</span>
                  </Button>
                  <Button variant="secondary" size="lg" onClick={() => navigate('/assistant')}>
                    Open AI Assistant
                  </Button>
                </div>
              </Card>
            )}
          </FadeContent>
        </div>
      </main>
    </div>
  );
}
