import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';

export type SpinnerSize = 'xs' | 'sm' | 'md' | 'lg';

const SPINNER_SIZE_CLASS: Record<SpinnerSize, string> = {
  xs: 'h-3 w-3',
  sm: 'h-4 w-4',
  md: 'h-5 w-5',
  lg: 'h-7 w-7',
};

interface LoadingSpinnerProps {
  size?: SpinnerSize;
  label?: string;
  decorative?: boolean;
  className?: string;
}

/**
 * Accessible SVG spinner consuming Kairo theme tokens and respecting reduced motion.
 */
export function LoadingSpinner({
  size = 'sm',
  label = 'Loading',
  decorative = false,
  className,
}: LoadingSpinnerProps) {
  return (
    <span
      role={decorative ? undefined : 'status'}
      aria-label={decorative ? undefined : label}
      aria-hidden={decorative || undefined}
      className={cn('inline-flex items-center justify-center shrink-0', className)}
    >
      <Loader2
        aria-hidden="true"
        className={cn(
          'animate-spin motion-reduce:animate-none text-primary',
          SPINNER_SIZE_CLASS[size],
        )}
      />
      {!decorative && <span className="sr-only">{label}</span>}
    </span>
  );
}

interface InlineLoaderProps {
  label?: string;
  size?: SpinnerSize;
  className?: string;
}

/**
 * Compact horizontal spinner + text status indicator for panels, toolbars, and forms.
 */
export function InlineLoader({
  label = 'Loading...',
  size = 'sm',
  className,
}: InlineLoaderProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'inline-flex items-center gap-2 text-xs text-secondary-foreground min-w-0',
        className,
      )}
    >
      <LoadingSpinner size={size} decorative />
      <span className="truncate">{label}</span>
    </div>
  );
}

interface ButtonLoaderProps {
  label?: string;
  className?: string;
}

/**
 * Spinner sized specifically for inline button actions without shifting button height.
 */
export function ButtonLoader({ label = 'Processing...', className }: ButtonLoaderProps) {
  return (
    <span className={cn('inline-flex items-center gap-2', className)}>
      <Loader2
        aria-hidden="true"
        className="h-3.5 w-3.5 shrink-0 animate-spin motion-reduce:animate-none"
      />
      {label ? <span>{label}</span> : null}
    </span>
  );
}
