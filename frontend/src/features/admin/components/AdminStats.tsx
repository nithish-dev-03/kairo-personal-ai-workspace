import type { LucideIcon } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';

export interface AdminStatItem {
  label: string;
  value: string | number;
  hint?: string;
  icon: LucideIcon;
  tone?: 'primary' | 'info' | 'success' | 'warning' | 'destructive';
}

const TONE_CLASSES: Record<NonNullable<AdminStatItem['tone']>, string> = {
  primary: 'bg-primary-muted text-primary',
  info: 'bg-info/15 text-info',
  success: 'bg-success/15 text-success',
  warning: 'bg-warning/15 text-warning',
  destructive: 'bg-destructive/15 text-destructive',
};

export function AdminStats({ items }: { items: AdminStatItem[] }) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {items.map((item) => {
        const Icon = item.icon;
        const toneClass = TONE_CLASSES[item.tone ?? 'primary'];
        return (
          <Card key={item.label} className="bg-sidebar p-4 sm:p-5 min-w-0 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-secondary-foreground truncate">
                {item.label}
              </span>
              <span
                className={cn(
                  'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                  toneClass,
                )}
              >
                <Icon className="h-4 w-4" />
              </span>
            </div>
            <div className="font-mono text-2xl font-semibold tracking-tight text-foreground">
              {item.value}
            </div>
            {item.hint && (
              <p className="text-[11px] text-muted-foreground truncate">{item.hint}</p>
            )}
          </Card>
        );
      })}
    </div>
  );
}
