import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

interface AdminConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel: string;
  destructive?: boolean;
  requireReason?: boolean;
  reasonLabel?: string;
  reasonPlaceholder?: string;
  loading?: boolean;
  onConfirm: (reason: string) => Promise<void> | void;
}

export function AdminConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  destructive = false,
  requireReason = false,
  reasonLabel = 'Reason (recorded in audit log)',
  reasonPlaceholder = 'Enter administrative justification...',
  loading = false,
  onConfirm,
}: AdminConfirmDialogProps) {
  const [reason, setReason] = useState('');

  async function handleSubmit() {
    if (requireReason && reason.trim().length < 3) return;
    await onConfirm(reason.trim());
    setReason('');
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!loading) {
          if (!next) setReason('');
          onOpenChange(next);
        }
      }}
    >
      <DialogContent className="w-[calc(100vw-2rem)] max-w-md bg-sidebar border-border">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        {requireReason && (
          <div className="space-y-1.5 py-2">
            <Label htmlFor="admin-confirm-reason">{reasonLabel}</Label>
            <Input
              id="admin-confirm-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={reasonPlaceholder}
              disabled={loading}
            />
            {reason.trim().length > 0 && reason.trim().length < 3 && (
              <p className="text-[11px] text-destructive">
                Enter at least 3 characters.
              </p>
            )}
          </div>
        )}

        <DialogFooter className="gap-2 sm:gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={loading}
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant={destructive ? 'destructive' : 'default'}
            disabled={loading || (requireReason && reason.trim().length < 3)}
            onClick={() => void handleSubmit()}
          >
            {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>{confirmLabel}</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
