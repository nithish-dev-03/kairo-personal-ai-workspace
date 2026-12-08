import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ChevronDown,
  ChevronUp,
  Layers,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { InlineLoader } from '@/components/ui/loading';
import { formatCompactNumber } from '@/lib/utils';
import { useAssistantStore } from '@/store/useAssistantStore';

export function CompactionPreviewModal() {
  const activeConversationId = useAssistantStore((s) => s.activeConversationId);
  const preview = useAssistantStore((s) => s.activePreview);
  const open = useAssistantStore((s) => s.previewModalOpen);
  const loading = useAssistantStore((s) => s.previewLoading);
  const previewError = useAssistantStore((s) => s.previewError);
  const confirming = useAssistantStore((s) => s.confirmingCompaction);
  const confirmError = useAssistantStore((s) => s.confirmError);
  const openCompactionPreview = useAssistantStore((s) => s.openCompactionPreview);
  const confirmCompaction = useAssistantStore((s) => s.confirmCompaction);
  const cancelCompactionPreview = useAssistantStore((s) => s.cancelCompactionPreview);

  const [editedSummary, setEditedSummary] = useState('');
  const [showAffected, setShowAffected] = useState(false);

  useEffect(() => {
    if (preview) {
      setEditedSummary(preview.proposedSummary || '');
    }
  }, [preview]);

  const isEdited =
    Boolean(preview) &&
    editedSummary.trim() !== (preview?.proposedSummary ?? '').trim();

  const estimatedSummaryTokens = Math.max(
    1,
    Math.ceil(editedSummary.trim().length / 3.6) + 24,
  );
  const isStaleVersionError =
    Boolean(confirmError) &&
    /changed|version|stale|refresh/i.test(confirmError ?? '');

  async function handleConfirm() {
    if (!preview || !preview.eligible) return;
    try {
      await confirmCompaction(isEdited ? editedSummary : undefined);
      toast.success(
        `Compacted ${preview.compactedTurnCount} older turn(s) while preserving your full history.`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to confirm compaction');
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !confirming) {
          cancelCompactionPreview();
        }
      }}
    >
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <div className="flex flex-wrap items-center gap-2">
            <Layers className="h-4 w-4 text-primary" />
            <DialogTitle>Review &amp; Compact Context</DialogTitle>
            {preview && (
              <Badge variant="secondary" className="font-mono text-[10px]">
                {preview.mode === 'SMART_RECOMMENDATION'
                  ? 'Smart compaction'
                  : 'Compact now'}
              </Badge>
            )}
          </div>
          <DialogDescription>
            Original messages remain intact in your conversation history. Compaction updates only the active context window sent to the model.
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="py-8 flex flex-col items-center justify-center gap-2">
            <InlineLoader
              size="md"
              label="Analyzing turns & preparing Conversation summary preview..."
            />
          </div>
        ) : previewError && (!preview || !preview.eligible) ? (
          <div className="space-y-3 rounded-lg border border-warning/40 bg-warning/10 p-4 text-xs">
            <div className="flex items-start gap-2 text-warning">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="space-y-1 min-w-0">
                <p className="font-medium">Compaction Unavailable</p>
                <p className="text-secondary-foreground">{previewError}</p>
              </div>
            </div>
            {preview && (
              <div className="grid grid-cols-2 gap-2 pt-1 font-mono text-[11px] text-secondary-foreground sm:grid-cols-3">
                <div>Usage: {preview.beforeUsagePct.toFixed(1)}%</div>
                <div>Model: {preview.modelUsed || 'Unassigned'}</div>
                <div>
                  Budget: {formatCompactNumber(preview.effectiveInputBudget)}
                </div>
              </div>
            )}
          </div>
        ) : preview ? (
          <div className="space-y-4">
            {/* Before vs After Summary Strip */}
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              <div className="rounded-lg border border-border-subtle bg-surface p-3">
                <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                  Before Compaction
                </p>
                <p className="mt-1 text-base font-semibold text-foreground">
                  {preview.beforeUsagePct.toFixed(1)}%
                </p>
                <p className="font-mono text-[11px] text-secondary-foreground">
                  {formatCompactNumber(preview.beforeTokens)} /{' '}
                  {formatCompactNumber(preview.effectiveInputBudget)} tokens
                </p>
              </div>

              <div className="rounded-lg border border-primary/30 bg-primary-muted/20 p-3">
                <p className="font-mono text-[10px] uppercase tracking-wider text-primary">
                  Estimated After
                </p>
                <p className="mt-1 flex items-center gap-1 text-base font-semibold text-primary">
                  <ArrowDownRight className="h-4 w-4" />
                  <span>{preview.afterUsagePct.toFixed(1)}%</span>
                </p>
                <p className="font-mono text-[11px] text-secondary-foreground">
                  ~{formatCompactNumber(preview.afterTokens)} tokens (est.)
                </p>
              </div>

              <div className="rounded-lg border border-border-subtle bg-surface p-3">
                <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                  Scope &amp; Savings
                </p>
                <p className="mt-1 text-base font-semibold text-foreground">
                  ~{formatCompactNumber(preview.estimatedSavedTokens)} saved
                </p>
                <p className="font-mono text-[11px] text-secondary-foreground">
                  {preview.compactedTurnCount} older turn(s) ·{' '}
                  {preview.retainedTurnCount} kept verbatim
                </p>
              </div>
            </div>

            {preview.hasExistingUserEditedSummary && (
              <div className="flex items-start gap-2 rounded-lg border border-info/30 bg-info/10 p-3 text-xs text-info">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  This preview incorporates your previously edited Conversation summary. Review the merged text below before confirming.
                </span>
              </div>
            )}

            {confirmError && (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive"
              >
                <span>{confirmError}</span>
                {isStaleVersionError && activeConversationId && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      void openCompactionPreview(
                        activeConversationId,
                        preview.mode,
                        { regenerate: true },
                      )
                    }
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>Refresh &amp; Regenerate</span>
                  </Button>
                )}
              </div>
            )}

            {/* Editable Proposed Summary */}
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="compaction-summary-editor"
                  className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground"
                >
                  Conversation summary {isEdited ? '(User Edited)' : '(Proposed)'}
                </label>
                <span className="font-mono text-[10px] text-secondary-foreground">
                  ~{estimatedSummaryTokens} summary tokens · {editedSummary.trim().length} chars
                </span>
              </div>
              <textarea
                id="compaction-summary-editor"
                rows={7}
                value={editedSummary}
                onChange={(e) => setEditedSummary(e.target.value)}
                disabled={confirming}
                className="w-full rounded-lg border border-border bg-surface p-3 font-mono text-xs leading-relaxed text-foreground focus:border-primary focus:outline-none"
              />
            </div>

            {/* Affected Messages Inspection */}
            <div className="rounded-lg border border-border-subtle bg-surface">
              <button
                type="button"
                onClick={() => setShowAffected((v) => !v)}
                className="flex w-full items-center justify-between px-3 py-2 text-xs font-medium text-foreground hover:bg-surface-hover"
              >
                <span>
                  Older messages covered by summary ({preview.affectedMessages.length}) · Retained raw ({preview.retainedMessages.length})
                </span>
                {showAffected ? (
                  <ChevronUp className="h-4 w-4 text-muted-foreground" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-muted-foreground" />
                )}
              </button>
              {showAffected && (
                <div className="max-h-48 overflow-y-auto border-t border-border-subtle p-2.5 space-y-1.5 text-[11px]">
                  {preview.affectedMessages.map((msg) => (
                    <div
                      key={msg.id}
                      className="flex items-start justify-between gap-2 rounded bg-surface-elevated px-2.5 py-1.5"
                    >
                      <div className="min-w-0">
                        <span className="font-mono uppercase text-[10px] text-primary mr-1.5">
                          {msg.role}
                        </span>
                        <span className="text-secondary-foreground break-words">
                          {msg.contentPreview}
                        </span>
                      </div>
                      <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                        ~{msg.tokenEstimate}t
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : null}

        <DialogFooter className="gap-2 pt-2">
          <Button
            type="button"
            variant="ghost"
            disabled={confirming}
            onClick={cancelCompactionPreview}
          >
            Cancel
          </Button>
          {preview && preview.eligible && activeConversationId && (
            <>
              <Button
                type="button"
                variant="outline"
                disabled={loading || confirming}
                onClick={() =>
                  void openCompactionPreview(activeConversationId, preview.mode, {
                    regenerate: true,
                  })
                }
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Regenerate summary</span>
              </Button>
              <Button
                type="button"
                loading={confirming}
                loadingText="Compacting..."
                disabled={loading || editedSummary.trim().length < 12}
                onClick={() => void handleConfirm()}
              >
                Confirm compaction
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
