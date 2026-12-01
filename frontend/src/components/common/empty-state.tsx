import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface EmptyStateProps {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
  className?: string;
}

/**
 * Reusable empty state for lists, search results, and cleared notifications.
 */
export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center rounded-lg border border-dashed border-border bg-surface/50 px-6 py-12 text-center',
        className
      )}
    >
      <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg border border-border-subtle bg-surface-elevated text-primary">
        {icon}
      </div>
      <h3 className="text-[15px] font-medium text-foreground">{title}</h3>
      <p className="mt-1 max-w-sm text-[13px] text-secondary-foreground">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
