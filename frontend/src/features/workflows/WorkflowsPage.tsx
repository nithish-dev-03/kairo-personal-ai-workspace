import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  addEdge,
  applyEdgeChanges,
  applyNodeChanges,
  Background,
  Controls,
  MiniMap,
  ReactFlow,
  type Connection,
  type Edge,
  type EdgeChange,
  type Node,
  type NodeChange,
  type NodeTypes,
  type ReactFlowInstance,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
  GitBranch,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Save,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/common/page-header';
import { StatusBadge } from '@/components/common/status-badge';
import { PageContainer } from '@/components/layout/page-container';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton, SkeletonCard } from '@/components/ui/loading';
import { cn } from '@/lib/utils';
import {
  approveWorkflowRun,
  createWorkflow,
  deleteWorkflow,
  fetchWorkflowRuns,
  fetchWorkflows,
  runWorkflow,
  updateWorkflow,
  type BackendWorkflow,
  type BackendWorkflowNode,
  type BackendWorkflowRun,
} from '@/services/workflowsApi';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';
import type { AgentStatus, WorkflowNodeData, WorkflowNodeKind } from '@/types';
import { KairoWorkflowNode } from './KairoWorkflowNode';
import { WorkflowInspectorPanel } from './WorkflowInspectorPanel';

const nodeTypes: NodeTypes = {
  kairoNode: KairoWorkflowNode,
};

const PALETTE_PRESETS: {
  kind: WorkflowNodeKind;
  label: string;
  title: string;
  subtitle: string;
  config: Record<string, unknown>;
}[] = [
  {
    kind: 'memory',
    label: '+ Memory',
    title: 'Memory Search',
    subtitle: 'Recall workspace facts',
    config: { limit: 4 },
  },
  {
    kind: 'knowledge',
    label: '+ Knowledge',
    title: 'Knowledge RAG',
    subtitle: 'Hybrid document search',
    config: { limit: 4 },
  },
  {
    kind: 'tool',
    label: '+ Tool',
    title: 'Web Search',
    subtitle: 'Workspace tool execution',
    config: { tool_id: 'web_search', max_results: 4 },
  },
  {
    kind: 'agent',
    label: '+ Agent',
    title: 'Gemini Agent',
    subtitle: 'Synthesize upstream context',
    config: {
      prompt: 'Synthesize a concise, accurate response from upstream outputs.',
    },
  },
  {
    kind: 'approval',
    label: '+ Approval',
    title: 'Human Review Gate',
    subtitle: 'Pause for confirmation',
    config: {
      approval_prompt: 'Review generated output before continuing.',
    },
  },
  {
    kind: 'output',
    label: '+ Output',
    title: 'Deliverable',
    subtitle: 'Finalize output & citations',
    config: { notify: true },
  },
];

function toNodeStatus(status?: string): AgentStatus {
  if (
    status === 'running' ||
    status === 'completed' ||
    status === 'waiting_approval' ||
    status === 'error'
  ) {
    return status;
  }
  return 'idle';
}

