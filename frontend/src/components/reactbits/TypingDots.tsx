import { cn } from '@/lib/utils';

interface TypingDotsProps {
  className?: string;
}

/**
 * Minimal sage-accented indicator shown while Kairo simulates streaming a response.
 */
export function TypingDots({ className }: TypingDotsProps) {
  return (
    <span className={cn('inline-flex items-center gap-1', className)} aria-label="Generating response">
      <span className="h-1.5 w-1.5 rounded-full bg-primary animate-pulse" />
      <span
        className="h-1.5 w-1.5 rounded-full bg-primary animate-pulse"
        style={{ animationDelay: '180ms' }}
      />
      <span
        className="h-1.5 w-1.5 rounded-full bg-primary animate-pulse"
        style={{ animationDelay: '360ms' }}
      />
    </span>
  );
}
