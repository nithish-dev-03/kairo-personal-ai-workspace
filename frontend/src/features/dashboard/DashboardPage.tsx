import { useState, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BarChart3,
  Calendar,
  Check,
  GitBranch,
  Layers,
  LayoutGrid,
  MessageSquare,
  Mic,
  MoreVertical,
  Sparkles,
  Type,
  Users,
  Wallet,
} from 'lucide-react';
import { toast } from 'sonner';
import { PageContainer } from '@/components/layout/page-container';
import { FadeContent } from '@/components/reactbits/FadeContent';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { cn, formatCompactNumber } from '@/lib/utils';
import { useAssistantStore } from '@/store/useAssistantStore';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';

type TaskFilterTab = 'all' | 'today' | 'in_progress' | 'completed';

const SPARKLINE_BARS = [42, 68, 52, 86, 62, 92, 58];

export function DashboardPage() {
  const navigate = useNavigate();
  const user = useWorkspaceStore((s) => s.user);
  const provider = useWorkspaceStore((s) => s.provider);
  const availableModels = useWorkspaceStore((s) => s.availableModels);
  const dashboardModel = useWorkspaceStore((s) => s.getSectionModel('dashboard'));
  const setSectionModel = useWorkspaceStore((s) => s.setSectionModel);
  const tasks = useWorkspaceStore((s) => s.tasks);
  const toggleTaskStatus = useWorkspaceStore((s) => s.toggleTaskStatus);
  const memories = useWorkspaceStore((s) => s.memories);
  const documents = useWorkspaceStore((s) => s.documents);
  const collections = useWorkspaceStore((s) => s.collections);

  const conversations = useAssistantStore((s) => s.conversations);
  const setActiveConversation = useAssistantStore((s) => s.setActiveConversation);
  const sendMessage = useAssistantStore((s) => s.sendMessage);
  const createConversation = useAssistantStore((s) => s.createConversation);

  const [quickPrompt, setQuickPrompt] = useState('');
  const [taskTab, setTaskTab] = useState<TaskFilterTab>('all');

  const firstName = user.name.split(' ')[0] || 'there';
  const pendingTasks = tasks.filter((t) => t.status !== 'completed');
  const completedTasksCount = tasks.filter((t) => t.status === 'completed').length;
  const totalVectors = collections.reduce((sum, col) => sum + col.totalVectors, 0);
  const totalConversationTokens = conversations.reduce(
    (sum, conv) => sum + conv.tokenCount,
    0,
  );

  const filteredTableTasks = tasks
    .filter((t) => (taskTab === 'all' ? true : t.status === taskTab))
    .slice(0, 5);

  const priorityTasks = pendingTasks.slice(0, 3);
  const pillModels = availableModels.slice(0, 3);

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

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSendQuickPrompt();
    }
  }

  return (
    <PageContainer>
      <FadeContent>
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-12 items-start">
          {/* Left 8-Column Bento Stack */}
          <div className="xl:col-span-8 space-y-5">
            {/* Row 1: 3 KPI Bento Cards */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              {/* Hero Violet Gradient KPI Card */}
              <div className="kairo-hero-violet rounded-2xl border p-5 flex flex-col justify-between min-h-[144px]">
                <div className="flex items-start justify-between gap-2">
                  <span className="text-[14px] font-medium text-white/95">
                    AI Threads
                  </span>
                  <div className="flex h-9 w-9 items-center justify-center rounded-full border border-white/25 bg-white/15 backdrop-blur-md text-white">
                    <Users className="h-4 w-4" />
                  </div>
                </div>

                <div className="my-1 text-3xl font-semibold tracking-tight text-white">
                  {conversations.length}
                </div>

                <div className="flex items-center justify-between text-[11px] text-white/80">
                  <span className="truncate font-mono">
                    {formatCompactNumber(totalConversationTokens)} ctx tokens
                  </span>
                  <span className="flex items-center gap-1 shrink-0">
                    <span className="h-1.5 w-1.5 rounded-full bg-white/40" />
                    <span className="h-1.5 w-1.5 rounded-full bg-success" />
                    <span className="h-1.5 w-1.5 rounded-full bg-success" />
                  </span>
                </div>
              </div>

              {/* Card 2: Knowledge Vectors */}
              <Card className="p-5 flex flex-col justify-between min-h-[144px]">
                <div className="flex items-start justify-between gap-2">
                  <span className="text-[14px] font-medium text-foreground">
                    RAG Vectors
                  </span>
                  <div className="flex h-9 w-9 items-center justify-center rounded-full border border-border bg-surface-elevated text-foreground">
                    <BarChart3 className="h-4 w-4 text-info" />
                  </div>
                </div>

                <div className="my-1 text-3xl font-semibold tracking-tight text-foreground">
                  {formatCompactNumber(totalVectors)}
                </div>

                <div className="flex items-center justify-between text-[11px] text-secondary-foreground">
                  <span className="truncate font-mono">
                    {documents.length} docs · {collections.length} collections
                  </span>
                  <span className="flex items-center gap-1 shrink-0">
                    <span className="h-1.5 w-1.5 rounded-full bg-success" />
                    <span className="h-1.5 w-1.5 rounded-full bg-success" />
                    <span className="h-1.5 w-1.5 rounded-full bg-white/25" />
                  </span>
                </div>
              </Card>

              {/* Card 3: Active Tasks & Memories */}
              <Card className="p-5 flex flex-col justify-between min-h-[144px]">
                <div className="flex items-start justify-between gap-2">
                  <span className="text-[14px] font-medium text-foreground">
                    Knowledge &amp; Tasks
                  </span>
                  <div className="flex h-9 w-9 items-center justify-center rounded-full border border-border bg-surface-elevated text-foreground">
                    <Layers className="h-4 w-4 text-success" />
                  </div>
                </div>

                <div className="my-1 text-3xl font-semibold tracking-tight text-foreground">
                  {memories.length + tasks.length}
                </div>

                <div className="flex items-center justify-between text-[11px] text-secondary-foreground">
                  <span className="truncate font-mono">
                    {pendingTasks.length} pending · {memories.length} memories
                  </span>
                  <span className="flex items-center gap-1 shrink-0">
                    <span className="h-1.5 w-1.5 rounded-full bg-success" />
                    <span className="h-1.5 w-1.5 rounded-full bg-success" />
                    <span className="h-1.5 w-1.5 rounded-full bg-success" />
                  </span>
                </div>
              </Card>
            </div>

            {/* Row 2: Workspace Analytics + Activity Pulse */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
              <Card className="md:col-span-5 p-5 flex flex-col justify-between space-y-4">
                <div className="space-y-3">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-8 w-8 items-center justify-center rounded-full border border-border bg-surface-elevated text-info">
                      <BarChart3 className="h-4 w-4" />
                    </div>
                    <h2 className="text-[15px] font-medium text-foreground">
                      Workspace Analytics
                    </h2>
                  </div>

                  <div className="flex items-center gap-4 text-[11px] font-medium">
                    <span className="inline-flex items-center gap-1.5 text-foreground">
                      <span className="h-1.5 w-1.5 rounded-full bg-success" />
                      {provider.status === 'connected' ? 'Gemini Live' : 'Setup Needed'}
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-secondary-foreground">
                      <span className="h-1.5 w-1.5 rounded-full bg-info" />
                      pgvector RAG
                    </span>
                  </div>

                  <p className="text-xs leading-relaxed text-secondary-foreground">
                    {documents.length > 0
                      ? `Indexed ${documents.length} workspace document(s) across ${collections.length} collection(s) for grounded responses.`
                      : 'Upload PDF, DOCX, or Markdown files in Knowledge Base to ground Gemini chat responses.'}
                  </p>
                </div>

                <Button
                  className="w-full rounded-full"
                  onClick={() => navigate('/analytics')}
                >
                  Run Analysis
                </Button>
              </Card>

              <Card className="md:col-span-7 p-5 flex flex-col justify-between space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-[15px] font-medium text-foreground">
                      Context Telemetry
                    </h2>
                    <p className="text-[11px] text-secondary-foreground">
                      Active model: {dashboardModel || 'Configure in Settings'}
                    </p>
                  </div>
                  <div className="flex h-9 w-9 items-center justify-center rounded-full border border-border bg-surface-elevated text-success">
                    <Wallet className="h-4 w-4" />
                  </div>
                </div>

                {/* Stylized Vertical Activity Bars + Dashed Baseline */}
                <div className="relative pt-2">
                  <div className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed border-white/20" />
                  <div className="relative flex h-20 items-end justify-between gap-2 px-1">
                    {SPARKLINE_BARS.map((height, idx) => (
                      <div
                        key={idx}
                        className={cn(
                          'flex-1 rounded-t-md border border-border-subtle transition-all',
                          idx === 5
                            ? 'bg-gradient-to-t from-info/20 to-info/75 border-info/45'
                            : 'bg-white/[0.06] hover:bg-white/[0.12]'
                        )}
                        style={{ height: `${height}%` }}
                      />
                    ))}
                  </div>
                  {/* Slider rail accent */}
                  <div className="relative mt-2 h-1 w-full rounded-full bg-surface-elevated">
                    <div className="h-full w-[64%] rounded-full bg-gradient-to-r from-info to-primary" />
                    <span className="absolute left-[64%] top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-info shadow-[0_0_10px_rgba(56,189,248,0.65)]" />
                  </div>
                </div>

                <div className="flex items-end justify-between pt-1">
                  <div>
                    <span className="text-[11px] text-muted-foreground block">
                      Completed
                    </span>
                    <span className="text-lg font-semibold text-foreground">
                      {completedTasksCount} tasks
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="text-[11px] text-muted-foreground block">
                      Context Pool
                    </span>
                    <span className="text-lg font-semibold text-foreground">
                      {formatCompactNumber(totalConversationTokens)} tok
                    </span>
                  </div>
                </div>
              </Card>
            </div>

            {/* Row 3: Manage Tasks Table Bento Card */}
            <Card className="p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-[16px] font-medium text-foreground">
                  Manage Tasks
                </h2>
                <button
                  type="button"
                  onClick={() => navigate('/tasks')}
                  aria-label="Open Tasks workspace"
                  className="flex h-8 w-8 items-center justify-center rounded-full border border-border bg-surface-elevated text-secondary-foreground hover:border-primary/50 hover:text-foreground transition-colors"
                >
                  <Layers className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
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
                        : 'border border-transparent text-secondary-foreground hover:bg-surface-hover hover:text-foreground'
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

              {filteredTableTasks.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border bg-surface-lowest p-6 text-center text-xs text-muted-foreground">
                  No tasks match this filter. Create tasks in the Tasks workspace.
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
                                    : 'border-border bg-surface-elevated text-transparent hover:border-primary hover:text-primary'
                                )}
                              >
                                <Check className="h-3 w-3" />
                              </button>
                              <div className="min-w-0">
                                <p
                                  className={cn(
                                    'truncate font-medium text-foreground',
                                    task.status === 'completed' && 'line-through text-muted-foreground'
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

          {/* Right 4-Column Stack: Priority Tasks + Signature Hero AI Assistant Card */}
          <div className="xl:col-span-4 space-y-5">
            {/* Priority Tasks Bento Card */}
            <Card className="p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-[16px] font-medium text-foreground">
                  Priority tasks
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
                <p className="rounded-xl bg-surface-lowest p-4 text-center text-xs text-muted-foreground">
                  All priority tasks are cleared.
                </p>
              ) : (
                <div className="space-y-3">
                  {priorityTasks.map((task) => (
                    <button
                      key={task.id}
                      type="button"
                      onClick={() => navigate('/tasks')}
                      className="w-full rounded-xl border border-border-subtle bg-surface-lowest/70 p-3 text-left transition-colors hover:border-primary/40 hover:bg-surface-hover/50 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="flex items-center gap-2 font-medium text-foreground truncate">
                          <span className="h-3.5 w-3.5 shrink-0 rounded-full border-2 border-primary/70 border-t-transparent" />
                          <span className="truncate">{task.title}</span>
                        </span>
                        <span className="inline-flex items-center gap-1 shrink-0 font-mono text-[10px] text-secondary-foreground">
                          <Calendar className="h-3 w-3 text-primary" />
                          {task.dueTimeLabel}
                        </span>
                      </div>
                      <p className="truncate text-[11px] text-muted-foreground pl-5">
                        {task.description || `Priority: ${task.priority} · Click to inspect`}
                      </p>
                    </button>
                  ))}
                </div>
              )}
            </Card>

            {/* SIGNATURE HERO AI ASSISTANT CARD ("Hi, ... How can I help you?") */}
            <div className="kairo-hero-violet rounded-2xl border p-5 space-y-5">
              <div className="text-center space-y-1 pt-1">
                <p className="text-xs font-medium text-white/80">
                  Hi, {firstName} 👋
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
                        className={cn(
                          'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium backdrop-blur-md transition-all',
                          active
                            ? 'border-white/50 bg-white/25 text-white shadow-[0_0_16px_rgba(255,255,255,0.2)]'
                            : 'border-white/20 bg-white/10 text-white/80 hover:bg-white/20 hover:text-white'
                        )}
                      >
                        <Sparkles className="h-3 w-3" />
                        <span className="truncate max-w-[110px]">{model.name}</span>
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
                    title: 'Text Assistance',
                    icon: Type,
                    accent: 'text-sky-300',
                    route: '/assistant',
                  },
                  {
                    title: 'Process Automation',
                    icon: GitBranch,
                    accent: 'text-emerald-300',
                    route: '/workflows',
                  },
                  {
                    title: 'RAG Knowledge',
                    icon: LayoutGrid,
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
                  onKeyDown={handleKeyDown}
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