export function WorkflowsPage() {
  const provider = useWorkspaceStore((s) => s.provider);
  const availableModels = useWorkspaceStore((s) => s.availableModels);
  const workflowModel = useWorkspaceStore((s) => s.getSectionModel('workflows'));
  const setSectionModel = useWorkspaceStore((s) => s.setSectionModel);
  const workspaceTools = useWorkspaceStore((s) => s.workspaceTools);
  const loadTools = useWorkspaceStore((s) => s.loadTools);

  const [workflows, setWorkflows] = useState<BackendWorkflow[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<BackendWorkflow | null>(null);
  const [isDirty, setIsDirty] = useState(false);

  const [runs, setRuns] = useState<BackendWorkflowRun[]>([]);
  const [activeRun, setActiveRun] = useState<BackendWorkflowRun | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  const [promptInput, setPromptInput] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [isApproving, setIsApproving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const [rfNodes, setRfNodes] = useState<Node[]>([]);
  const [rfEdges, setRfEdges] = useState<Edge[]>([]);
  const [rfInstance, setRfInstance] = useState<ReactFlowInstance | null>(null);
  const lastFitWorkflowRef = useRef<string | null>(null);

  const loadRunsForWorkflow = useCallback(async (workflowId: string) => {
    try {
      const history = await fetchWorkflowRuns(workflowId);
      setRuns(history);
      setActiveRun(history[0] ?? null);
    } catch {
      setRuns([]);
      setActiveRun(null);
    }
  }, []);

  const selectWorkflow = useCallback(
    (wf: BackendWorkflow) => {
      setSelectedId(wf.id);
      setDraft(structuredClone(wf));
      setIsDirty(false);
      setSelectedNodeId(null);
      setConfirmDelete(false);
      void loadRunsForWorkflow(wf.id);
    },
    [loadRunsForWorkflow],
  );

  const loadInitialWorkflows = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const [items] = await Promise.all([fetchWorkflows(), loadTools().catch(() => undefined)]);
      setWorkflows(items);
      if (items[0]) {
        selectWorkflow(items[0]);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load workflows';
      setLoadError(msg);
      toast.error(msg);
    } finally {
      setIsLoading(false);
    }
  }, [loadTools, selectWorkflow]);

  useEffect(() => {
    void loadInitialWorkflows();
  }, [loadInitialWorkflows]);

  const effectiveModel = draft?.model || workflowModel || availableModels[0]?.id || '';

  useEffect(() => {
    if (!draft) {
      setRfNodes([]);
      setRfEdges([]);
      return;
    }

    setRfNodes((prev) => {
      const prevById = new Map(prev.map((n) => [n.id, n]));
      return draft.nodes.map((node) => {
        const prevNode = prevById.get(node.id);
        const state = activeRun?.node_states[node.id];
        const status = toNodeStatus(state?.status);
        const data: WorkflowNodeData = {
          id: node.id,
          kind: node.kind,
          title: node.title,
          subtitle: node.subtitle,
          status,
          model: node.kind === 'agent' ? effectiveModel : undefined,
          footerLabel: state ? 'State' : undefined,
          footerValue: state
            ? state.duration_ms
              ? `${state.status} · ${state.duration_ms}ms`
              : state.status
            : undefined,
          config: node.config,
        };
        return {
          id: node.id,
          type: 'kairoNode',
          position: node.position,
          selected: node.id === selectedNodeId,
          measured: prevNode?.measured,
          data: data as unknown as Record<string, unknown>,
        };
      });
    });

    setRfEdges(
      draft.edges.map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        animated: activeRun?.status === 'running' || e.animated,
        style: { stroke: '#38BDF8', strokeWidth: 2 },
      })),
    );
  }, [activeRun, draft, effectiveModel, selectedNodeId]);

  useEffect(() => {
    if (!rfInstance || !draft || rfNodes.length === 0) return;
    if (lastFitWorkflowRef.current !== draft.id) {
      const allMeasured = rfNodes.every((n) => Boolean(n.measured?.width));
      if (allMeasured || rfNodes.length > 0) {
        const timer = window.requestAnimationFrame(() => {
          void rfInstance.fitView({ padding: 0.2, duration: 150 });
        });
        if (allMeasured) {
          lastFitWorkflowRef.current = draft.id;
        }
        return () => window.cancelAnimationFrame(timer);
      }
    }
  }, [draft, rfInstance, rfNodes]);

  const selectedNode = useMemo(
    () => draft?.nodes.find((n) => n.id === selectedNodeId) ?? null,
    [draft, selectedNodeId],
  );

  const onNodesChange = useCallback((changes: NodeChange<Node>[]) => {
    setRfNodes((prev) => applyNodeChanges(changes, prev));

    const hasStructuralOrDrop = changes.some(
      (c) => (c.type === 'position' && !c.dragging) || c.type === 'remove',
    );
    if (!hasStructuralOrDrop) {
      return;
    }

    setDraft((prev) => {
      if (!prev) return prev;
      const removedIds = new Set(
        changes.filter((c) => c.type === 'remove').map((c) => c.id),
      );
      const posUpdates = new Map(
        changes
          .filter(
            (c): c is Extract<NodeChange<Node>, { type: 'position' }> =>
              c.type === 'position' && Boolean(c.position),
          )
          .map((c) => [c.id, c.position!]),
      );

      const nextNodes = prev.nodes
        .filter((n) => !removedIds.has(n.id))
        .map((n) => {
          const updatedPos = posUpdates.get(n.id);
          return updatedPos
            ? {
                ...n,
                position: {
                  x: Math.round(updatedPos.x),
                  y: Math.round(updatedPos.y),
                },
              }
            : n;
        });

      const nextEdges =
        removedIds.size > 0
          ? prev.edges.filter(
              (e) => !removedIds.has(e.source) && !removedIds.has(e.target),
            )
          : prev.edges;

      setIsDirty(true);
      return { ...prev, nodes: nextNodes, edges: nextEdges };
    });
  }, []);

  const onEdgesChange = useCallback((changes: EdgeChange<Edge>[]) => {
    setRfEdges((prev) => applyEdgeChanges(changes, prev));
    if (!changes.some((c) => c.type === 'remove')) {
      return;
    }
    setDraft((prev) => {
      if (!prev) return prev;
      const removedIds = new Set(
        changes.filter((c) => c.type === 'remove').map((c) => c.id),
      );
      setIsDirty(true);
      return {
        ...prev,
        edges: prev.edges.filter((e) => !removedIds.has(e.id)),
      };
    });
  }, []);

  const onConnect = useCallback((connection: Connection) => {
    if (!connection.source || !connection.target) return;
    setDraft((prev) => {
      if (!prev) return prev;
      const nextEdges = addEdge(
        {
          id: `e-${Date.now()}`,
          source: connection.source,
          target: connection.target,
          animated: true,
        },
        prev.edges.map((e) => ({ ...e })),
      );
      setIsDirty(true);
      return {
        ...prev,
        edges: nextEdges.map((e) => ({
          id: e.id,
          source: e.source,
          target: e.target,
          animated: Boolean(e.animated ?? true),
        })),
      };
    });
  }, []);

  const handleUpdateNode = (nodeId: string, patch: Partial<BackendWorkflowNode>) => {
    setDraft((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        nodes: prev.nodes.map((n) => (n.id === nodeId ? { ...n, ...patch } : n)),
      };
    });
    setIsDirty(true);
  };

  const handleRemoveNode = (nodeId: string) => {
    setDraft((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        nodes: prev.nodes.filter((n) => n.id !== nodeId),
        edges: prev.edges.filter((e) => e.source !== nodeId && e.target !== nodeId),
      };
    });
    if (selectedNodeId === nodeId) {
      setSelectedNodeId(null);
    }
    setIsDirty(true);
  };

  const handleAddPaletteNode = (preset: (typeof PALETTE_PRESETS)[number]) => {
    if (!draft) return;
    const maxX = draft.nodes.reduce((acc, n) => Math.max(acc, n.position.x), 40);
    const id = `n-${preset.kind}-${Date.now().toString(36).slice(-4)}`;
    const newNode: BackendWorkflowNode = {
      id,
      kind: preset.kind,
      title: preset.title,
      subtitle: preset.subtitle,
      position: { x: maxX + 260, y: 140 },
      config: { ...preset.config },
    };
    const sourceNode =
      draft.nodes.find((n) => n.id === selectedNodeId) ??
      [...draft.nodes].reverse().find((n) => n.kind !== 'output');

    const newEdges = sourceNode
      ? [
          ...draft.edges,
          { id: `e-${Date.now().toString(36)}`, source: sourceNode.id, target: id, animated: true },
        ]
      : draft.edges;

    setDraft({
      ...draft,
      nodes: [...draft.nodes, newNode],
      edges: newEdges,
    });
    setSelectedNodeId(id);
    setIsDirty(true);
  };

  const handleSave = async (): Promise<BackendWorkflow | null> => {
    if (!draft) return null;
    setIsSaving(true);
    try {
      const livePositions = new Map(rfNodes.map((n) => [n.id, n.position]));
      const nodesToSave = draft.nodes.map((n) => {
        const live = livePositions.get(n.id);
        return live
          ? {
              ...n,
              position: { x: Math.round(live.x), y: Math.round(live.y) },
            }
          : n;
      });
      const saved = await updateWorkflow(draft.id, {
        name: draft.name,
        description: draft.description,
        model: draft.model,
        nodes: nodesToSave,
        edges: draft.edges,
        enabled: draft.enabled,
      });
      setWorkflows((prev) => prev.map((w) => (w.id === saved.id ? saved : w)));
      setDraft(structuredClone(saved));
      setIsDirty(false);
      toast.success('Workflow saved');
      return saved;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save workflow');
      return null;
    } finally {
      setIsSaving(false);
    }
  };

  const handleCreateNew = async () => {
    try {
      const created = await createWorkflow({
        name: `Custom Workflow ${workflows.length + 1}`,
        description: 'Custom multi-step Kairo pipeline.',
        model: workflowModel || '',
        nodes: [
          {
            id: 'n-trigger',
            kind: 'trigger',
            title: 'Prompt Trigger',
            subtitle: 'Starts workflow run',
            position: { x: 40, y: 140 },
            config: {},
          },
          {
            id: 'n-agent',
            kind: 'agent',
            title: 'Gemini Synthesizer',
            subtitle: 'Process workflow prompt',
            position: { x: 340, y: 140 },
            config: { prompt: 'Answer the prompt clearly and accurately.' },
          },
          {
            id: 'n-output',
            kind: 'output',
            title: 'Output Deliverable',
            subtitle: 'Final persisted response',
            position: { x: 640, y: 140 },
            config: { notify: true },
          },
        ],
        edges: [
          { id: 'e1', source: 'n-trigger', target: 'n-agent', animated: true },
          { id: 'e2', source: 'n-agent', target: 'n-output', animated: true },
        ],
        enabled: true,
      });
      setWorkflows((prev) => [created, ...prev]);
      selectWorkflow(created);
      toast.success('Created new workflow');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create workflow');
    }
  };

  const handleDelete = async () => {
    if (!draft) return;
    try {
      await deleteWorkflow(draft.id);
      const remaining = workflows.filter((w) => w.id !== draft.id);
      setWorkflows(remaining);
      setConfirmDelete(false);
      if (remaining[0]) {
        selectWorkflow(remaining[0]);
      } else {
        setSelectedId(null);
        setDraft(null);
        setRuns([]);
        setActiveRun(null);
      }
      toast.success('Workflow deleted');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete workflow');
    }
  };

  const handleRun = async () => {
    if (!draft) return;
    const trimmedPrompt = promptInput.trim();
    if (!trimmedPrompt) {
      toast.error('Enter a workflow prompt before running.');
      return;
    }

    let targetWorkflow = draft;
    if (isDirty) {
      const saved = await handleSave();
      if (!saved) return;
      targetWorkflow = saved;
    }

    setIsRunning(true);
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const run = await runWorkflow(targetWorkflow.id, {
        input_text: trimmedPrompt,
        model: effectiveModel,
        client_timezone: tz,
      });
      setActiveRun(run);
      setRuns((prev) => [run, ...prev.filter((r) => r.id !== run.id)]);
      setWorkflows((prev) =>
        prev.map((w) =>
          w.id === targetWorkflow.id
            ? { ...w, last_run_status: run.status, last_run_at: run.started_at }
            : w,
        ),
      );
      if (run.status === 'waiting_approval') {
        toast.info('Workflow paused at human approval gate.');
      } else if (run.status === 'failed') {
        toast.error('Workflow run failed. Check execution logs.');
      } else {
        toast.success('Workflow run completed');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Workflow execution failed');
    } finally {
      setIsRunning(false);
    }
  };

  const handleApproveRun = async (approved: boolean, note: string) => {
    if (!draft || !activeRun) return;
    setIsApproving(true);
    try {
      const updated = await approveWorkflowRun(draft.id, activeRun.id, {
        approved,
        note,
      });
      setActiveRun(updated);
      setRuns((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      setWorkflows((prev) =>
        prev.map((w) =>
          w.id === draft.id ? { ...w, last_run_status: updated.status } : w,
        ),
      );
      toast.success(approved ? 'Approved & completed workflow' : 'Workflow run rejected');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Approval action failed');
    } finally {
      setIsApproving(false);
    }
  };

  return (
    <PageContainer>
      <PageHeader
        eyebrow="Workflows & Agents Engine"
        eyebrowIcon={<GitBranch className="h-3.5 w-3.5" />}
        title="Workflows & Agents"
        description="Build, save, and execute multi-step pipelines over your workspace memories, documents, tools, and Gemini models."
        actions={
          <>
            {availableModels.length > 0 && (
              <select
                aria-label="Workflow model"
                value={effectiveModel}
                onChange={(e) => {
                  setSectionModel('workflows', e.target.value);
                  if (draft) {
                    setDraft({ ...draft, model: e.target.value });
                    setIsDirty(true);
                  }
                }}
                className="h-8 rounded-lg border border-border bg-surface px-2.5 font-mono text-[11px] text-foreground focus:border-primary focus:outline-none"
              >
                {availableModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            )}
            <StatusBadge
              label={provider.status === 'connected' ? 'Pipeline Ready' : 'Provider Needed'}
              tone={provider.status === 'connected' ? 'success' : 'warning'}
            />
            <Button size="sm" variant="outline" onClick={() => void handleCreateNew()}>
              <Plus className="h-4 w-4" />
              <span>New Workflow</span>
            </Button>
          </>
        }
      />

      {isLoading ? (
        <div className="space-y-4">
          <SkeletonCard lines={3} />
          <Card className="bg-sidebar p-3">
            <Skeleton className="h-[320px] w-full rounded-lg sm:h-[380px] lg:h-[460px]" />
          </Card>
        </div>
      ) : loadError && workflows.length === 0 ? (
        <Card className="flex flex-col items-center justify-center gap-3 border-destructive/40 bg-destructive/5 p-8 text-center">
          <p className="text-sm font-medium text-destructive">Unable to load workflows</p>
          <p className="text-xs text-secondary-foreground">{loadError}</p>
          <Button size="sm" variant="outline" onClick={() => void loadInitialWorkflows()}>
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Retry</span>
          </Button>
        </Card>
      ) : !draft ? (
        <Card className="flex flex-col items-center justify-center gap-3 bg-surface p-10 text-center">
          <p className="text-sm font-medium text-foreground">No workflows yet</p>
          <p className="text-xs text-muted-foreground">
            Create a workflow pipeline to combine memory recall, web/tool calls, and Gemini synthesis.
          </p>
          <Button size="sm" onClick={() => void handleCreateNew()}>
            <Plus className="h-4 w-4" />
            <span>Create Workflow</span>
          </Button>
        </Card>
      ) : (
        <div className="space-y-4">
          {/* Workflow Selector & Metadata Controls */}
          <Card className="space-y-3 bg-surface p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {workflows.map((wf) => (
                  <button
                    key={wf.id}
                    type="button"
                    onClick={() => selectWorkflow(wf)}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors',
                      wf.id === selectedId
                        ? 'border-primary bg-primary/15 text-primary'
                        : 'border-border bg-surface-elevated text-secondary-foreground hover:text-foreground',
                    )}
                  >
                    <span>{wf.name}</span>
                    {wf.last_run_status && (
                      <Badge variant="elevated" className="px-1 py-0 font-mono text-[9px]">
                        {wf.last_run_status}
                      </Badge>
                    )}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <label className="flex items-center gap-1.5 text-xs text-secondary-foreground">
                  <input
                    type="checkbox"
                    checked={draft.enabled}
                    onChange={(e) => {
                      setDraft({ ...draft, enabled: e.target.checked });
                      setIsDirty(true);
                    }}
                  />
                  <span>Enabled</span>
                </label>

                <Button
                  size="sm"
                  variant={isDirty ? 'default' : 'outline'}
                  disabled={isSaving || !isDirty}
                  onClick={() => void handleSave()}
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>{isSaving ? 'Saving...' : isDirty ? 'Save Changes' : 'Saved'}</span>
                </Button>

                {confirmDelete ? (
                  <div className="flex items-center gap-1">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void handleDelete()}
                      className="border-destructive/50 text-destructive"
                    >
                      Confirm Delete
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setConfirmDelete(false)}
                    >
                      Cancel
                    </Button>
                  </div>
                ) : (
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label="Delete workflow"
                    onClick={() => setConfirmDelete(true)}
                    className="text-muted-foreground hover:text-destructive"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                )}
              </div>
            </div>

            <div className="grid gap-2 md:grid-cols-3">
              <input
                type="text"
                aria-label="Workflow name"
                value={draft.name}
                onChange={(e) => {
                  setDraft({ ...draft, name: e.target.value });
                  setIsDirty(true);
                }}
                className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs font-medium text-foreground focus:border-primary focus:outline-none"
              />
              <input
                type="text"
                aria-label="Workflow description"
                placeholder="Workflow description..."
                value={draft.description}
                onChange={(e) => {
                  setDraft({ ...draft, description: e.target.value });
                  setIsDirty(true);
                }}
                className="md:col-span-2 rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-secondary-foreground focus:border-primary focus:outline-none"
              />
            </div>

            {/* Run Trigger Input Bar */}
            <div className="flex flex-wrap items-center gap-2 border-t border-border pt-2.5">
              <input
                type="text"
                aria-label="Workflow input prompt"
                placeholder="Enter prompt to execute this workflow (e.g., Summarize my FastAPI preferences and latest tips)..."
                value={promptInput}
                onChange={(e) => setPromptInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void handleRun();
                  }
                }}
                className="min-w-0 w-full flex-1 rounded-lg border border-border bg-background px-3 py-1.5 text-xs text-foreground focus:border-primary focus:outline-none sm:w-auto"
              />
              <Button
                size="sm"
                disabled={isRunning || !draft.enabled}
                onClick={() => void handleRun()}
              >
                {isRunning ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Play className="h-4 w-4" />
                )}
                <span>{isRunning ? 'Running...' : 'Run Workflow'}</span>
              </Button>
            </div>
          </Card>

          {/* Interactive DAG Canvas */}
          <Card className="bg-sidebar p-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                  Add Node:
                </span>
                {PALETTE_PRESETS.map((preset) => (
                  <Button
                    key={preset.kind}
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 px-2 text-[11px]"
                    onClick={() => handleAddPaletteNode(preset)}
                  >
                    {preset.label}
                  </Button>
                ))}
              </div>
              <span className="font-mono text-[10px] text-muted-foreground">
                Click any node to configure · Drag handles to connect edges
              </span>
            </div>

            <div className="relative h-[320px] w-full overflow-hidden rounded-lg border border-border-subtle sm:h-[380px] lg:h-[460px]">
              <ReactFlow
                key={draft.id}
                className="h-full w-full"
                nodes={rfNodes}
                edges={rfEdges}
                nodeTypes={nodeTypes}
                onInit={setRfInstance}
                onNodesChange={onNodesChange}
                onEdgesChange={onEdgesChange}
                onConnect={onConnect}
                onNodeClick={(_event, node) => setSelectedNodeId(node.id)}
                onPaneClick={() => setSelectedNodeId(null)}
                fitView
                fitViewOptions={{ padding: 0.2 }}
                minZoom={0.35}
                maxZoom={1.5}
                proOptions={{ hideAttribution: true }}
              >
                <Background color="rgba(148, 163, 184, 0.16)" gap={20} />
                <Controls />
                <MiniMap
                  className="!hidden sm:!block"
                  nodeColor="#38BDF8"
                  maskColor="rgba(8, 9, 15, 0.72)"
                />
              </ReactFlow>
            </div>
          </Card>

          {/* Inspector & Execution Results */}
          <WorkflowInspectorPanel
            selectedNode={selectedNode}
            availableTools={workspaceTools}
            onUpdateNode={handleUpdateNode}
            onRemoveNode={handleRemoveNode}
            activeRun={activeRun}
            runs={runs}
            onSelectRun={setActiveRun}
            isApproving={isApproving}
            onApproveRun={(approved, note) => void handleApproveRun(approved, note)}
          />
        </div>
      )}
    </PageContainer>
  );
}
