import { cn } from '@/lib/utils';

interface SkeletonProps {
  className?: string;
}

/**
 * Base theme-token skeleton block. Uses surface-elevated + subtle pulse animation.
 */
export function Skeleton({ className }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'rounded-md bg-surface-elevated animate-pulse-subtle motion-reduce:animate-none',
        className,
      )}
    />
  );
}

interface SkeletonTextProps {
  lines?: number;
  className?: string;
}

export function SkeletonText({ lines = 3, className }: SkeletonTextProps) {
  return (
    <div aria-hidden="true" className={cn('space-y-2', className)}>
      {Array.from({ length: lines }).map((_, idx) => (
        <Skeleton
          key={idx}
          className={cn(
            'h-3.5',
            idx === lines - 1 && lines > 1 ? 'w-3/5' : idx % 2 === 1 ? 'w-5/6' : 'w-full',
          )}
        />
      ))}
    </div>
  );
}

export function SkeletonAvatar({ className }: SkeletonProps) {
  return <Skeleton className={cn('h-10 w-10 rounded-full shrink-0', className)} />;
}

interface SkeletonCardProps {
  lines?: number;
  withHeader?: boolean;
  className?: string;
}

export function SkeletonCard({
  lines = 2,
  withHeader = true,
  className,
}: SkeletonCardProps) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'rounded-xl border border-border-subtle bg-sidebar/80 p-4 space-y-3',
        className,
      )}
    >
      {withHeader && (
        <div className="flex items-center justify-between gap-3">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-5 w-14 rounded-full" />
        </div>
      )}
      <SkeletonText lines={lines} />
    </div>
  );
}

interface SkeletonTableProps {
  rows?: number;
  columns?: number;
  className?: string;
}

export function SkeletonTable({
  rows = 4,
  columns = 4,
  className,
}: SkeletonTableProps) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'rounded-xl border border-border-subtle bg-sidebar/80 p-4 space-y-3',
        className,
      )}
    >
      <div className="grid gap-3 border-b border-border-subtle pb-2.5" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
        {Array.from({ length: columns }).map((_, idx) => (
          <Skeleton key={idx} className="h-3 w-20 max-w-full" />
        ))}
      </div>
      <div className="space-y-2.5">
        {Array.from({ length: rows }).map((_, rowIdx) => (
          <div
            key={rowIdx}
            className="grid gap-3 py-1.5"
            style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
          >
            {Array.from({ length: columns }).map((_, colIdx) => (
              <Skeleton
                key={colIdx}
                className={cn('h-3.5', colIdx === 0 ? 'w-4/5' : 'w-3/5')}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

const CHART_HEIGHTS = [36, 62, 48, 78, 54, 86, 42] as const;

export function SkeletonChart({ className }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'rounded-xl border border-border-subtle bg-sidebar/80 p-4 space-y-4',
        className,
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="space-y-1.5">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-3 w-28" />
        </div>
        <Skeleton className="h-5 w-16 rounded-full" />
      </div>
      <div className="flex h-44 items-end gap-2 pt-2">
        {CHART_HEIGHTS.map((pct, idx) => (
          <div key={idx} className="flex-1 h-full flex items-end">
            <Skeleton className="w-full rounded-t-md" />
            <span className="sr-only">{pct}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
