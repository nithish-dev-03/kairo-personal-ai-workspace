import { useEffect, useState } from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

interface DisconnectGitHubDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  accountIdentifier?: string | null;
  description?: string;
  onConfirm: () => Promise<void>;
}

/**
 * Shared confirmation modal for disconnecting the workspace's GitHub MCP
 * integration and surfacing any API errors inline before dismissal.
 */
export function DisconnectGitHubDialog({
  open,
  onOpenChange,
  accountIdentifier,
  description,
  onConfirm,
}: DisconnectGitHubDialogProps) {
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    setErrorMessage(null);
    if (!open) {
      setSubmitting(false);
    }
  }, [open]);

  async function handleConfirm() {
    setSubmitting(true);
    setErrorMessage(null);
    try {
      await onConfirm();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to disconnect GitHub');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (submitting && !next) return;
        onOpenChange(next);
      }}
    >
      <DialogContent className="max-w-md border-border bg-surface text-foreground">
        <DialogHeader>
          <DialogTitle>Disconnect GitHub?</DialogTitle>
          <DialogDescription className="text-xs text-secondary-foreground">
            {description ??
              (accountIdentifier
                ? `Disconnecting @${accountIdentifier} permanently removes your stored GitHub token and disables all GitHub MCP tools in AI Assistant.`
                : 'Disconnecting permanently removes your stored GitHub token and disables all GitHub MCP tools in AI Assistant.')}
          </DialogDescription>
        </DialogHeader>

        {errorMessage && (
          <div className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-2.5 text-xs text-destructive">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={submitting}
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={submitting}
            onClick={() => void handleConfirm()}
            className="border-destructive/50 text-destructive hover:bg-destructive/10"
          >
            {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>{submitting ? 'Disconnecting...' : 'Disconnect GitHub'}</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
