import { Lock } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { cn } from '@/lib/utils';
import type { AdminPermissionItem, AdminScope } from '../types/admin';

interface PermissionMatrixProps {
  permissions: AdminPermissionItem[];
  scope: AdminScope;
  selectedSlugs: string[];
  onToggle?: (slug: string, checked: boolean) => void;
  readOnly?: boolean;
  actorPermissions?: Set<string>;
  isOwner?: boolean;
}

export function PermissionMatrix({
  permissions,
  scope,
  selectedSlugs,
  onToggle,
  readOnly = false,
  actorPermissions,
  isOwner = false,
}: PermissionMatrixProps) {
  const scoped = permissions.filter((p) => p.scope === scope);
  const selectedSet = new Set(selectedSlugs);

  return (
    <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
      {scoped.map((perm) => {
        const checked = selectedSet.has(perm.slug);
        const blockedByPrivilege =
          scope === 'PLATFORM' &&
          !isOwner &&
          (perm.is_protected ||
            (actorPermissions ? !actorPermissions.has(perm.slug) : false));
        const disabled = readOnly || blockedByPrivilege;

        return (
          <label
            key={perm.id}
            className={cn(
              'flex items-start gap-3 rounded-lg border p-3 transition-colors min-w-0',
              checked
                ? 'border-primary/50 bg-primary-muted/25'
                : 'border-border-subtle bg-surface/60',
              disabled ? 'opacity-75 cursor-default' : 'cursor-pointer hover:border-border',
            )}
          >
            <Checkbox
              checked={checked}
              disabled={disabled}
              aria-label={perm.slug}
              onCheckedChange={(val) => onToggle?.(perm.slug, Boolean(val))}
              className="mt-0.5 shrink-0"
            />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-mono text-xs font-medium text-foreground break-all">
                  {perm.slug}
                </span>
                {perm.is_protected && (
                  <Badge variant="warning" className="gap-1 text-[10px]">
                    <Lock className="h-2.5 w-2.5" />
                    Protected
                  </Badge>
                )}
              </div>
              <p className="text-xs text-secondary-foreground leading-relaxed">
                {perm.description}
              </p>
            </div>
          </label>
        );
      })}
    </div>
  );
}
