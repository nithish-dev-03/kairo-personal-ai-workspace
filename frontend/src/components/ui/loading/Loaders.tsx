import type { ReactNode } from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { LoadingSpinner } from './LoadingSpinner';
import {
  Skeleton,
  SkeletonAvatar,
  SkeletonCard,
  SkeletonChart,
  SkeletonTable,
  SkeletonText,
} from './Skeleton';

interface LoadingOverlayProps {
  visible: boolean;
  label?: string;
  className?: string;
}

/**
 * Non-destructive loading overlay scoped to a relatively positioned container.
 */
export function LoadingOverlay({
  visible,
  label = 'Updating...',
  className,
}: LoadingOverlayProps) {
  if (!visible) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'absolute inset-0 z-20 flex items-center justify-center rounded-xl bg-background/70 backdrop-blur-sm p-4',
        className,
      )}
    >
      <div className="inline-flex items-center gap-2.5 rounded-lg border border-border bg-surface-elevated px-4 py-2.5 text-xs font-medium text-foreground shadow-lg">
        <LoadingSpinner size="sm" decorative />
        <span>{label}</span>
      </div>
    </div>
  );
}

interface FullScreenLoaderProps {
  label?: string;
  sublabel?: string;
  className?: string;
}

/**
 * Unified theme-aware initial application & auth session restoration loader.
 */
export function FullScreenLoader({
  label = 'Restoring workspace session...',
  sublabel = 'Initializing encrypted profile, AI provider, and preferences',
  className,
}: FullScreenLoaderProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className={cn(
        'min-h-dvh w-full bg-background text-foreground flex items-center justify-center px-4 py-8',
        className,
      )}
    >
      <div className="flex w-full max-w-sm flex-col items-center gap-4 rounded-2xl border border-border-subtle bg-sidebar/80 p-6 text-center glass-surface">
        <div className="relative flex h-12 w-12 items-center justify-center rounded-xl border border-border bg-surface-elevated">
          <img src="/kairo-emblem.svg" alt="Kairo" className="h-7 w-7 rounded-sm" />
        </div>
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-2">
            <LoadingSpinner size="sm" decorative />
            <p className="font-mono text-xs uppercase tracking-wider text-foreground">
              {label}
            </p>
          </div>
          <p className="text-xs text-secondary-foreground">{sublabel}</p>
        </div>
      </div>
    </div>
  );
}

export type PageLoaderVariant =
  | 'dashboard'
  | 'assistant'
  | 'list'
  | 'cards'
  | 'workflows'
  | 'analytics'
  | 'settings'
  | 'detail';

interface PageLoaderProps {
  variant?: PageLoaderVariant;
  label?: string;
  className?: string;
}

/**
 * Layout-matched page skeleton to prevent blank flashes or abrupt shifts during route/initial loads.
 */
