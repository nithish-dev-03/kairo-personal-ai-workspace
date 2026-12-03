import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  History,
  Layers,
  ShieldAlert,
  Trash2,
  Wrench,
} from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { CodeBlock } from '@/components/shared/code-block';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import type {
  BackendWorkflowNode,
  BackendWorkflowRun,
} from '@/services/workflowsApi';
import type { WorkflowNodeKind } from '@/types';

function getSafeExternalUrl(raw?: string | null): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

interface WorkflowInspectorPanelProps {
  selectedNode: BackendWorkflowNode | null;
  availableTools: { id: string; name: string; enabled: boolean }[];
  onUpdateNode: (nodeId: string, patch: Partial<BackendWorkflowNode>) => void;
  onRemoveNode: (nodeId: string) => void;
  activeRun: BackendWorkflowRun | null;
  runs: BackendWorkflowRun[];
  onSelectRun: (run: BackendWorkflowRun) => void;
  isApproving: boolean;
  onApproveRun: (approved: boolean, note: string) => void;
}

const NODE_KINDS: { value: WorkflowNodeKind; label: string }[] = [
  { value: 'trigger', label: 'Trigger' },
  { value: 'memory', label: 'Memory Recall' },
  { value: 'knowledge', label: 'Knowledge RAG' },
  { value: 'tool', label: 'Tool Call' },
  { value: 'agent', label: 'Gemini Agent' },
  { value: 'approval', label: 'Approval Gate' },
  { value: 'output', label: 'Output' },
];

function runStatusTone(status: string) {
  if (status === 'completed') return 'text-success border-success/40 bg-success/10';
  if (status === 'waiting_approval') return 'text-warning border-warning/40 bg-warning/10';
  if (status === 'failed' || status === 'rejected') {
    return 'text-destructive border-destructive/40 bg-destructive/10';
  }
  return 'text-primary border-primary/40 bg-primary/10';
}

