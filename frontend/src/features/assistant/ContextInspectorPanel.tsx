import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bookmark,
  Bot,
  Clock,
  CloudSun,
  Compass,
  ExternalLink,
  FileText,
  Globe,
  MapPin,
  PanelRightClose,
  Search,
  Sliders,
  Wrench,
} from 'lucide-react';
import { toast } from 'sonner';
import { Checkbox } from '@/components/ui/checkbox';
import { cn } from '@/lib/utils';
import { useAssistantStore } from '@/store/useAssistantStore';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';

interface ContextInspectorPanelProps {
  onClose?: () => void;
  className?: string;
}

export function ContextInspectorPanel({
  onClose,
  className,
}: ContextInspectorPanelProps) {
  const navigate = useNavigate();
  const memories = useWorkspaceStore((s) => s.memories);
  const documents = useWorkspaceStore((s) => s.documents);
  const provider = useWorkspaceStore((s) => s.provider);
  const workspaceTools = useWorkspaceStore((s) => s.workspaceTools);
  const toolsLoading = useWorkspaceStore((s) => s.toolsLoading);
  const toolsLoaded = useWorkspaceStore((s) => s.toolsLoaded);
  const clientLocation = useWorkspaceStore((s) => s.clientLocation);
  const githubDetail = useWorkspaceStore((s) => s.githubDetail);
  const loadTools = useWorkspaceStore((s) => s.loadTools);
  const loadGitHubDetail = useWorkspaceStore((s) => s.loadGitHubDetail);
  const toggleTool = useWorkspaceStore((s) => s.toggleTool);
  const toggleGitHubTool = useWorkspaceStore((s) => s.toggleGitHubTool);
  const detectBrowserLocation = useWorkspaceStore((s) => s.detectBrowserLocation);
  const conversations = useAssistantStore((s) => s.conversations);
  const activeConversationId = useAssistantStore((s) => s.activeConversationId);
  const [tab, setTab] = useState<'memories' | 'sources' | 'tools'>('memories');

  useEffect(() => {
    if (tab === 'tools' && !toolsLoaded && !toolsLoading) {
      void loadTools();
    }
    if (tab === 'tools' && !githubDetail) {
      void loadGitHubDetail();
    }
  }, [tab, toolsLoaded, toolsLoading, loadTools, githubDetail, loadGitHubDetail]);

  async function handleToggleTool(toolId: string, enabled: boolean) {
    try {
      const updated = await toggleTool(toolId, enabled);
      toast.success(`${updated.name} ${updated.enabled ? 'enabled' : 'disabled'}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to update tool');
    }
  }

  const activeConv = conversations.find((c) => c.id === activeConversationId);
  const latestAssistant = activeConv?.messages
    .slice()
    .reverse()
    .find((m) => m.role === 'assistant');
  const activeCitations = latestAssistant?.citations ?? [];

  return (
    <aside
      className={cn(
        'flex h-full flex-col justify-between rounded-xl border border-border-subtle bg-sidebar glass-surface p-3',
        className
      )}
    >
      <div className="flex flex-col gap-3 min-h-0 flex-1">
        <div className="flex items-center justify-between px-0.5">
          <div className="flex items-center gap-1.5">
            <Search className="h-4 w-4 text-primary" />
            <span className="text-[14px] font-medium text-foreground">
              Context Inspector
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Hide context inspector"
                className="rounded p-1 text-secondary-foreground hover:bg-surface-hover hover:text-foreground"
              >
                <PanelRightClose className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {/* Tabbed Selector */}
        <div className="grid grid-cols-3 rounded-lg bg-surface p-1">
          {(['memories', 'sources', 'tools'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={cn(
                'rounded-md py-1 text-[11px] font-medium capitalize transition-colors',
                tab === t
                  ? 'bg-primary-muted text-primary'
                  : 'text-secondary-foreground hover:text-foreground'
              )}
            >
              {t}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto space-y-3 pr-0.5">
          {/* Active Provider Card */}
          <div className="rounded-lg border border-border-subtle bg-surface p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                Active Model
              </span>
              <span className="inline-flex items-center gap-1 font-mono text-[11px] text-primary">
                <span className="h-1.5 w-1.5 rounded-full bg-primary" />
                {provider.status}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-md bg-primary-muted text-primary">
                <Bot className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-medium text-foreground truncate">
                  {activeConv?.model || provider.selectedModel || 'No model selected'}
                </p>
                <p className="font-mono text-[10px] text-muted-foreground">
                  pgvector hybrid RAG
                </p>
              </div>
            </div>
          </div>

          {tab === 'memories' && (
            <div className="rounded-lg border border-border-subtle bg-surface p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                  Workspace Memories
                </span>
                <span className="font-mono text-[11px] text-primary">
                  {memories.length} stored
                </span>
              </div>

              {memories.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  No memories stored yet. Add memories to ground responses.
                </p>
              ) : (
                memories.slice(0, 4).map((m) => (
                  <div
                    key={m.id}
                    className="rounded-md bg-surface-elevated p-2.5 space-y-1 border-l-2 border-primary"
                  >
                    <p className="text-xs leading-snug text-foreground line-clamp-2">
                      {m.content}
                    </p>
                    <div className="flex items-center justify-between font-mono text-[10px] text-muted-foreground">
                      <span className="text-primary uppercase">{m.category}</span>
                      <span>conf: {(m.confidence / 100).toFixed(2)}</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'sources' && (
            <div className="rounded-lg border border-border-subtle bg-surface p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                  {activeCitations.length > 0
                    ? 'Matched Context'
                    : latestAssistant
                      ? 'Latest Turn Context'
                      : 'Indexed Documents'}
                </span>
                <span className="font-mono text-[11px] text-muted-foreground">
                  {activeCitations.length > 0
                    ? `${activeCitations.length} matched`
                    : `${documents.length} docs`}
                </span>
              </div>
              {activeCitations.length > 0 ? (
                <div className="space-y-3">
                  {(
                    [
                      { key: 'memory', label: 'Personal Memories' },
                      { key: 'document', label: 'Document Sources' },
                      { key: 'web', label: 'Web Sources' },
                    ] as const
                  ).map((group) => {
                    const groupItems = activeCitations.filter((c) => c.type === group.key);
                    if (groupItems.length === 0) return null;
                    return (
                      <div key={group.key} className="space-y-1.5">
                        <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                          {group.label} ({groupItems.length})
                        </p>
                        {groupItems.map((cit) => {
                          const safeHref =
                            cit.type === 'web' &&
                            cit.url &&
                            /^https?:\/\//i.test(cit.url)
                              ? cit.url
                              : null;
                          return (
                            <div
                              key={cit.id}
                              className="flex items-start gap-2 rounded-md bg-surface-elevated p-2.5"
                            >
                              {cit.type === 'web' ? (
                                <Globe className="mt-0.5 h-4 w-4 shrink-0 text-info" />
                              ) : cit.type === 'memory' ? (
                                <Bookmark className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                              ) : (
                                <FileText className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                              )}
                              <div className="min-w-0 flex-1 space-y-0.5">
                                <div className="flex items-center justify-between gap-2">
                                  {safeHref ? (
                                    <a
                                      href={safeHref}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 truncate text-xs font-medium text-foreground hover:text-info"
                                    >
                                      <span className="truncate">{cit.title || cit.label}</span>
                                      <ExternalLink className="h-3 w-3 shrink-0 text-muted-foreground" />
                                    </a>
                                  ) : (
                                    <p className="truncate text-xs font-medium text-foreground">
                                      {cit.title || cit.label}
                                    </p>
                                  )}
                                  {typeof cit.confidence === 'number' && cit.confidence > 0 && (
                                    <span className="shrink-0 font-mono text-[10px] text-primary">
                                      {Math.round(cit.confidence * 100)}%
                                    </span>
                                  )}
                                </div>
                                <p className="font-mono text-[10px] text-muted-foreground">
                                  {cit.type === 'web'
                                    ? `${cit.domain || cit.location || 'web'}${cit.source ? ` · ${cit.source}` : ''}`
                                    : `${cit.type}${cit.location ? ` · ${cit.location}` : ''}`}
                                </p>
                                {cit.snippet && (
                                  <p className="line-clamp-2 text-[11px] leading-snug text-secondary-foreground">
                                    {cit.snippet}
                                  </p>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <>
                  {latestAssistant && (
                    <p className="rounded-md bg-surface-elevated px-2.5 py-2 text-[11px] text-muted-foreground">
                      No workspace documents or memories matched the latest prompt.
                    </p>
                  )}
                  {documents.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      Upload documents in Knowledge Base to enable RAG citations.
                    </p>
                  ) : (
                    documents.slice(0, 4).map((doc) => (
                      <div
                        key={doc.id}
                        className="flex items-start gap-2 rounded-md bg-surface-elevated p-2.5"
                      >
                        <FileText className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                        <div className="min-w-0">
                          <p className="truncate text-xs font-medium text-foreground">
                            {doc.filename}
                          </p>
                          <p className="font-mono text-[10px] text-muted-foreground">
                            {doc.vectorCount} chunks · {doc.sizeLabel}
                          </p>
                        </div>
                      </div>
                    ))
                  )}
                </>
              )}
            </div>
          )}

          {tab === 'tools' && (
            <div className="space-y-3">
              <div className="rounded-lg border border-border-subtle bg-surface p-3 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                    Function Calling Tools
                  </span>
                  <button
                    type="button"
                    onClick={() => navigate('/tools')}
                    className="inline-flex items-center gap-1 text-[10px] font-medium text-primary hover:underline"
                  >
                    <Wrench className="h-3 w-3" />
                    <span>Manage</span>
                  </button>
                </div>

                {toolsLoading && workspaceTools.length === 0 ? (
                  <p className="py-2 text-center font-mono text-[11px] text-muted-foreground">
                    Loading workspace tools...
                  </p>
                ) : workspaceTools.length === 0 ? (
                  <p className="py-2 text-center font-mono text-[11px] text-muted-foreground">
                    No workspace tools registered.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {workspaceTools.map((tool) => (
                      <label
                        key={tool.id}
                        htmlFor={`inspector-tool-${tool.id}`}
                        className="flex cursor-pointer items-start gap-2.5 rounded-md bg-surface-elevated p-2.5 transition-colors hover:bg-surface-elevated/80"
                      >
                        <Checkbox
                          id={`inspector-tool-${tool.id}`}
                          checked={tool.enabled}
                          onCheckedChange={(checked) =>
                            void handleToggleTool(tool.id, checked === true)
                          }
                          aria-label={tool.name}
                          className="mt-0.5"
                        />
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex min-w-0 items-center gap-1.5 text-xs font-medium text-foreground">
                              {tool.id === 'get_current_datetime' ? (
                                <Clock className="h-3 w-3 shrink-0 text-primary" />
                              ) : tool.id === 'get_current_location' ? (
                                <Compass className="h-3 w-3 shrink-0 text-primary" />
                              ) : tool.id === 'get_current_weather' ? (
                                <CloudSun className="h-3 w-3 shrink-0 text-primary" />
                              ) : tool.id === 'web_search' ? (
                                <Globe className="h-3 w-3 shrink-0 text-primary" />
                              ) : (
                                <Wrench className="h-3 w-3 shrink-0 text-primary" />
                              )}
                              <span className="truncate">{tool.name}</span>
                            </span>
                            <span
                              className={cn(
                                'font-mono text-[10px]',
                                tool.enabled ? 'text-primary' : 'text-muted-foreground',
                              )}
                            >
                              {tool.enabled ? 'enabled' : 'off'}
                            </span>
                          </div>
                          <p className="font-mono text-[10px] text-muted-foreground">
                            {tool.id}
                            {tool.id === 'web_search' && tool.config?.search_mode
                              ? ` · mode: ${String(tool.config.search_mode)}`
                              : ''}
                          </p>
                          <p className="line-clamp-2 text-[11px] leading-snug text-secondary-foreground">
                            {tool.description}
                          </p>
                        </div>
                      </label>
                    ))}
                  </div>
                )}

                {workspaceTools.some((t) => t.id === 'get_current_location' && t.enabled) && (
                  <div className="flex items-center justify-between gap-2 rounded-md border border-border-subtle bg-background/60 px-2.5 py-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <MapPin className="h-3.5 w-3.5 shrink-0 text-primary" />
                      <span className="truncate font-mono text-[10px] text-secondary-foreground">
                        {clientLocation?.latitude !== undefined
                          ? `GPS: ${clientLocation.latitude}, ${clientLocation.longitude}`
                          : 'IP + timezone fallback'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void detectBrowserLocation()}
                      className="shrink-0 font-mono text-[10px] text-primary hover:underline"
                    >
                      Sync GPS
                    </button>
                  </div>
                )}
              </div>

              <div className="rounded-lg border border-border-subtle bg-surface p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                    GitHub MCP Tools
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => navigate('/integrations/github')}
                      className="inline-flex items-center gap-1 text-[10px] font-medium text-primary hover:underline"
                    >
                      <span>
                        {githubDetail?.integration.connection_status === 'connected'
                          ? `Manage · @${githubDetail.integration.account_identifier}`
                          : 'Connect'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate('/integrations')}
                      className="text-[10px] text-secondary-foreground hover:text-foreground hover:underline"
                    >
                      Integrations
                    </button>
                  </div>
                </div>

                {githubDetail?.integration.connection_status !== 'connected' ? (
                  <p className="text-[11px] text-muted-foreground">
                    Connect GitHub in Integrations to expose repository &amp; issue tools here.
                  </p>
                ) : githubDetail.tools.length === 0 ? (
                  <p className="text-[11px] text-muted-foreground">
                    No GitHub MCP tools discovered yet.
                  </p>
                ) : (
                  <div className="space-y-1.5 max-h-48 overflow-y-auto pr-0.5">
                    {githubDetail.tools.map((tool) => {
                      const blocked =
                        githubDetail.integration.readonly_mode && !tool.is_readonly;
                      return (
                        <label
                          key={tool.id}
                          htmlFor={`inspector-gh-${tool.id}`}
                          className={cn(
                            'flex items-start gap-2 rounded-md bg-surface-elevated p-2',
                            blocked ? 'opacity-50' : 'cursor-pointer hover:bg-surface-elevated/80',
                          )}
                        >
                          <Checkbox
                            id={`inspector-gh-${tool.id}`}
                            checked={tool.enabled}
                            disabled={blocked}
                            onCheckedChange={(checked) =>
                              void toggleGitHubTool(tool.id, checked === true)
                                .then(() =>
                                  toast.success(
                                    `GitHub · ${tool.tool_name} ${checked === true ? 'enabled' : 'disabled'}`,
                                  ),
                                )
                                .catch((err) =>
                                  toast.error(
                                    err instanceof Error ? err.message : 'Unable to toggle GitHub tool',
                                  ),
                                )
                            }
                            aria-label={`GitHub ${tool.tool_name}`}
                            className="mt-0.5"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-1.5">
                              <span className="truncate font-mono text-[11px] font-medium text-foreground">
                                {tool.tool_name}
                              </span>
                              <span className="font-mono text-[9px] text-muted-foreground">
                                {tool.permission}
                              </span>
                            </div>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="rounded-lg border border-border-subtle bg-surface p-3 space-y-2">
                <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                  Active Retrieval Capabilities
                </span>
                <div className="rounded-md bg-surface-elevated p-2.5 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-foreground">
                      pgvector Memory Search
                    </span>
                    <span className="font-mono text-[10px] text-primary">enabled</span>
                  </div>
                  <p className="font-mono text-[10px] text-muted-foreground">
                    Scoping: user + workspace
                  </p>
                </div>
                <div className="rounded-md bg-surface-elevated p-2.5 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-foreground">
                      Knowledge Chunk RAG
                    </span>
                    <span className="font-mono text-[10px] text-primary">enabled</span>
                  </div>
                  <p className="font-mono text-[10px] text-muted-foreground">
                    {documents.length} workspace document(s)
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="mt-2 flex items-center justify-between border-t border-border-subtle px-1 pt-2">
        <button
          type="button"
          onClick={() => navigate('/settings')}
          className="inline-flex items-center gap-1.5 text-[11px] text-secondary-foreground hover:text-foreground transition-colors"
        >
          <Sliders className="h-3.5 w-3.5" />
          <span>Provider Settings</span>
        </button>
        <span className="font-mono text-[10px] text-muted-foreground">Live Context</span>
      </div>
    </aside>
  );
}
