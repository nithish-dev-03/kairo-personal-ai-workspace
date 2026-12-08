import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Bookmark,
  Bot,
  CheckCircle2,
  Clock,
  CloudSun,
  Compass,
  Edit3,
  ExternalLink,
  FileText,
  Globe,
  History,
  Layers,
  MapPin,
  PanelRightClose,
  RotateCcw,
  Search,
  Sliders,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { InlineLoader } from '@/components/ui/loading';
import { Progress } from '@/components/ui/progress';
import { cn, formatCompactNumber } from '@/lib/utils';
import { useAssistantStore } from '@/store/useAssistantStore';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';

interface ContextInspectorPanelProps {
  onClose?: () => void;
  className?: string;
}

type InspectorTab = 'context' | 'memories' | 'sources' | 'tools';

function parseContextWindowLimit(label: string | undefined): number | null {
  if (!label) return null;
  const kMatch = label.match(/(\d+(?:\.\d+)?)\s*k/i);
  if (kMatch && kMatch[1]) {
    return Math.round(Number(kMatch[1]) * 1000);
  }
  const mMatch = label.match(/(\d+(?:\.\d+)?)\s*m/i);
  if (mMatch && mMatch[1]) {
    return Math.round(Number(mMatch[1]) * 1_000_000);
  }
  return null;
}

function lifecycleToneLabel(state: string): { text: string; toneClass: string } {
  switch (state) {
    case 'RECOMMENDED':
      return { text: 'Smart compaction', toneClass: 'border-warning/40 bg-warning/10 text-warning' };
    case 'COMPACTING':
    case 'PREVIEWING':
    case 'AWAITING_CONFIRMATION':
      return { text: state.toLowerCase().replace('_', ' '), toneClass: 'border-info/40 bg-info/10 text-info' };
    case 'COMPLETED':
      return { text: 'Compacted', toneClass: 'border-primary/40 bg-primary/10 text-primary' };
    case 'ELIGIBLE':
      return { text: 'Eligible', toneClass: 'border-border bg-surface-elevated text-foreground' };
    case 'DISMISSED':
      return { text: 'Dismissed', toneClass: 'border-border-subtle bg-surface-elevated text-secondary-foreground' };
    default:
      return { text: 'Healthy', toneClass: 'border-border-subtle bg-surface-elevated text-secondary-foreground' };
  }
}