export function PageLoader({
  variant = 'cards',
  label = 'Loading workspace module',
  className,
}: PageLoaderProps) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={label}
      className={cn(
        'mx-auto w-full max-w-[1440px] space-y-5 p-4 md:p-6',
        className,
      )}
    >
      <span className="sr-only">{label}</span>

      {variant === 'assistant' ? (
        <div className="grid h-[calc(100dvh-6rem)] min-h-[420px] grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="hidden lg:block lg:col-span-3 space-y-3 rounded-xl border border-border-subtle bg-sidebar/80 p-3">
            <Skeleton className="h-9 w-full rounded-lg" />
            <Skeleton className="h-8 w-full rounded-lg" />
            <SkeletonText lines={5} />
          </div>
          <div className="lg:col-span-9 xl:col-span-6 flex flex-col justify-between rounded-xl border border-border-subtle bg-sidebar/80 p-4">
            <div className="flex items-center justify-between border-b border-border-subtle pb-3">
              <Skeleton className="h-4 w-44" />
              <Skeleton className="h-6 w-28 rounded-full" />
            </div>
            <div className="space-y-4 py-4">
              <div className="flex justify-end">
                <Skeleton className="h-14 w-3/4 sm:w-1/2 rounded-xl" />
              </div>
              <div className="flex items-start gap-3">
                <SkeletonAvatar className="h-8 w-8" />
                <SkeletonCard lines={3} withHeader={false} className="flex-1" />
              </div>
            </div>
            <Skeleton className="h-20 w-full rounded-xl" />
          </div>
          <div className="hidden xl:block xl:col-span-3 space-y-3 rounded-xl border border-border-subtle bg-sidebar/80 p-3">
            <SkeletonCard lines={3} />
            <SkeletonCard lines={4} />
          </div>
        </div>
      ) : variant === 'dashboard' ? (
        <div className="space-y-5">
          <SkeletonCard lines={1} className="p-5" />
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
            <div className="xl:col-span-8 space-y-5">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <SkeletonCard lines={2} className="min-h-[136px]" />
                <SkeletonCard lines={2} className="min-h-[136px]" />
                <SkeletonCard lines={2} className="min-h-[136px]" />
              </div>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
                <SkeletonCard lines={4} className="md:col-span-5" />
                <SkeletonChart className="md:col-span-7" />
              </div>
              <SkeletonTable rows={3} columns={4} />
            </div>
            <div className="xl:col-span-4 space-y-5">
              <SkeletonCard lines={3} />
              <SkeletonCard lines={5} className="min-h-[260px]" />
            </div>
          </div>
        </div>
      ) : variant === 'analytics' ? (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <SkeletonCard lines={1} />
            <SkeletonCard lines={1} />
            <SkeletonCard lines={1} />
            <SkeletonCard lines={1} />
          </div>
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <SkeletonChart />
            <SkeletonChart />
          </div>
          <SkeletonTable rows={4} columns={4} />
        </div>
      ) : variant === 'workflows' ? (
        <div className="space-y-4">
          <SkeletonCard lines={2} />
          <Skeleton className="h-[340px] sm:h-[420px] w-full rounded-xl border border-border-subtle" />
          <SkeletonCard lines={4} />
        </div>
      ) : variant === 'settings' ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-3 space-y-2 rounded-xl border border-border-subtle bg-sidebar/80 p-3">
            {Array.from({ length: 6 }).map((_, idx) => (
              <Skeleton key={idx} className="h-9 w-full rounded-lg" />
            ))}
          </div>
          <div className="lg:col-span-9 space-y-4">
            <SkeletonCard lines={4} />
            <SkeletonCard lines={3} />
          </div>
        </div>
      ) : variant === 'detail' ? (
        <div className="space-y-4">
          <SkeletonCard lines={2} />
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <SkeletonCard lines={4} />
            <SkeletonCard lines={4} />
          </div>
        </div>
      ) : variant === 'list' ? (
        <div className="space-y-3">
          <div className="flex flex-col gap-2 sm:flex-row">
            <Skeleton className="h-9 flex-1 rounded-lg" />
            <Skeleton className="h-9 w-36 rounded-lg" />
          </div>
          <SkeletonCard lines={2} />
          <SkeletonCard lines={2} />
          <SkeletonCard lines={2} />
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <SkeletonCard lines={2} />
            <SkeletonCard lines={2} />
            <SkeletonCard lines={2} />
          </div>
          <SkeletonCard lines={3} />
        </div>
      )}
    </div>
  );
}

interface SectionLoaderProps {
  loading: boolean;
  error?: string | null;
  onRetry?: () => void;
  isEmpty?: boolean;
  emptyState?: ReactNode;
  skeleton?: ReactNode;
  children: ReactNode;
  className?: string;
}

/**
 * Consistent async boundary handling loading skeleton, error + retry banner, empty state, and content.
 */
export function SectionLoader({
  loading,
  error,
  onRetry,
  isEmpty = false,
  emptyState,
  skeleton,
  children,
  className,
}: SectionLoaderProps) {
  if (loading && isEmpty) {
    return (
      <div className={className} aria-busy="true">
        {skeleton ?? <SkeletonCard lines={3} />}
      </div>
    );
  }

  if (error && isEmpty) {
    return (
      <Card
        role="alert"
        className={cn(
          'flex flex-col items-start justify-between gap-3 border-destructive/40 bg-destructive/10 p-4 sm:flex-row sm:items-center',
          className,
        )}
      >
        <div className="flex items-start gap-2.5 text-xs text-destructive min-w-0">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span className="break-words">{error}</span>
        </div>
        {onRetry && (
          <Button size="sm" variant="secondary" onClick={onRetry} className="shrink-0">
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Retry</span>
          </Button>
        )}
      </Card>
    );
  }

  if (isEmpty && emptyState) {
    return <div className={className}>{emptyState}</div>;
  }

  return <div className={className}>{children}</div>;
}
