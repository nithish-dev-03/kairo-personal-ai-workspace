import { useState, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUp,
  Bell,
  BookOpen,
  Bot,
  Brain,
  Check,
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  FileText,
  Gauge,
  MessageSquare,
  Mic,
  Paperclip,
  Plus,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { toast } from 'sonner';
import { StatusBadge } from '@/components/common/status-badge';
import { PageContainer } from '@/components/layout/page-container';
import { FadeContent } from '@/components/reactbits/FadeContent';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { formatCompactNumber } from '@/lib/utils';
import { useAssistantStore } from '@/store/useAssistantStore';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';

const SUGGESTED_PROMPTS = [
  'Summarize my workspace tasks and priorities',
  'Search my memories for key engineering preferences',
  'Summarize the latest indexed knowledge documents',
];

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

  const pendingTasks = tasks.filter((t) => t.status !== 'completed').slice(0, 3);
  const reminderTasks = tasks.filter((t) => t.reminder && t.status !== 'completed');
  const recentConversations = conversations.slice(0, 2);
  const topMemories = memories.slice(0, 2);
  const recentDocs = documents.slice(0, 3);
  const currentModelObj = availableModels.find(
    (m) => m.id === dashboardModel,
  );
  const totalConversationTokens = conversations.reduce(
    (sum, conv) => sum + conv.tokenCount,
    0,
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

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      handleSendQuickPrompt();
    }
  }

  return (
    <PageContainer>
      {/* Welcome & Ambient Command Surface */}
      <FadeContent>
        <section className="relative overflow-hidden rounded-xl border border-border-subtle bg-sidebar p-5 md:p-6">
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-baseline sm:justify-between">
              <div>
                <div className="mb-1 flex items-center gap-2 font-mono text-[11px] text-secondary-foreground">
                  <span className="h-1.5 w-1.5 rounded-full bg-primary" />
                  <span>Monday, Nov 30</span>
                  <span className="text-muted-foreground">/</span>
                  <span>Workspace synchronized</span>
                </div>
                <h1 className="text-2xl md:text-[30px] font-semibold tracking-[-0.02em] text-foreground">
                  Good afternoon, {user.name.split(' ')[0]}.
                </h1>
                <p className="text-sm text-secondary-foreground">
                  What would you like to work on today?
                </p>
              </div>

              <div className="inline-flex items-center gap-2 self-start rounded-lg border border-border-subtle bg-surface px-3 py-1.5 font-mono text-[11px] text-secondary-foreground sm:self-auto">
                <Sparkles className="h-3.5 w-3.5 text-primary" />
                <span>
                  Synapse: <span className="text-primary font-medium">Nominal</span>
                </span>
                <span className="h-3 w-px bg-border" />
                <span>280ms simulated</span>
              </div>
            </div>

            {/* Prominent AI Quick-Access Composer */}
            <div className="rounded-xl border border-border bg-surface-elevated p-3 transition-colors focus-within:border-primary">
              <div className="flex items-start gap-2.5 px-1">
                <Brain className="mt-1 h-5 w-5 shrink-0 text-primary" />
                <textarea
                  rows={2}
                  value={quickPrompt}
                  onChange={(e) => setQuickPrompt(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder="Ask Kairo anything, search your knowledge, or create a task..."
                  className="w-full resize-none bg-transparent text-sm leading-relaxed text-foreground placeholder:text-muted-foreground focus:outline-none"
                />
              </div>

              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-2.5">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => navigate('/knowledge')}
                    title="Attach knowledge context"
                    className="rounded-md p-1.5 text-secondary-foreground hover:bg-surface-hover hover:text-foreground transition-colors"
                  >
                    <Paperclip className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('/voice')}
                    title="Launch voice assistant"
                    className="rounded-md p-1.5 text-secondary-foreground hover:bg-surface-hover hover:text-foreground transition-colors"
                  >
                    <Mic className="h-4 w-4" />
                  </button>
                  <div className="mx-1 h-4 w-px bg-border" />
                  <select
                    aria-label="Select Dashboard AI model"
                    value={dashboardModel}
                    onChange={(e) => setSectionModel('dashboard', e.target.value)}
                    className="h-7 rounded-sm border border-border-subtle bg-surface px-2 font-mono text-[11px] text-foreground focus:border-primary focus:outline-none"
                  >
                    {availableModels.length === 0 && (
                      <option value="" disabled>
                        {provider.maskedKey ? 'Loading live models...' : 'Configure Gemini key in Settings'}
                      </option>
                    )}
                    {availableModels.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-3">
                  <span className="hidden md:inline font-mono text-[11px] text-muted-foreground">
                    ⌘ + Enter to execute
                  </span>
                  <Button size="sm" onClick={handleSendQuickPrompt} className="h-8 px-3">
                    <span>Send</span>
                    <ArrowUp className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            </div>

            {/* Quick Prompt Suggestions & Quick Actions */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                  Suggested
                </span>
                {SUGGESTED_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => setQuickPrompt(prompt)}
                    className="rounded-sm border border-border-subtle bg-surface px-2.5 py-1 text-xs text-secondary-foreground transition-colors hover:border-primary/40 hover:bg-primary-muted/40 hover:text-primary"
                  >
                    {prompt}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1.5">
                <Button variant="secondary" size="sm" onClick={() => navigate('/tasks')}>
                  <Plus className="h-3.5 w-3.5 text-primary" />
                  <span>New Task</span>
                </Button>
                <Button variant="secondary" size="sm" onClick={() => navigate('/knowledge')}>
                  <span>Upload Doc</span>
                </Button>
              </div>
            </div>
          </div>
        </section>
      </FadeContent>

      {/* Asymmetric 12-Column Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
        {/* Left Primary Column (8 cols) */}
        <div className="lg:col-span-8 space-y-6">
          {/* Active & In-Flight Tasks */}
          <Card className="bg-sidebar p-4">
            <div className="mb-3 flex items-center justify-between border-b border-border-subtle pb-3">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-primary" />
                <h2 className="text-[15px] font-medium text-foreground">
                  Active &amp; In-Flight Tasks
                </h2>
                <span className="rounded-full bg-surface px-2 py-0.5 font-mono text-[11px] text-secondary-foreground">
                  {pendingTasks.length} pending
                </span>
              </div>
              <button
                type="button"
                onClick={() => navigate('/tasks')}
                className="inline-flex items-center gap-1 text-xs font-medium text-secondary-foreground hover:text-primary transition-colors"
              >
                <span>View All</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="space-y-1.5">
              {pendingTasks.map((task) => (
                <div
                  key={task.id}
                  className="group flex items-center justify-between gap-3 rounded-lg border border-transparent bg-surface px-3 py-2.5 transition-colors hover:border-border-subtle hover:bg-surface-hover"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <button
                      type="button"
                      onClick={() => {
                        toggleTaskStatus(task.id);
                        toast.success(`Updated "${task.title}"`);
                      }}
                      aria-label={`Mark ${task.title} complete`}
                      className="flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border border-border bg-surface-elevated text-transparent hover:border-primary hover:text-primary/60 transition-colors"
                    >
                      <Check className="h-3 w-3" />
                    </button>
                    <div className="min-w-0">
                      <p className="truncate text-sm text-foreground">{task.title}</p>
                      <div className="mt-0.5 flex items-center gap-1.5 font-mono text-[11px] text-secondary-foreground">
                        {task.tags.map((tag, idx) => (
                          <span key={tag} className={idx === 0 ? 'text-primary' : ''}>
                            #{tag}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    <Badge
                      variant={
                        task.priority === 'high'
                          ? 'destructive'
                          : task.priority === 'medium'
                            ? 'default'
                            : 'secondary'
                      }
                      className="capitalize"
                    >
                      {task.priority}
                    </Badge>
                    <span className="hidden sm:inline font-mono text-[11px] text-secondary-foreground">
                      {task.dueTimeLabel}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </Card>

          {/* Recent Conversations */}
          <Card className="bg-sidebar p-4">
            <div className="mb-3 flex items-center justify-between border-b border-border-subtle pb-3">
              <div className="flex items-center gap-2">
                <MessageSquare className="h-4 w-4 text-primary" />
                <h2 className="text-[15px] font-medium text-foreground">
                  Recent Conversations
                </h2>
              </div>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => {
                  createConversation();
                  navigate('/assistant');
                }}
                aria-label="Start new conversation"
              >
                <Plus className="h-4 w-4" />
              </Button>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {recentConversations.map((conv) => (
                <button
                  key={conv.id}
                  type="button"
                  onClick={() => {
                    setActiveConversation(conv.id);
                    navigate('/assistant');
                  }}
                  className="group flex flex-col justify-between gap-4 rounded-lg border border-border-subtle bg-surface p-3.5 text-left transition-colors hover:border-primary/40 hover:bg-surface-hover"
                >
                  <div>
                    <div className="mb-2 flex items-center justify-between">
                      <Badge variant="elevated" className="font-mono text-[10px]">
                        {conv.tag}
                      </Badge>
                      <span className="font-mono text-[11px] text-muted-foreground">
                        {conv.updatedAt}
                      </span>
                    </div>
                    <h3 className="line-clamp-1 text-sm font-medium text-foreground group-hover:text-primary transition-colors">
                      {conv.title}
                    </h3>
                    <p className="mt-1 line-clamp-2 text-xs text-secondary-foreground">
                      {conv.preview}
                    </p>
                  </div>
                  <div className="flex items-center justify-between border-t border-border-subtle pt-2.5 font-mono text-[11px] text-muted-foreground">
                    <span>{formatCompactNumber(conv.tokenCount)} tokens</span>
                    <span className="inline-flex items-center gap-1 text-secondary-foreground group-hover:text-primary">
                      Continue <ArrowRight className="h-3 w-3" />
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </Card>

          {/* Workspace AI & RAG Health */}
          <Card className="bg-sidebar p-4">
            <div className="mb-3 flex items-center justify-between border-b border-border-subtle pb-3">
              <div className="flex items-center gap-2">
                <Bot className="h-4 w-4 text-primary" />
                <h2 className="text-[15px] font-medium text-foreground">
                  AI Pipeline &amp; Retrieval
                </h2>
              </div>
              <button
                type="button"
                onClick={() => navigate('/settings?tab=providers')}
                className="font-mono text-[11px] text-secondary-foreground hover:text-primary"
              >
                Provider Settings →
              </button>
            </div>

            <div className="space-y-2">
              <div className="flex flex-col justify-between gap-3 rounded-lg bg-surface p-3 sm:flex-row sm:items-center">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary-muted text-primary">
                    <Sparkles className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium text-foreground">
                        Google Gemini Gateway
                      </span>
                      <StatusBadge
                        label={provider.status === 'connected' ? 'Connected' : provider.status}
                        tone={provider.status === 'connected' ? 'success' : 'warning'}
                      />
                    </div>
                    <p className="truncate text-xs text-secondary-foreground">
                      {provider.maskedKey
                        ? `${availableModels.length} live generateContent model(s) discovered`
                        : 'Add your encrypted Gemini API key in Settings to enable chat & embeddings'}
                    </p>
                  </div>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => navigate('/settings?tab=providers')}
                >
                  {provider.maskedKey ? 'Manage Key' : 'Connect Key'}
                </Button>
              </div>

              <div className="flex flex-col justify-between gap-3 rounded-lg bg-surface p-3 sm:flex-row sm:items-center">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-surface-elevated text-secondary-foreground">
                    <ShieldCheck className="h-4 w-4 text-primary" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium text-foreground">
                        Scoped pgvector Memory &amp; Knowledge
                      </span>
                      <StatusBadge label="Isolated" tone="active" />
                    </div>
                    <p className="truncate text-xs text-secondary-foreground">
                      {memories.length} memories · {collections.length} collections · {documents.length} documents
                    </p>
                  </div>
                </div>
                <Button variant="secondary" size="sm" onClick={() => navigate('/knowledge')}>
                  Browse RAG
                </Button>
              </div>
            </div>
          </Card>
        </div>

        {/* Right Context & Telemetry Column (4 cols) */}
        <div className="lg:col-span-4 space-y-6">
          {/* Memory Overview */}
          <Card className="bg-sidebar p-4">
            <div className="mb-3 flex items-center justify-between border-b border-border-subtle pb-3">
              <div className="flex items-center gap-2">
                <Brain className="h-4 w-4 text-primary" />
                <h2 className="text-[15px] font-medium text-foreground">Memory Insights</h2>
              </div>
              <button
                type="button"
                onClick={() => navigate('/memory')}
                className="font-mono text-[11px] text-primary hover:underline"
              >
                {memories.length} active →
              </button>
            </div>
            <div className="space-y-2.5">
              {topMemories.map((mem) => (
                <div key={mem.id} className="rounded-lg bg-surface p-3 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[11px] capitalize text-secondary-foreground">
                      {mem.category}
                    </span>
                    <Badge variant="default" className="font-mono text-[10px]">
                      {mem.confidence}% match
                    </Badge>
                  </div>
                  <p className="text-[13px] leading-snug text-foreground">
                    &ldquo;{mem.content}&rdquo;
                  </p>
                  <p className="font-mono text-[11px] text-muted-foreground">
                    Source: {mem.source}
                  </p>
                </div>
              ))}
            </div>
          </Card>

          {/* Upcoming Reminders */}
          <Card className="bg-sidebar p-4">
            <div className="mb-3 flex items-center justify-between border-b border-border-subtle pb-3">
              <div className="flex items-center gap-2">
                <Bell className="h-4 w-4 text-primary" />
                <h2 className="text-[15px] font-medium text-foreground">
                  Upcoming Reminders
                </h2>
              </div>
              <span className="font-mono text-[11px] text-muted-foreground">
                {reminderTasks.length} scheduled
              </span>
            </div>
            <div className="space-y-2">
              {reminderTasks.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between rounded-lg bg-surface px-3 py-2 text-xs"
                >
                  <div className="min-w-0 pr-2">
                    <p className="truncate font-medium text-foreground">{item.title}</p>
                    <p className="font-mono text-[11px] text-secondary-foreground">
                      {item.dueTimeLabel}
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-sm bg-primary-muted px-2 py-0.5 font-mono text-[11px] text-primary shrink-0">
                    <Clock className="h-3 w-3" />
                    {item.reminder}
                  </span>
                </div>
              ))}
            </div>
          </Card>

          {/* Knowledge Base Overview */}
          <Card className="bg-sidebar p-4">
            <div className="mb-3 flex items-center justify-between border-b border-border-subtle pb-3">
              <div className="flex items-center gap-2">
                <BookOpen className="h-4 w-4 text-primary" />
                <h2 className="text-[15px] font-medium text-foreground">
                  Knowledge Chunks
                </h2>
              </div>
              <button
                type="button"
                onClick={() => navigate('/knowledge')}
                className="text-xs text-secondary-foreground hover:text-primary"
              >
                Import
              </button>
            </div>
            <div className="space-y-2">
              {recentDocs.length === 0 ? (
                <p className="rounded-lg bg-surface px-3 py-4 text-center text-xs text-muted-foreground">
                  No documents uploaded yet. Import files in Knowledge Base to enable RAG.
                </p>
              ) : (
                recentDocs.map((doc) => (
                  <div
                    key={doc.id}
                    className="flex items-center justify-between gap-2 rounded-lg bg-surface px-3 py-2"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {doc.fileType === 'csv' ? (
                        <FileSpreadsheet className="h-4 w-4 shrink-0 text-secondary-foreground" />
                      ) : (
                        <FileText className="h-4 w-4 shrink-0 text-primary" />
                      )}
                      <div className="min-w-0">
                        <p className="truncate font-mono text-xs text-foreground">
                          {doc.filename}
                        </p>
                        <p className="font-mono text-[11px] text-muted-foreground">
                          {doc.vectorCount} chunks · {doc.sizeLabel}
                        </p>
                      </div>
                    </div>
                    <StatusBadge
                      label={doc.status === 'indexed' ? 'Indexed' : doc.status}
                      tone={doc.status === 'indexed' ? 'active' : 'warning'}
                      pulse={doc.status === 'processing'}
                    />
                  </div>
                ))
              )}
            </div>
          </Card>

          {/* Provider Status & Usage Summary */}
          <Card className="bg-sidebar p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-border-subtle pb-3">
              <div className="flex items-center gap-2">
                <Gauge className="h-4 w-4 text-primary" />
                <h2 className="text-[15px] font-medium text-foreground">
                  Provider &amp; Tokens
                </h2>
              </div>
              <StatusBadge
                label={provider.status === 'connected' ? 'Active' : provider.status}
                tone={provider.status === 'connected' ? 'success' : 'warning'}
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-baseline justify-between text-xs">
                <span className="text-secondary-foreground">Conversation Token Context</span>
                <span className="font-mono text-foreground">
                  {formatCompactNumber(totalConversationTokens)} tokens
                </span>
              </div>
              <Progress value={Math.min(100, Math.round((totalConversationTokens / 128_000) * 100))} />
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <div className="rounded-lg bg-surface p-2.5">
                <span className="font-mono text-[11px] text-muted-foreground">Selected Model</span>
                <p className="mt-0.5 truncate text-sm font-medium text-foreground">
                  {currentModelObj?.name ?? (provider.selectedModel || 'Not selected')}
                </p>
              </div>
              <div className="rounded-lg bg-surface p-2.5">
                <span className="font-mono text-[11px] text-muted-foreground">Conversations</span>
                <p className="mt-0.5 font-mono text-sm font-medium text-primary">
                  {conversations.length} active
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between pt-1 font-mono text-[11px] text-muted-foreground">
              <span>Live workspace metrics</span>
              <button
                type="button"
                onClick={() => navigate('/settings')}
                className="text-secondary-foreground hover:text-primary"
              >
                Configure →
              </button>
            </div>
          </Card>
        </div>
      </div>
    </PageContainer>
  );
}
