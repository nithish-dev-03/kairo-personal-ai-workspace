import { useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  ArrowUpRight,
  BookOpen,
  Brain,
  Calendar,
  Check,
  Database,
  GitBranch,
  Layers,
  MessageSquare,
  Mic,
  MoreVertical,
  Plug,
  Plus,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { toast } from 'sonner';
import { PageContainer } from '@/components/layout/page-container';
import { FadeContent } from '@/components/reactbits/FadeContent';
import { PageLoader } from '@/components/ui/loading';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { cn, formatCompactNumber } from '@/lib/utils';
import { fetchWorkflows, type BackendWorkflow } from '@/services/workflowsApi';
import { useAssistantStore } from '@/store/useAssistantStore';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';
import type { AIModelOption } from '@/types';

type TaskFilterTab = 'all' | 'today' | 'in_progress' | 'completed';

const PRIORITY_RANK: Record<string, number> = {
  high: 0,
  medium: 1,
  low: 2,
};

/**
 * Selects up to three relevant chat models for the Overview hero switcher,
 * always keeping the active dashboard/provider model visible ahead of Gemma or preview variants.
 */
function selectDashboardPillModels(
  models: AIModelOption[],
  providerModel: string,
  dashboardModel: string,
): AIModelOption[] {
  if (models.length === 0) return [];

  const isPreferredChatModel = (m: AIModelOption) =>
    m.id.startsWith('gemini-') &&
    !m.id.includes('embedding') &&
    !m.id.includes('tts') &&
    !m.id.includes('imagen') &&
    !m.id.includes('veo');

  const priorityIds = [dashboardModel, providerModel].filter(Boolean);
  const scored = [...models].sort((a, b) => {
    const aPinned = priorityIds.includes(a.id) ? 0 : 1;
    const bPinned = priorityIds.includes(b.id) ? 0 : 1;
    if (aPinned !== bPinned) return aPinned - bPinned;

    const aGemini = isPreferredChatModel(a) ? 0 : 1;
    const bGemini = isPreferredChatModel(b) ? 0 : 1;
    if (aGemini !== bGemini) return aGemini - bGemini;

    const aStable = a.id.includes('preview') || a.id.includes('exp') ? 1 : 0;
    const bStable = b.id.includes('preview') || b.id.includes('exp') ? 1 : 0;
    return aStable - bStable;
  });

  return scored.slice(0, 3);
}

export function DashboardPage() {
  const navigate = useNavigate();
  const user = useWorkspaceStore((s) => s.user);
  const workspaceLoading = useWorkspaceStore((s) => s.workspaceLoading);
  const workspaceBootstrapped = useWorkspaceStore((s) => s.workspaceBootstrapped);
  const workspaceError = useWorkspaceStore((s) => s.workspaceError);
  const bootstrapWorkspace = useWorkspaceStore((s) => s.bootstrapWorkspace);
  const provider = useWorkspaceStore((s) => s.provider);
  const availableModels = useWorkspaceStore((s) => s.availableModels);
  const dashboardModel = useWorkspaceStore((s) => s.getSectionModel('dashboard'));
  const setSectionModel = useWorkspaceStore((s) => s.setSectionModel);
  const tasks = useWorkspaceStore((s) => s.tasks);
  const addTask = useWorkspaceStore((s) => s.addTask);
  const toggleTaskStatus = useWorkspaceStore((s) => s.toggleTaskStatus);
  const memories = useWorkspaceStore((s) => s.memories);
  const documents = useWorkspaceStore((s) => s.documents);
  const collections = useWorkspaceStore((s) => s.collections);
  const workspaceTools = useWorkspaceStore((s) => s.workspaceTools);
  const githubDetail = useWorkspaceStore((s) => s.githubDetail);
  const integrationsOverview = useWorkspaceStore((s) => s.integrationsOverview);

  const conversations = useAssistantStore((s) => s.conversations);
  const setActiveConversation = useAssistantStore((s) => s.setActiveConversation);
  const sendMessage = useAssistantStore((s) => s.sendMessage);
  const createConversation = useAssistantStore((s) => s.createConversation);

  const [quickPrompt, setQuickPrompt] = useState('');
  const [quickTaskTitle, setQuickTaskTitle] = useState('');
  const [addingTask, setAddingTask] = useState(false);
  const [taskTab, setTaskTab] = useState<TaskFilterTab>('all');
  const [workflows, setWorkflows] = useState<BackendWorkflow[]>([]);

  useEffect(() => {
    let active = true;
    void fetchWorkflows()
      .then((items) => {
        if (active) setWorkflows(items);
      })
      .catch(() => {
        // Non-blocking overview summary load
      });
    return () => {
      active = false;
    };
  }, []);

  const firstName = user.name.split(' ')[0] || 'there';
  const pendingTasks = useMemo(
    () => tasks.filter((t) => t.status !== 'completed'),
    [tasks],
  );
  const completedTasksCount = tasks.length - pendingTasks.length;

  const totalVectors = useMemo(
    () => collections.reduce((sum, col) => sum + col.totalVectors, 0),
    [collections],
  );
  const embeddedMemories = useMemo(
    () => memories.filter((m) => m.dimensions > 0).length,
    [memories],
  );
  const activeMemoryCategories = useMemo(
    () => new Set(memories.map((m) => m.category)).size,
    [memories],
  );

  const totalConversationTokens = useMemo(
    () => conversations.reduce((sum, conv) => sum + conv.tokenCount, 0),
    [conversations],
  );
  const totalMessages = useMemo(
    () => conversations.reduce((sum, conv) => sum + conv.messages.length, 0),
    [conversations],
  );
  const recentConversations = useMemo(() => conversations.slice(0, 6), [conversations]);
  const maxConvTokens = useMemo(
    () => Math.max(1, ...recentConversations.map((c) => c.tokenCount || c.messages.length * 100 || 1)),
    [recentConversations],
  );

  const enabledToolsCount = useMemo(
    () => workspaceTools.filter((t) => t.enabled).length,
    [workspaceTools],
  );
  const enabledWorkflowsCount = useMemo(
    () => workflows.filter((w) => w.enabled).length,
    [workflows],
  );

  const githubSummary = githubDetail?.integration ?? integrationsOverview?.github;
  const githubConnected = githubSummary?.connection_status === 'connected';

  const filteredTableTasks = useMemo(
    () =>
      tasks
        .filter((t) => (taskTab === 'all' ? true : t.status === taskTab))
        .slice(0, 5),
    [tasks, taskTab],
  );

  const priorityTasks = useMemo(
    () =>
      [...pendingTasks]
        .sort(
          (a, b) =>
            (PRIORITY_RANK[a.priority] ?? 2) - (PRIORITY_RANK[b.priority] ?? 2),
        )
        .slice(0, 3),
    [pendingTasks],
  );

  const pillModels = useMemo(
    () => selectDashboardPillModels(availableModels, provider.selectedModel, dashboardModel),
    [availableModels, provider.selectedModel, dashboardModel],
  );

  async function handleSendQuickPrompt() {
    const trimmed = quickPrompt.trim();
    if (!trimmed) return;
    try {
      const convId = await createConversation(trimmed.slice(0, 42), dashboardModel);
      setActiveConversation(convId);
      setQuickPrompt('');
      navigate('/assistant');
      await sendMessage(trimmed);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to start conversation');
    }
  }

  async function handleQuickAddTask() {
    const title = quickTaskTitle.trim();
    if (!title || addingTask) return;
    setAddingTask(true);
    try {
      const todayIso = new Date().toISOString().slice(0, 10);
      await addTask({
        title,
        status: 'today',
        priority: 'medium',
        dueDate: todayIso,
        dueTimeLabel: 'Today',
        tags: ['quick'],
      });
      setQuickTaskTitle('');
      toast.success(`Added task "${title}"`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to add task');
    } finally {
      setAddingTask(false);
    }
  }

  function handlePromptKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSendQuickPrompt();
    }
  }

  function handleTaskInputKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') {
      e.preventDefault();
      void handleQuickAddTask();
    }
  }

  function openConversation(convId: string) {
    setActiveConversation(convId);
    navigate('/assistant');
  }

  if (workspaceLoading && !workspaceBootstrapped) {
    return <PageLoader variant="dashboard" label="Loading workspace overview" />;
  }

  return (
    <PageContainer className="space-y-5">
      {workspaceError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-2.5 text-xs text-destructive"
        >
          <span>{workspaceError}</span>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => void bootstrapWorkspace()}
          >
            Retry
          </Button>
        </div>
      )}
      <FadeContent>
        {/* Top Workspace Command Bar */}
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border-subtle bg-sidebar/70 px-5 py-4 glass-surface">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[10px] uppercase tracking-wider text-primary">
                Workspace Overview
              </span>
              <span className="text-border">·</span>
              <button
                type="button"
                onClick={() => navigate('/settings?tab=providers')}
                className="inline-flex items-center gap-1.5 rounded-full border border-border-subtle bg-surface px-2.5 py-0.5 text-[11px] text-secondary-foreground hover:border-primary/40 hover:text-foreground transition-colors"
              >
                <span
                  className={cn(
                    'h-1.5 w-1.5 rounded-full',
                    provider.status === 'connected' ? 'bg-success' : 'bg-warning',
                  )}
                />
                <span className="font-mono">
                  {provider.status === 'connected'
                    ? provider.selectedModel || 'Gemini Connected'
                    : 'Configure Gemini'}
                </span>
              </button>
              <button
                type="button"
                onClick={() =>
                  navigate(githubConnected ? '/integrations/github' : '/integrations')
                }
                className="inline-flex items-center gap-1.5 rounded-full border border-border-subtle bg-surface px-2.5 py-0.5 text-[11px] text-secondary-foreground hover:border-primary/40 hover:text-foreground transition-colors"
              >
                <span
                  className={cn(
                    'h-1.5 w-1.5 rounded-full',
                    githubConnected ? 'bg-success' : 'bg-muted-foreground',
                  )}
                />
                <span>
                  {githubConnected
                    ? `GitHub MCP · @${githubSummary?.account_identifier}`
                    : 'GitHub MCP · Not connected'}
                </span>
              </button>
            </div>
            <h1 className="text-lg font-semibold tracking-tight text-foreground">
              Welcome back, {firstName}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={() => navigate('/assistant')}>
              <MessageSquare className="h-3.5 w-3.5" />
              <span>Open Assistant</span>
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => navigate('/integrations')}
            >
              <Plug className="h-3.5 w-3.5 text-primary" />
              <span>Integrations</span>
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => navigate('/workflows')}
            >
              <GitBranch className="h-3.5 w-3.5" />
              <span>Workflows</span>
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-5 xl:grid-cols-12 items-start">
          {/* Left 8-Column Bento Stack */}
          <div className="xl:col-span-8 space-y-5">
            {/* Row 1: 3 Interactive KPI Bento Cards */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <button
                type="button"
                onClick={() => navigate('/assistant')}
                className="group kairo-hero-violet rounded-2xl border p-5 flex flex-col justify-between min-h-[140px] text-left transition-transform hover:-translate-y-0.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-[14px] font-medium text-white/95">
                    AI Threads
                  </span>
                  <div className="flex h-9 w-9 items-center justify-center rounded-full border border-white/25 bg-white/15 backdrop-blur-md text-white">
                    <MessageSquare className="h-4 w-4" />
                  </div>
                </div>

                <div className="my-1 text-3xl font-semibold tracking-tight text-white">
                  {conversations.length}
                </div>

                <div className="flex items-center justify-between text-[11px] text-white/80">
                  <span className="truncate font-mono">
                    {totalMessages} msgs · {formatCompactNumber(totalConversationTokens)} tokens
                  </span>
                  <ArrowUpRight className="h-3.5 w-3.5 shrink-0 opacity-70 group-hover:opacity-100 transition-opacity" />
                </div>
              </button>

              <button
                type="button"
                onClick={() => navigate('/knowledge')}
                className="group rounded-2xl border border-border bg-sidebar/80 p-5 flex flex-col justify-between min-h-[140px] text-left glass-surface transition-all hover:border-primary/40 hover:-translate-y-0.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-[14px] font-medium text-foreground">
                    RAG Vectors
                  </span>
                  <div className="flex h-9 w-9 items-center justify-center rounded-full border border-border bg-surface-elevated text-info">
                    <Database className="h-4 w-4" />
                  </div>
                </div>

                <div className="my-1 text-3xl font-semibold tracking-tight text-foreground">
                  {formatCompactNumber(totalVectors)}
                </div>

                <div className="flex items-center justify-between text-[11px] text-secondary-foreground">
                  <span className="truncate font-mono">
                    {documents.length} docs · {collections.length} collections
                  </span>
                  <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground group-hover:text-foreground transition-colors" />
                </div>
              </button>

              <button
                type="button"
                onClick={() => navigate('/memory')}
                className="group rounded-2xl border border-border bg-sidebar/80 p-5 flex flex-col justify-between min-h-[140px] text-left glass-surface transition-all hover:border-primary/40 hover:-translate-y-0.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-[14px] font-medium text-foreground">
                    Scoped Memory
                  </span>
                  <div className="flex h-9 w-9 items-center justify-center rounded-full border border-border bg-surface-elevated text-success">
                    <Brain className="h-4 w-4" />
                  </div>
                </div>

                <div className="my-1 text-3xl font-semibold tracking-tight text-foreground">
                  {memories.length}
                </div>

                <div className="flex items-center justify-between text-[11px] text-secondary-foreground">
                  <span className="truncate font-mono">
                    {embeddedMemories} vectorized · {activeMemoryCategories} categories
                  </span>
                  <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground group-hover:text-foreground transition-colors" />
                </div>
              </button>
            </div>

            {/* Row 2: Workspace Capabilities + Live Conversation Activity */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
              <Card className="md:col-span-5 p-5 flex flex-col justify-between space-y-4">
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div className="flex h-8 w-8 items-center justify-center rounded-full border border-border bg-surface-elevated text-info">
                        <Layers className="h-4 w-4" />
                      </div>
                      <h2 className="text-[15px] font-medium text-foreground">
                        Workspace Stack
                      </h2>
                    </div>
                    <Badge variant="elevated" className="font-mono text-[10px]">
                      {provider.status === 'connected' ? 'Ready' : 'Setup'}
                    </Badge>
                  </div>

                  <div className="space-y-2 text-xs">
                    <button
                      type="button"
                      onClick={() => navigate('/tools')}
                      className="flex w-full items-center justify-between rounded-lg border border-border-subtle bg-surface-lowest/70 px-3 py-2 text-left hover:border-primary/40 transition-colors"
                    >
                      <span className="flex items-center gap-2 text-foreground">
                        <Wrench className="h-3.5 w-3.5 text-primary" />
                        <span>AI Tools & Search</span>
                      </span>
                      <span className="font-mono text-[11px] text-secondary-foreground">
                        {enabledToolsCount}/{workspaceTools.length} active
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        navigate(githubConnected ? '/integrations/github' : '/integrations')
                      }
                      className="flex w-full items-center justify-between rounded-lg border border-border-subtle bg-surface-lowest/70 px-3 py-2 text-left hover:border-primary/40 transition-colors"
                    >
                      <span className="flex items-center gap-2 text-foreground">
                        <Plug className="h-3.5 w-3.5 text-info" />
                        <span>GitHub MCP</span>
                      </span>
                      <span
                        className={cn(
                          'font-mono text-[11px]',
                          githubConnected ? 'text-success' : 'text-muted-foreground',
                        )}
                      >
                        {githubConnected
                          ? `${githubSummary?.enabled_tools_count ?? 0} tools`
                          : 'Connect'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => navigate('/workflows')}
                      className="flex w-full items-center justify-between rounded-lg border border-border-subtle bg-surface-lowest/70 px-3 py-2 text-left hover:border-primary/40 transition-colors"
                    >
                      <span className="flex items-center gap-2 text-foreground">
                        <GitBranch className="h-3.5 w-3.5 text-success" />
                        <span>Workflows</span>
                      </span>
                      <span className="font-mono text-[11px] text-secondary-foreground">
                        {workflows.length > 0
                          ? `${enabledWorkflowsCount}/${workflows.length} active`
                          : 'Open builder'}
                      </span>
                    </button>
                  </div>
                </div>

                <Button
                  className="w-full rounded-full"
                  onClick={() => navigate('/analytics')}
                >
                  Open Analytics
                </Button>
              </Card>

              <Card className="md:col-span-7 p-5 flex flex-col justify-between space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-[15px] font-medium text-foreground">
                      Conversation Activity
                    </h2>
                    <p className="text-[11px] text-secondary-foreground">
                      Active model:{' '}
                      <span className="font-mono text-foreground">
                        {dashboardModel || provider.selectedModel || 'Configure in Settings'}
                      </span>
                    </p>
                  </div>
                  <div className="flex h-9 w-9 items-center justify-center rounded-full border border-border bg-surface-elevated text-primary">
                    <Activity className="h-4 w-4" />
                  </div>
                </div>

                {recentConversations.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-border bg-surface-lowest p-5 text-center space-y-2">
                    <p className="text-xs text-muted-foreground">
                      No AI conversations yet. Use the prompt box on the right to start your first thread.
                    </p>
                  </div>
                ) : (
                  <>
                    {/* Live Proportional Bar Distribution across recent threads */}
                    <div className="relative pt-1">
                      <div className="flex h-16 items-end gap-2 px-0.5">
                        {recentConversations.map((conv, idx) => {
                          const weight = conv.tokenCount || conv.messages.length * 100 || 1;
                          const heightPct = Math.max(18, Math.round((weight / maxConvTokens) * 100));
                          return (
                            <button
                              key={conv.id}
                              type="button"
                              title={`${conv.title} (${formatCompactNumber(conv.tokenCount)} tokens)`}
                              onClick={() => openConversation(conv.id)}
                              className={cn(
                                'flex-1 rounded-t-md border transition-all',
                                idx === 0
                                  ? 'bg-gradient-to-t from-primary/25 to-primary/80 border-primary/50'
                                  : 'bg-white/[0.07] border-border-subtle hover:bg-white/[0.15]',
                              )}
                              style={{ height: `${heightPct}%` }}
                              aria-label={`Open conversation ${conv.title}`}
                            />
                          );
                        })}
                      </div>
                    </div>

                    {/* Recent Clickable Threads */}
                    <div className="space-y-1.5">
                      {recentConversations.slice(0, 3).map((conv) => (
                        <button
                          key={conv.id}
                          type="button"
                          onClick={() => openConversation(conv.id)}
                          className="flex w-full items-center justify-between gap-2 rounded-lg border border-border-subtle bg-surface-lowest/60 px-3 py-1.5 text-left text-xs hover:border-primary/40 hover:bg-surface-hover/50 transition-colors"
                        >
                          <span className="truncate font-medium text-foreground">
                            {conv.title}
                          </span>
                          <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                            {formatCompactNumber(conv.tokenCount)} tok · {conv.updatedAt}
                          </span>
                        </button>
                      ))}
                    </div>
                  </>
                )}

                <div className="flex items-center justify-between border-t border-border-subtle pt-2.5 text-xs">
                  <span className="text-secondary-foreground">
                    <strong className="text-foreground">{totalMessages}</strong> total messages
                  </span>
                  <span className="font-mono text-secondary-foreground">
                    <strong className="text-foreground">
                      {formatCompactNumber(totalConversationTokens)}
                    </strong>{' '}
                    ctx tokens
                  </span>
                </div>
              </Card>
            </div>

            {/* Row 3: Manage Tasks Bento Card + Inline Quick Add */}
            <Card className="p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <h2 className="text-[16px] font-medium text-foreground">
                    Manage Tasks
                  </h2>
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {completedTasksCount}/{tasks.length} done
                  </span>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => navigate('/tasks')}
                >
                  Open Tasks
                </Button>
              </div>

              {/* Filter Pills + Quick Task Add */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: 'all', label: 'All', count: tasks.length },
                      {
                        id: 'today',
                        label: 'Today',
                        count: tasks.filter((t) => t.status === 'today').length,
                      },
                      {
                        id: 'in_progress',
                        label: 'Active',
                        count: tasks.filter((t) => t.status === 'in_progress').length,
                      },
                      {
                        id: 'completed',
                        label: 'Completed',
                        count: completedTasksCount,
                      },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setTaskTab(tab.id)}
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-all',
                        taskTab === tab.id
                          ? 'border border-white/25 bg-white/[0.08] text-foreground shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'
                          : 'border border-transparent text-secondary-foreground hover:bg-surface-hover hover:text-foreground',
                      )}
                    >
                      <span>{tab.label}</span>
                      {tab.count > 0 && (
                        <span className="rounded-full bg-surface-elevated px-1.5 py-0.2 font-mono text-[10px] text-secondary-foreground">
                          {tab.count}
                        </span>
                      )}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1.5 min-w-[220px] flex-1 sm:max-w-xs">
                  <Input
                    aria-label="Quick add task"
                    value={quickTaskTitle}
                    onChange={(e) => setQuickTaskTitle(e.target.value)}
                    onKeyDown={handleTaskInputKeyDown}
                    placeholder="Quick add task..."
                    className="h-8 text-xs"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={!quickTaskTitle.trim() || addingTask}
                    onClick={() => void handleQuickAddTask()}
                    className="h-8 px-2.5"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add</span>
                  </Button>
                </div>
              </div>

              {filteredTableTasks.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border bg-surface-lowest p-5 text-center text-xs text-muted-foreground">
                  No tasks match this filter. Use Quick Add above or manage recurring plans in{' '}
                  <button
                    type="button"
                    onClick={() => navigate('/tasks')}
                    className="text-primary hover:underline"
                  >
                    Tasks
                  </button>
                  .
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-border-subtle text-[11px] font-medium text-muted-foreground">
                        <th className="pb-2.5 pr-3 font-normal">Task</th>
                        <th className="pb-2.5 px-3 font-normal hidden sm:table-cell">Tag</th>
                        <th className="pb-2.5 px-3 font-normal">Due</th>
                        <th className="pb-2.5 px-3 font-normal">Priority</th>
                        <th className="pb-2.5 pl-3 text-right font-normal">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-subtle text-xs">
                      {filteredTableTasks.map((task) => (
                        <tr
                          key={task.id}
                          className="group transition-colors hover:bg-surface-hover/40"
                        >
                          <td className="py-3 pr-3">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <button
                                type="button"
                                onClick={() => {
                                  void toggleTaskStatus(task.id);
                                  toast.success(`Updated "${task.title}"`);
                                }}
                                aria-label={`Mark ${task.title} complete`}
                                className={cn(
                                  'flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors',
                                  task.status === 'completed'
                                    ? 'border-primary bg-primary text-white'
                                    : 'border-border bg-surface-elevated text-transparent hover:border-primary hover:text-primary',
                                )}
                              >
                                <Check className="h-3 w-3" />
                              </button>
                              <div className="min-w-0">
                                <p
                                  className={cn(
                                    'truncate font-medium text-foreground',
                                    task.status === 'completed' &&
                                      'line-through text-muted-foreground',
                                  )}
                                >
                                  {task.title}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-3 hidden sm:table-cell">
                            <span className="font-mono text-[11px] text-secondary-foreground">
                              {task.tags[0] ? `#${task.tags[0]}` : 'general'}
                            </span>
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap font-mono text-[11px] text-secondary-foreground">
                            {task.dueTimeLabel}
                          </td>
                          <td className="py-3 px-3">
                            <Badge
                              variant={
                                task.priority === 'high'
                                  ? 'destructive'
                                  : task.priority === 'medium'
                                    ? 'default'
                                    : 'success'
                              }
                              className="capitalize text-[10px]"
                            >
                              {task.priority}
                            </Badge>
                          </td>
                          <td className="py-3 pl-3 text-right">
                            <button
                              type="button"
                              onClick={() => navigate('/tasks')}
                              aria-label={`Open ${task.title}`}
                              className="rounded-md p-1 text-muted-foreground hover:bg-surface-hover hover:text-foreground"
                            >
                              <MoreVertical className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </div>

          {/* Right 4-Column Stack: Priority Focus + Signature Hero AI Assistant Card */}
          <div className="xl:col-span-4 space-y-5">
            {/* Priority Tasks & Quick Focus Bento Card */}
            <Card className="p-5 space-y-3.5">
              <div className="flex items-center justify-between">
                <h2 className="text-[16px] font-medium text-foreground">
                  Priority Focus
                </h2>
                <button
                  type="button"
                  onClick={() => navigate('/tasks')}
                  className="text-xs font-medium text-primary hover:underline"
                >
                  See All
                </button>
              </div>

              {priorityTasks.length === 0 ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-between rounded-xl border border-success/30 bg-success/10 px-3.5 py-2.5 text-xs">
                    <span className="font-medium text-success">
                      All priority tasks are cleared
                    </span>
                    <Check className="h-4 w-4 text-success shrink-0" />
                  </div>
                  {workflows.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                        Ready Workflows
                      </p>
                      {workflows.slice(0, 2).map((wf) => (
                        <button
                          key={wf.id}
                          type="button"
                          onClick={() => navigate('/workflows')}
                          className="flex w-full items-center justify-between gap-2 rounded-xl border border-border-subtle bg-surface-lowest/70 px-3 py-2 text-left text-xs hover:border-primary/40 transition-colors"
                        >
                          <span className="truncate font-medium text-foreground">
                            {wf.name}
                          </span>
                          <span className="shrink-0 font-mono text-[10px] text-primary">
                            {wf.last_run_status || 'Run →'}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-2.5">
                  {priorityTasks.map((task) => (
                    <button
                      key={task.id}
                      type="button"
                      onClick={() => navigate('/tasks')}
                      className="w-full rounded-xl border border-border-subtle bg-surface-lowest/70 p-3 text-left transition-colors hover:border-primary/40 hover:bg-surface-hover/50 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="flex items-center gap-2 font-medium text-foreground truncate">
                          <span
                            className={cn(
                              'h-2.5 w-2.5 shrink-0 rounded-full',
                              task.priority === 'high'
                                ? 'bg-destructive'
                                : task.priority === 'medium'
                                  ? 'bg-primary'
                                  : 'bg-success',
                            )}
                          />
                          <span className="truncate">{task.title}</span>
                        </span>
                        <span className="inline-flex items-center gap-1 shrink-0 font-mono text-[10px] text-secondary-foreground">
                          <Calendar className="h-3 w-3 text-primary" />
                          {task.dueTimeLabel}
                        </span>
                      </div>
                      {task.description && (
                        <p className="truncate text-[11px] text-muted-foreground pl-4">
                          {task.description}
                        </p>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </Card>

            {/* SIGNATURE HERO AI ASSISTANT CARD ("Hi, ... How can I help you?") */}
            <div className="kairo-hero-violet rounded-2xl border p-5 space-y-5">
              <div className="text-center space-y-1 pt-1">
                <p className="text-xs font-medium text-white/80">
                  Hi, {firstName}
                </p>
                <h2 className="text-[22px] font-semibold tracking-tight text-white">
                  How can I help you?
                </h2>
              </div>

              {/* Model Pill Switcher */}
              <div className="flex flex-wrap items-center justify-center gap-1.5">
                {pillModels.length > 0 ? (
                  pillModels.map((model) => {
                    const active = dashboardModel === model.id;
                    return (
                      <button
                        key={model.id}
                        type="button"
                        onClick={() => setSectionModel('dashboard', model.id)}
                        title={model.id}
                        className={cn(
                          'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium backdrop-blur-md transition-all',
                          active
                            ? 'border-white/50 bg-white/25 text-white shadow-[0_0_16px_rgba(255,255,255,0.2)]'
                            : 'border-white/20 bg-white/10 text-white/80 hover:bg-white/20 hover:text-white',
                        )}
                      >
                        <Sparkles className="h-3 w-3 shrink-0" />
                        <span className="truncate max-w-[140px]">{model.name}</span>
                      </button>
                    );
                  })
                ) : (
                  <button
                    type="button"
                    onClick={() => navigate('/settings?tab=providers')}
                    className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/10 px-3 py-1 text-[11px] text-white/90 hover:bg-white/20"
                  >
                    <Sparkles className="h-3 w-3" />
                    <span>Connect Gemini Model in Settings</span>
                  </button>
                )}
              </div>

              {/* 2x2 Action Frosted Glass Tiles */}
              <div className="grid grid-cols-2 gap-3">
                {[
                  {
                    title: 'AI Assistant',
                    icon: MessageSquare,
                    accent: 'text-sky-300',
                    route: '/assistant',
                  },
                  {
                    title: 'Workflows',
                    icon: GitBranch,
                    accent: 'text-emerald-300',
                    route: '/workflows',
                  },
                  {
                    title: 'RAG Knowledge',
                    icon: BookOpen,
                    accent: 'text-amber-300',
                    route: '/knowledge',
                  },
                  {
                    title: 'Voice Capture',
                    icon: Mic,
                    accent: 'text-violet-200',
                    route: '/voice',
                  },
                ].map((tile) => {
                  const Icon = tile.icon;
                  return (
                    <button
                      key={tile.title}
                      type="button"
                      onClick={() => navigate(tile.route)}
                      className="group flex flex-col justify-between gap-4 rounded-xl border border-white/15 bg-white/[0.08] p-3.5 text-left backdrop-blur-md transition-all hover:border-white/30 hover:bg-white/[0.15]"
                    >
                      <div
                        className={cn(
                          'flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-black/25',
                          tile.accent,
                        )}
                      >
                        <Icon className="h-4 w-4" />
                      </div>
                      <span className="text-xs font-medium text-white">
                        {tile.title}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Quick AI Prompt Pill Input */}
              <div className="flex items-center gap-2 rounded-full border border-white/25 bg-[#0e0b22]/65 pl-4 pr-1.5 py-1.5 backdrop-blur-md focus-within:border-white/55">
                <input
                  type="text"
                  value={quickPrompt}
                  onChange={(e) => setQuickPrompt(e.target.value)}
                  onKeyDown={handlePromptKeyDown}
                  placeholder="Ask Something..."
                  className="flex-1 bg-transparent text-xs text-white placeholder:text-white/55 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => void handleSendQuickPrompt()}
                  disabled={!quickPrompt.trim()}
                  aria-label="Send prompt to Assistant"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full kairo-violet-cta text-white transition-transform hover:scale-105 disabled:opacity-50"
                >
                  <MessageSquare className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </FadeContent>
    </PageContainer>
  );
}
