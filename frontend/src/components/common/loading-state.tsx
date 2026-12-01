import { cn } from '@/lib/utils';

interface LoadingStateProps {
  rows?: number;
  className?: string;
}

/**
 * Theme-consistent skeleton loader using subtle Kairo surface layers.
 */
export function LoadingState({ rows = 3, className }: LoadingStateProps) {
  return (
    <div className={cn('space-y-3', className)} aria-busy="true" aria-label="Loading content">
      {Array.from({ length: rows }).map((_, index) => (
        <div
          key={index}
          className="rounded-lg border border-border-subtle bg-surface p-4 space-y-2.5 animate-pulse-subtle"
        >
          <div className="flex items-center justify-between">
            <div className="h-3.5 w-32 rounded bg-surface-elevated" />
            <div className="h-3.5 w-16 rounded bg-surface-elevated" />
          </div>
          <div className="h-4 w-3/4 rounded bg-surface-elevated" />
          <div className="h-3 w-1/2 rounded bg-surface-hover" />
        </div>
      ))}
    </div>
  );
}
