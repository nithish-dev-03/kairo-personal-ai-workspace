import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface PageHeaderProps {
  eyebrow?: string;
  eyebrowIcon?: ReactNode;
  title: string;
  description?: string;
  actions?: ReactNode;
  className?: string;
}

/**
 * Consistent page header shared across workspace modules.
 */
export function PageHeader({
  eyebrow,
  eyebrowIcon,
  title,
  description,
  actions,
  className,
}: PageHeaderProps) {
  return (
    <div
      className={cn(
        'flex flex-col gap-3 pb-4 border-b border-border-subtle md:flex-row md:items-end md:justify-between',
        className
      )}
    >
      <div className="min-w-0 space-y-1">
        {eyebrow && (
          <div className="flex items-center gap-1.5 text-primary font-mono text-[11px] uppercase tracking-wider">
            {eyebrowIcon}
            <span className="truncate">{eyebrow}</span>
          </div>
        )}
        <h1 className="text-xl sm:text-2xl font-semibold tracking-[-0.015em] text-foreground break-words">
          {title}
        </h1>
        {description && (
          <p className="text-[13px] sm:text-sm text-secondary-foreground max-w-2xl">
            {description}
          </p>
        )}
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2 w-full md:w-auto md:shrink-0">
          {actions}
        </div>
      )}
    </div>
  );
}
