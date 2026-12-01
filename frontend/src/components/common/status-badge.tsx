import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

type StatusTone = 'success' | 'warning' | 'destructive' | 'info' | 'active' | 'neutral';

interface StatusBadgeProps {
  label: string;
  tone?: StatusTone;
  pulse?: boolean;
  className?: string;
}

const toneVariantMap = {
  success: 'success',
  warning: 'warning',
  destructive: 'destructive',
  info: 'info',
  active: 'default',
  neutral: 'secondary',
} as const;

const dotColorMap: Record<StatusTone, string> = {
  success: 'bg-success',
  warning: 'bg-warning',
  destructive: 'bg-destructive',
  info: 'bg-info',
  active: 'bg-primary',
  neutral: 'bg-muted-foreground',
};

/**
 * Semantic status indicator with optional subtle activity dot.
 */
export function StatusBadge({
  label,
  tone = 'neutral',
  pulse = false,
  className,
}: StatusBadgeProps) {
  return (
    <Badge variant={toneVariantMap[tone]} className={cn('font-mono text-[11px]', className)}>
      <span
        className={cn(
          'h-1.5 w-1.5 rounded-full',
          dotColorMap[tone],
          pulse && 'animate-pulse'
        )}
      />
      <span>{label}</span>
    </Badge>
  );
}