export function WorkflowInspectorPanel({
  selectedNode,
  availableTools,
  onUpdateNode,
  onRemoveNode,
  activeRun,
  runs,
  onSelectRun,
  isApproving,
  onApproveRun,
}: WorkflowInspectorPanelProps) {
  const [approvalNote, setApprovalNote] = useState('');
  const [copiedOutput, setCopiedOutput] = useState(false);
  const [tab, setTab] = useState<'run' | 'node'>('run');

  useEffect(() => {
    if (selectedNode) {
      setTab('node');
    } else {
      setTab('run');
    }
  }, [selectedNode]);

  useEffect(() => {
    if (activeRun) {
      setTab('run');
    }
  }, [activeRun]);

  const effectiveTab = selectedNode ? tab : 'run';
  const selectedNodeState =
    selectedNode && activeRun ? activeRun.node_states[selectedNode.id] : undefined;

  return (
    <Card className="flex flex-col gap-3 bg-surface p-4">
      <div className="flex items-center justify-between border-b border-border pb-2.5">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setTab('run')}
            className={cn(
              'rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
              effectiveTab === 'run'
                ? 'bg-primary text-primary-foreground'
                : 'text-secondary-foreground hover:bg-surface-elevated',
            )}
          >
            Run Output & Logs
          </button>
          <button
            type="button"
            disabled={!selectedNode}
            onClick={() => setTab('node')}
            className={cn(
              'rounded-md px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-40',
              effectiveTab === 'node'
                ? 'bg-primary text-primary-foreground'
                : 'text-secondary-foreground hover:bg-surface-elevated',
            )}
          >
            Node Config {selectedNode ? `(${selectedNode.kind})` : ''}
          </button>
        </div>

        {activeRun && (
          <Badge variant="elevated" className={cn('font-mono text-[10px]', runStatusTone(activeRun.status))}>
            {activeRun.status.replace('_', ' ')} · {activeRun.duration_ms}ms
          </Badge>
        )}
      </div>

      {effectiveTab === 'node' && selectedNode ? (
        <div className="grid gap-3 md:grid-cols-2">
          <div className="space-y-2.5">
            <div>
              <label className="mb-1 block font-mono text-[10px] uppercase text-muted-foreground">
                Title
              </label>
              <input
                type="text"
                aria-label="Node title"
                value={selectedNode.title}
                onChange={(e) => onUpdateNode(selectedNode.id, { title: e.target.value })}
                className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground focus:border-primary focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block font-mono text-[10px] uppercase text-muted-foreground">
                Subtitle
              </label>
              <input
                type="text"
                aria-label="Node subtitle"
                value={selectedNode.subtitle}
                onChange={(e) => onUpdateNode(selectedNode.id, { subtitle: e.target.value })}
                className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground focus:border-primary focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block font-mono text-[10px] uppercase text-muted-foreground">
                Node Type
              </label>
              <select
                aria-label="Node type"
                value={selectedNode.kind}
                onChange={(e) =>
                  onUpdateNode(selectedNode.id, {
                    kind: e.target.value as WorkflowNodeKind,
                  })
                }
                className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground focus:border-primary focus:outline-none"
              >
                {NODE_KINDS.map((k) => (
                  <option key={k.value} value={k.value}>
                    {k.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-2.5">
            {(selectedNode.kind === 'memory' || selectedNode.kind === 'knowledge') && (
              <div>
                <label className="mb-1 block font-mono text-[10px] uppercase text-muted-foreground">
                  Top-K Results Limit
                </label>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={Number(selectedNode.config.limit ?? 4)}
                  onChange={(e) =>
                    onUpdateNode(selectedNode.id, {
                      config: { ...selectedNode.config, limit: Number(e.target.value) || 4 },
                    })
                  }
                  className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground focus:border-primary focus:outline-none"
                />
              </div>
            )}

            {selectedNode.kind === 'tool' && (
              <>
                <div>
                  <label className="mb-1 block font-mono text-[10px] uppercase text-muted-foreground">
                    Workspace Tool
                  </label>
                  <select
                    aria-label="Workspace tool"
                    value={String(selectedNode.config.tool_id ?? 'web_search')}
                    onChange={(e) =>
                      onUpdateNode(selectedNode.id, {
                        config: { ...selectedNode.config, tool_id: e.target.value },
                      })
                    }
                    className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground focus:border-primary focus:outline-none"
                  >
                    {availableTools.map((tool) => (
                      <option key={tool.id} value={tool.id}>
                        {tool.name} {tool.enabled ? '' : '(disabled)'}
                      </option>
                    ))}
                    {availableTools.length === 0 && (
                      <>
                        <option value="web_search">Web Search</option>
                        <option value="get_current_location">Location Getter</option>
                        <option value="get_current_weather">Weather Checker</option>
                      </>
                    )}
                  </select>
                </div>

                {String(selectedNode.config.tool_id ?? 'web_search') === 'web_search' && (
                  <div>
                    <label className="mb-1 block font-mono text-[10px] uppercase text-muted-foreground">
                      Query Override (optional)
                    </label>
                    <input
                      type="text"
                      placeholder="Defaults to workflow prompt"
                      value={String(
                        (selectedNode.config.tool_args as Record<string, unknown> | undefined)
                          ?.query ?? '',
                      )}
                      onChange={(e) =>
                        onUpdateNode(selectedNode.id, {
                          config: {
                            ...selectedNode.config,
                            tool_args: {
                              ...((selectedNode.config.tool_args as Record<string, unknown>) ?? {}),
                              query: e.target.value,
                            },
                          },
                        })
                      }
                      className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground focus:border-primary focus:outline-none"
                    />
                  </div>
                )}
              </>
            )}

            {selectedNode.kind === 'agent' && (
              <div>
                <label className="mb-1 block font-mono text-[10px] uppercase text-muted-foreground">
                  Agent System Instruction
                </label>
                <textarea
                  rows={3}
                  aria-label="Agent instruction"
                  value={String(selectedNode.config.prompt ?? '')}
                  onChange={(e) =>
                    onUpdateNode(selectedNode.id, {
                      config: { ...selectedNode.config, prompt: e.target.value },
                    })
                  }
                  className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground focus:border-primary focus:outline-none"
                />
              </div>
            )}

            {selectedNode.kind === 'approval' && (
              <div>
                <label className="mb-1 block font-mono text-[10px] uppercase text-muted-foreground">
                  Reviewer Prompt
                </label>
                <textarea
                  rows={3}
                  value={String(selectedNode.config.approval_prompt ?? '')}
                  onChange={(e) =>
                    onUpdateNode(selectedNode.id, {
                      config: { ...selectedNode.config, approval_prompt: e.target.value },
                    })
                  }
                  className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground focus:border-primary focus:outline-none"
                />
              </div>
            )}

            {selectedNode.kind === 'output' && (
              <label className="flex items-center gap-2 pt-2 text-xs text-secondary-foreground">
                <input
                  type="checkbox"
                  checked={Boolean(selectedNode.config.notify)}
                  onChange={(e) =>
                    onUpdateNode(selectedNode.id, {
                      config: { ...selectedNode.config, notify: e.target.checked },
                    })
                  }
                />
                <span>Send workspace notification when deliverable completes</span>
              </label>
            )}

            {selectedNodeState?.output && (
              <div className="rounded-lg border border-border-subtle bg-sidebar p-2">
                <p className="mb-1 font-mono text-[10px] uppercase text-muted-foreground">
                  Last Node Output
                </p>
                <p className="max-h-24 overflow-y-auto whitespace-pre-wrap text-[11px] text-secondary-foreground">
                  {selectedNodeState.output}
                </p>
              </div>
            )}

            <div className="flex justify-end pt-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onRemoveNode(selectedNode.id)}
                className="text-destructive hover:bg-destructive/10"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Remove Node</span>
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {activeRun?.status === 'waiting_approval' && (
            <div className="rounded-xl border border-warning/50 bg-warning/10 p-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-warning">
                    <ShieldAlert className="h-4 w-4" />
                    <span>Paused at Human Approval Gate</span>
                  </div>
                  <p className="text-xs text-secondary-foreground">
                    {(activeRun.pending_node_id &&
                      activeRun.node_states[activeRun.pending_node_id]?.output) ||
                      'Review the generated draft below before approving downstream execution.'}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    placeholder="Optional reviewer note..."
                    value={approvalNote}
                    onChange={(e) => setApprovalNote(e.target.value)}
                    className="h-8 rounded-lg border border-border bg-background px-2.5 text-xs text-foreground focus:border-primary focus:outline-none"
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={isApproving}
                    onClick={() => onApproveRun(false, approvalNote)}
                    className="text-destructive border-destructive/40"
                  >
                    Reject
                  </Button>
                  <Button
                    size="sm"
                    disabled={isApproving}
                    onClick={() => onApproveRun(true, approvalNote)}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>{isApproving ? 'Resuming...' : 'Approve & Resume'}</span>
                  </Button>
                </div>
              </div>
            </div>
          )}

          {!activeRun ? (
            <div className="rounded-lg border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
              Enter a prompt above and click <span className="font-medium text-foreground">Run Workflow</span> to execute the pipeline across your workspace memories, tools, and Gemini.
            </div>
          ) : (
            <div className="grid gap-4 lg:grid-cols-3">
              <div className="space-y-3 lg:col-span-2">
                <div className="rounded-xl border border-border-subtle bg-sidebar p-4">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-2">
                    <div className="min-w-0 space-y-0.5">
                      <span className="block font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                        Synthesized Output ({activeRun.model || 'default'})
                      </span>
                      <p className="truncate text-xs text-secondary-foreground">
                        Prompt: <span className="text-foreground">{activeRun.input_text}</span>
                      </p>
                    </div>
                    {activeRun.output_text && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-7 px-2 text-[11px] text-secondary-foreground hover:text-foreground"
                        onClick={() => {
                          void navigator.clipboard?.writeText(activeRun.output_text);
                          setCopiedOutput(true);
                          window.setTimeout(() => setCopiedOutput(false), 1800);
                        }}
                      >
                        {copiedOutput ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-success" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            <span>Copy</span>
                          </>
                        )}
                      </Button>
                    )}
                  </div>

                  <div className="max-h-[420px] min-h-[140px] overflow-y-auto pr-1">
                    {activeRun.output_text ? (
                      <div className="prose prose-invert prose-sm max-w-none text-foreground prose-headings:mt-3 prose-headings:mb-1.5 prose-headings:text-foreground prose-strong:text-primary prose-code:font-mono prose-code:text-primary prose-p:my-2 prose-p:leading-relaxed prose-ul:my-2 prose-ol:my-2 prose-li:my-0.5 prose-li:leading-relaxed prose-hr:my-3 prose-hr:border-border-subtle">
                        <ReactMarkdown
                          remarkPlugins={[remarkGfm]}
                          components={{
                            code({ className, children, ...props }) {
                              const match = /language-(\w+)/.exec(className || '');
                              const codeText = String(children).replace(/\n$/, '');
                              if (match) {
                                return (
                                  <CodeBlock
                                    code={codeText}
                                    language={match[1]}
                                    className="my-3 not-prose"
                                  />
                                );
                              }
                              return (
                                <code
                                  className="rounded bg-surface-elevated px-1.5 py-0.5 font-mono text-xs text-primary"
                                  {...props}
                                >
                                  {children}
                                </code>
                              );
                            },
                          }}
                        >
                          {activeRun.output_text}
                        </ReactMarkdown>
                      </div>
                    ) : (
                      <p className="text-xs text-muted-foreground">No output produced yet.</p>
                    )}
                  </div>
                </div>

                {(activeRun.tool_calls.length > 0 || activeRun.citations.length > 0) && (
                  <div className="flex flex-wrap gap-1.5">
                    {activeRun.tool_calls.map((tc) => (
                      <Badge key={tc.id} variant="elevated" className="gap-1 font-mono text-[10px]">
                        <Wrench className="h-3 w-3 text-primary" />
                        <span>{tc.tool_name}</span>
                        <span className="text-muted-foreground">{tc.duration_ms}ms</span>
                      </Badge>
                    ))}
                    {activeRun.citations.map((cit) => {
                      const safeHref = getSafeExternalUrl(cit.url);
                      return safeHref ? (
                        <a
                          key={cit.id}
                          href={safeHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-md border border-border bg-surface-elevated px-2 py-0.5 text-[10px] text-primary hover:underline"
                        >
                          <ExternalLink className="h-2.5 w-2.5" />
                          <span>{cit.title || cit.label}</span>
                        </a>
                      ) : (
                        <Badge key={cit.id} variant="secondary" className="gap-1 text-[10px]">
                          <Layers className="h-2.5 w-2.5" />
                          <span>{cit.title || cit.label}</span>
                        </Badge>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <div className="rounded-lg border border-border-subtle bg-sidebar p-3">
                  <p className="mb-2 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                    Execution Logs ({activeRun.logs.length})
                  </p>
                  <div className="max-h-44 space-y-1.5 overflow-y-auto">
                    {activeRun.logs.map((log) => (
                      <div key={log.id} className="flex items-start gap-1.5 text-[11px]">
                        {log.level === 'error' ? (
                          <AlertCircle className="mt-0.5 h-3 w-3 shrink-0 text-destructive" />
                        ) : (
                          <Clock className="mt-0.5 h-3 w-3 shrink-0 text-primary" />
                        )}
                        <div className="min-w-0">
                          <span className="font-mono font-semibold text-foreground">
                            {log.node_code}:{' '}
                          </span>
                          <span className="text-secondary-foreground">{log.message}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {runs.length > 1 && (
                  <div className="rounded-lg border border-border-subtle bg-sidebar p-2.5">
                    <p className="mb-1.5 flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                      <History className="h-3 w-3" />
                      <span>Recent Runs</span>
                    </p>
                    <div className="max-h-24 space-y-1 overflow-y-auto">
                      {runs.map((r) => (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => onSelectRun(r)}
                          className={cn(
                            'flex w-full items-center justify-between rounded px-2 py-1 text-left text-[11px] transition-colors',
                            r.id === activeRun.id
                              ? 'bg-primary/15 text-primary'
                              : 'text-secondary-foreground hover:bg-surface-elevated',
                          )}
                        >
                          <span className="truncate">{r.input_text}</span>
                          <span className="ml-2 shrink-0 font-mono text-[9px]">
                            {r.status}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