export function ContextInspectorPanel({
  onClose,
  className,
}: ContextInspectorPanelProps) {
  const navigate = useNavigate();
  const memories = useWorkspaceStore((s) => s.memories);
  const documents = useWorkspaceStore((s) => s.documents);
  const provider = useWorkspaceStore((s) => s.provider);
  const availableModels = useWorkspaceStore((s) => s.availableModels);
  const contextSettings = useWorkspaceStore((s) => s.contextSettings);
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
  const isStreaming = useAssistantStore((s) => s.isStreaming);
  const contextStatusMap = useAssistantStore((s) => s.contextStatusByConvId);
  const historyMap = useAssistantStore((s) => s.compactionHistoryByConvId);
  const historyLoadingMap = useAssistantStore((s) => s.compactionHistoryLoadingByConvId);
  const previewLoading = useAssistantStore((s) => s.previewLoading);
  const updatingSummary = useAssistantStore((s) => s.updatingSummary);
  const restoringCompactionId = useAssistantStore((s) => s.restoringCompactionId);
  const loadContextStatus = useAssistantStore((s) => s.loadContextStatus);
  const loadCompactionHistory = useAssistantStore((s) => s.loadCompactionHistory);
  const openCompactionPreview = useAssistantStore((s) => s.openCompactionPreview);
  const updateActiveSummary = useAssistantStore((s) => s.updateActiveSummary);
  const restoreCompaction = useAssistantStore((s) => s.restoreCompaction);

  const [tab, setTab] = useState<InspectorTab>('context');
  const [editingSummary, setEditingSummary] = useState(false);
  const [summaryDraft, setSummaryDraft] = useState('');
  const [expandedHistoryId, setExpandedHistoryId] = useState<string | null>(null);
  const [confirmRestoreId, setConfirmRestoreId] = useState<string | null>(null);
  const fetchedContextKeyRef = useRef<string | null>(null);

  const activeConv = conversations.find((c) => c.id === activeConversationId);
  const contextStatus = activeConversationId
    ? contextStatusMap[activeConversationId]
    : undefined;
  const compactionHistory = activeConversationId
    ? historyMap[activeConversationId] ?? []
    : [];
  const historyLoading = activeConversationId
    ? Boolean(historyLoadingMap[activeConversationId])
    : false;

  useEffect(() => {
    if (tab === 'tools' && !toolsLoaded && !toolsLoading) {
      void loadTools();
    }
    if (tab === 'tools' && !githubDetail) {
      void loadGitHubDetail();
    }
    if (tab === 'context' && activeConversationId) {
      const fetchKey = `${activeConversationId}`;
      if (fetchedContextKeyRef.current !== fetchKey) {
        fetchedContextKeyRef.current = fetchKey;
        if (!contextStatus) {
          void loadContextStatus(activeConversationId);
        }
        void loadCompactionHistory(activeConversationId);
      }
    }
  }, [
    tab,
    toolsLoaded,
    toolsLoading,
    loadTools,
    githubDetail,
    loadGitHubDetail,
    activeConversationId,
    contextStatus,
    loadContextStatus,
    loadCompactionHistory,
  ]);

  async function handleToggleTool(toolId: string, enabled: boolean) {
    try {
      const updated = await toggleTool(toolId, enabled);
      toast.success(`${updated.name} ${updated.enabled ? 'enabled' : 'disabled'}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to update tool');
    }
  }

  const latestAssistant = activeConv?.messages
    .slice()
    .reverse()
    .find((m) => m.role === 'assistant');
  const activeCitations = latestAssistant?.citations ?? [];

  const activeModelId = activeConv?.model || provider.selectedModel || '';
  const activeModelMeta = availableModels.find((m) => m.id === activeModelId);
  const fallbackBudget =
    activeModelMeta?.inputTokenLimit ??
    parseContextWindowLimit(activeModelMeta?.contextWindow) ??
    32_768;

  const effectiveBudget = contextStatus?.effectiveInputBudget ?? fallbackBudget;
  const projectedTokens =
    contextStatus?.breakdown.totalProjectedTokens ?? activeConv?.tokenCount ?? 0;
  const usagePct =
    contextStatus?.usagePct ??
    Math.min(100, Number(((projectedTokens / Math.max(1, effectiveBudget)) * 100).toFixed(1)));
  const activeSettings = contextStatus?.settings ?? contextSettings;
  const measurementLabel =
    contextStatus?.measurementType === 'provider_reported'
      ? 'Provider-reported'
      : contextStatus?.measurementType === 'hybrid_calibrated'
        ? 'Calibrated estimate'
        : 'Estimated';

  const statusTone = lifecycleToneLabel(contextStatus?.lifecycleState ?? 'IDLE');
  const canCompactManual =
    Boolean(activeConversationId) &&
    !isStreaming &&
    !previewLoading &&
    (contextStatus ? contextStatus.manualEligible : usagePct >= activeSettings.manualMinPct);

  async function handleSaveEditedSummary() {
    if (!activeConversationId) return;
    const clean = summaryDraft.trim();
    if (clean.length < 12) {
      toast.error('Conversation summary must be at least 12 characters.');
      return;
    }
    try {
      await updateActiveSummary(activeConversationId, clean);
      setEditingSummary(false);
      toast.success('Updated active Conversation summary');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update summary');
    }
  }

  async function handleRestoreVersion(compactionId: string) {
    if (!activeConversationId) return;
    try {
      await restoreCompaction(activeConversationId, compactionId);
      setConfirmRestoreId(null);
      toast.success('Restored selected compaction version without deleting messages.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to restore version');
    }
  }

  return (
    <aside
      className={cn(
        'flex h-full flex-col justify-between rounded-xl border border-border-subtle bg-sidebar glass-surface p-3',
        className,
      )}
    >
      <div className="flex flex-col gap-3 min-h-0 flex-1">
        <div className="flex items-center justify-between px-0.5">
          <div className="flex items-center gap-1.5 min-w-0">
            <Search className="h-4 w-4 shrink-0 text-primary" />
            <span className="truncate text-[14px] font-medium text-foreground">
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
        <div className="grid grid-cols-4 rounded-lg bg-surface p-1 gap-0.5">
          {(['context', 'memories', 'sources', 'tools'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={cn(
                'rounded-md py-1 text-[11px] font-medium capitalize transition-colors truncate px-1',
                tab === t
                  ? 'bg-primary-muted text-primary'
                  : 'text-secondary-foreground hover:text-foreground',
              )}
            >
              {t}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto space-y-3 pr-0.5">
          {/* Active Provider Card */}
          <div className="rounded-lg border border-border-subtle bg-surface p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                Active Model
              </span>
              <span className="inline-flex items-center gap-1 font-mono text-[11px] text-primary">
                <span className="h-1.5 w-1.5 rounded-full bg-primary" />
                {provider.status}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-primary-muted text-primary">
                <Bot className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-medium text-foreground truncate">
                  {activeModelId || 'No model selected'}
                </p>
                <p className="font-mono text-[10px] text-muted-foreground truncate">
                  {contextStatus?.budgetSource === 'provider_catalog'
                    ? `Catalog budget: ${formatCompactNumber(effectiveBudget)}`
                    : `Est. budget: ${formatCompactNumber(effectiveBudget)}`}
                </p>
              </div>
            </div>
          </div>

          {tab === 'context' && (
            <div className="space-y-3">
              {/* A. Overview */}
              <div className="rounded-lg border border-border-subtle bg-surface p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                    Window Overview
                  </span>
                  <span
                    className={cn(
                      'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] capitalize',
                      statusTone.toneClass,
                    )}
                  >
                    {contextStatus?.approachingHardLimit && (
                      <AlertTriangle className="h-3 w-3 shrink-0" />
                    )}
                    <span>{statusTone.text}</span>
                  </span>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-sm font-semibold text-foreground">
                      {usagePct.toFixed(1)}% used
                    </span>
                    <span className="font-mono text-[10px] text-secondary-foreground">
                      {formatCompactNumber(projectedTokens)} /{' '}
                      {formatCompactNumber(effectiveBudget)}
                    </span>
                  </div>
                  <Progress value={Math.min(100, usagePct)} className="h-2" />
                  <div className="flex flex-wrap items-center justify-between gap-1 font-mono text-[10px] text-muted-foreground">
                    <span>{measurementLabel}</span>
                    {contextStatus?.providerReportedInputTokens ? (
                      <span>
                        Last API: {formatCompactNumber(contextStatus.providerReportedInputTokens)}
                      </span>
                    ) : (
                      <span>Target: {activeSettings.targetUsagePct}%</span>
                    )}
                  </div>
                </div>

                {contextStatus && (
                  <div className="grid grid-cols-2 gap-1.5 pt-1 font-mono text-[10px]">
                    <div className="rounded bg-surface-elevated px-2 py-1 text-secondary-foreground">
                      History: <span className="text-foreground">{formatCompactNumber(contextStatus.breakdown.historyTokens)}</span>
                    </div>
                    <div className="rounded bg-surface-elevated px-2 py-1 text-secondary-foreground">
                      Summary: <span className="text-foreground">{formatCompactNumber(contextStatus.breakdown.summaryTokens)}</span>
                    </div>
                    <div className="rounded bg-surface-elevated px-2 py-1 text-secondary-foreground">
                      System/RAG: <span className="text-foreground">{formatCompactNumber(contextStatus.breakdown.systemTokens + contextStatus.breakdown.ragTokens)}</span>
                    </div>
                    <div className="rounded bg-surface-elevated px-2 py-1 text-secondary-foreground">
                      Tools/Img: <span className="text-foreground">{formatCompactNumber(contextStatus.breakdown.toolsTokens + contextStatus.breakdown.attachmentTokens)}</span>
                    </div>
                  </div>
                )}
              </div>

              {/* B. Manual Compaction */}
              <div className="rounded-lg border border-border-subtle bg-surface p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                    Manual Compaction
                  </span>
                  <span className="font-mono text-[10px] text-secondary-foreground">
                    Min {activeSettings.manualMinPct}%
                  </span>
                </div>

                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="w-full justify-center"
                  disabled={!canCompactManual}
                  loading={previewLoading}
                  loadingText="Preparing preview..."
                  onClick={() =>
                    activeConversationId &&
                    void openCompactionPreview(activeConversationId, 'MANUAL')
                  }
                >
                  <Layers className="h-3.5 w-3.5 text-primary" />
                  <span>Compact now</span>
                </Button>

                <p className="text-[11px] leading-snug text-secondary-foreground">
                  {!activeConversationId
                    ? 'Select or start a conversation to compact older turns.'
                    : contextStatus && !contextStatus.manualEligible
                      ? contextStatus.manualIneligibleReason ||
                        'Manual compaction is not yet eligible.'
                      : contextStatus
                        ? `${contextStatus.eligibleTurnCount} older turn(s) available for preview.`
                        : `Independent of smart alerts (requires ≥ ${activeSettings.manualMinPct}% usage and ≥ 2 turns).`}
                </p>
              </div>

              {/* C. Smart Compaction */}
              <div className="rounded-lg border border-border-subtle bg-surface p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                    Smart Compaction
                  </span>
                  <Badge
                    variant={activeSettings.smartRecommendationsEnabled ? 'default' : 'secondary'}
                    className="font-mono text-[9px]"
                  >
                    {activeSettings.smartRecommendationsEnabled ? 'Enabled' : 'Disabled'}
                  </Badge>
                </div>

                <div className="flex items-center justify-between font-mono text-[10px] text-secondary-foreground">
                  <span>Threshold: {activeSettings.smartThresholdPct}%</span>
                  <span>Current: {usagePct.toFixed(1)}%</span>
                </div>

                {contextStatus?.smartDismissed && (
                  <p className="rounded bg-surface-elevated px-2 py-1 text-[10px] text-secondary-foreground">
                    Recommendation dismissed for this cycle. Manual compaction remains available.
                  </p>
                )}

                {contextStatus?.smartRecommended && activeConversationId && (
                  <Button
                    type="button"
                    size="sm"
                    className="w-full"
                    disabled={isStreaming || previewLoading}
                    onClick={() =>
                      void openCompactionPreview(
                        activeConversationId,
                        'SMART_RECOMMENDATION',
                      )
                    }
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Review &amp; Compact</span>
                  </Button>
                )}
              </div>

              {/* D. Active Conversation Summary */}
              <div className="rounded-lg border border-border-subtle bg-surface p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                    Conversation summary
                  </span>
                  {contextStatus?.activeSummary && !editingSummary && (
                    <button
                      type="button"
                      onClick={() => {
                        setSummaryDraft(contextStatus.activeSummary?.summaryText ?? '');
                        setEditingSummary(true);
                      }}
                      className="inline-flex items-center gap-1 text-[10px] font-medium text-primary hover:underline"
                    >
                      <Edit3 className="h-3 w-3" />
                      <span>Edit</span>
                    </button>
                  )}
                </div>

                {contextStatus?.activeSummary ? (
                  editingSummary ? (
                    <div className="space-y-2">
                      <textarea
                        rows={5}
                        aria-label="Edit Conversation summary"
                        value={summaryDraft}
                        onChange={(e) => setSummaryDraft(e.target.value)}
                        className="w-full rounded-md border border-border bg-background p-2 font-mono text-[11px] text-foreground focus:border-primary focus:outline-none"
                      />
                      <div className="flex items-center justify-end gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={updatingSummary}
                          onClick={() => setEditingSummary(false)}
                        >
                          Cancel
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          loading={updatingSummary}
                          loadingText="Saving..."
                          onClick={() => void handleSaveEditedSummary()}
                        >
                          Save summary
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-secondary-foreground">
                        <span>
                          {contextStatus.activeSummary.compactedTurnCount} turn(s) · ~
                          {contextStatus.activeSummary.summaryTokens}t
                        </span>
                        {contextStatus.activeSummary.isUserEdited && (
                          <Badge variant="secondary" className="text-[9px]">
                            User edited
                          </Badge>
                        )}
                      </div>
                      <p className="max-h-36 overflow-y-auto whitespace-pre-wrap rounded-md bg-surface-elevated p-2 font-mono text-[11px] leading-relaxed text-foreground">
                        {contextStatus.activeSummary.summaryText}
                      </p>
                    </div>
                  )
                ) : (
                  <p className="text-[11px] text-muted-foreground">
                    No active compaction summary yet. Compacting keeps original messages untouched in history.
                  </p>
                )}
              </div>

              {/* E. Compaction History */}
              <div className="rounded-lg border border-border-subtle bg-surface p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                    <History className="h-3 w-3" />
                    <span>Compaction history</span>
                  </span>
                  <span className="font-mono text-[10px] text-secondary-foreground">
                    {compactionHistory.length}
                  </span>
                </div>

                {historyLoading && compactionHistory.length === 0 ? (
                  <InlineLoader size="xs" label="Loading history..." />
                ) : compactionHistory.length === 0 ? (
                  <p className="text-[11px] text-muted-foreground">
                    Past compaction snapshots appear here so you can inspect or restore them.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {compactionHistory.slice(0, 6).map((item) => {
                      const expanded = expandedHistoryId === item.id;
                      const confirmingRestore = confirmRestoreId === item.id;
                      return (
                        <div
                          key={item.id}
                          className={cn(
                            'rounded-md border p-2 text-[11px] space-y-1.5',
                            item.isActive
                              ? 'border-primary/40 bg-primary-muted/15'
                              : 'border-border-subtle bg-surface-elevated',
                          )}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedHistoryId(expanded ? null : item.id)
                              }
                              className="min-w-0 flex-1 text-left font-medium text-foreground hover:text-primary"
                            >
                              <span className="truncate block">
                                {item.compactionType === 'SMART_RECOMMENDATION'
                                  ? 'Smart compaction'
                                  : 'Manual'}{' '}
                                · {item.beforeUsagePct.toFixed(0)}% →{' '}
                                {item.afterUsagePct.toFixed(0)}%
                              </span>
                            </button>
                            {item.isActive ? (
                              <span className="inline-flex items-center gap-0.5 font-mono text-[9px] text-primary">
                                <CheckCircle2 className="h-3 w-3" />
                                Active
                              </span>
                            ) : item.status === 'COMPLETED' ? (
                              confirmingRestore ? (
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    disabled={restoringCompactionId === item.id}
                                    onClick={() => void handleRestoreVersion(item.id)}
                                    className="font-mono text-[10px] text-primary underline"
                                  >
                                    Confirm
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmRestoreId(null)}
                                    className="font-mono text-[10px] text-muted-foreground"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmRestoreId(item.id)}
                                  className="inline-flex items-center gap-1 font-mono text-[10px] text-primary hover:underline"
                                >
                                  <RotateCcw className="h-2.5 w-2.5" />
                                  <span>Restore version</span>
                                </button>
                              )
                            ) : (
                              <span className="font-mono text-[9px] text-destructive">
                                {item.status}
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-1 font-mono text-[10px] text-muted-foreground">
                            <span>-{formatCompactNumber(item.savedTokens)} tokens</span>
                            <span>{item.compactedMessageCount} msgs covered</span>
                          </div>

                          {expanded && (
                            <div className="mt-1 space-y-1 border-t border-border-subtle pt-1.5">
                              <p className="font-mono text-[9px] text-muted-foreground">
                                Model: {item.modelUsed || 'n/a'} · {new Date(item.createdAt).toLocaleString()}
                              </p>
                              <p className="max-h-28 overflow-y-auto whitespace-pre-wrap rounded bg-background p-1.5 font-mono text-[10px] text-secondary-foreground">
                                {item.summaryText}
                              </p>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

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
          onClick={() => navigate('/settings?tab=context-management')}
          className="inline-flex items-center gap-1.5 text-[11px] text-secondary-foreground hover:text-foreground transition-colors"
        >
          <Sliders className="h-3.5 w-3.5" />
          <span>Context Settings</span>
        </button>
        <span className="font-mono text-[10px] text-muted-foreground">
          {measurementLabel}
        </span>
      </div>
    </aside>
  );
}
