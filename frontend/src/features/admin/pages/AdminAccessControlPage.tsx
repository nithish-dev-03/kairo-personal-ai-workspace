import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, Check, Lock } from 'lucide-react';
import { PageHeader } from '@/components/common/page-header';
import { PageContainer } from '@/components/layout/page-container';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { PageLoader } from '@/components/ui/loading';
import { cn } from '@/lib/utils';
import { ScopeBadge } from '../components/UserStatusBadge';
import { fetchAdminPermissions, fetchAdminRoles } from '../services/adminApi';
import type { AdminPermissionItem, AdminRoleItem, AdminScope } from '../types/admin';

export function AdminAccessControlPage() {
  const [roles, setRoles] = useState<AdminRoleItem[]>([]);
  const [permissions, setPermissions] = useState<AdminPermissionItem[]>([]);
  const [scopeTab, setScopeTab] = useState<AdminScope>('PLATFORM');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [r, p] = await Promise.all([fetchAdminRoles(), fetchAdminPermissions()]);
      setRoles(r);
      setPermissions(p);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load access matrix');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading && roles.length === 0) {
    return <PageLoader variant="list" label="Loading access control matrix" />;
  }

  if (error) {
    return (
      <PageContainer>
        <Card className="bg-sidebar p-6 space-y-3">
          <div className="flex items-center gap-2 text-destructive text-sm font-medium">
            <AlertCircle className="h-4 w-4" />
            <span>{error}</span>
          </div>
          <Button type="button" size="sm" onClick={() => void load()}>
            Retry
          </Button>
        </Card>
      </PageContainer>
    );
  }

  const scopedRoles = roles.filter((r) => r.scope === scopeTab);
  const scopedPerms = permissions.filter((p) => p.scope === scopeTab);

  return (
    <PageContainer className="space-y-6">
      <PageHeader
        eyebrow="Authorization Matrix"
        title="Access Control Overview"
        description="Side-by-side matrix comparing effective permission grants across platform and workspace roles."
        actions={
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant={scopeTab === 'PLATFORM' ? 'default' : 'outline'}
              onClick={() => setScopeTab('PLATFORM')}
            >
              Platform Scope
            </Button>
            <Button
              type="button"
              size="sm"
              variant={scopeTab === 'WORKSPACE' ? 'default' : 'outline'}
              onClick={() => setScopeTab('WORKSPACE')}
            >
              Workspace Scope
            </Button>
          </div>
        }
      />

      <Card className="bg-sidebar overflow-hidden min-w-0">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border bg-surface/60">
              <tr>
                <th className="px-4 py-3 font-mono text-[11px] uppercase tracking-wider text-muted-foreground min-w-[220px]">
                  Permission ({scopeTab})
                </th>
                {scopedRoles.map((role) => (
                  <th
                    key={role.id}
                    className="px-3 py-3 text-center font-medium text-foreground min-w-[110px]"
                  >
                    <Link
                      to={`/admin/roles/${role.id}`}
                      className="hover:text-primary transition-colors block"
                    >
                      <span className="block truncate">{role.name}</span>
                      <span className="font-mono text-[10px] text-muted-foreground">
                        {role.is_system ? 'system' : 'custom'}
                      </span>
                    </Link>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {scopedPerms.map((perm) => (
                <tr key={perm.id} className="hover:bg-surface-hover/40">
                  <td className="px-4 py-2.5">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-xs text-foreground">{perm.slug}</span>
                      {perm.is_protected && (
                        <Lock className="h-3 w-3 text-warning shrink-0" />
                      )}
                    </div>
                    <p className="text-[11px] text-muted-foreground">{perm.name}</p>
                  </td>
                  {scopedRoles.map((role) => {
                    const granted = role.permissions.includes(perm.slug);
                    return (
                      <td key={`${perm.id}-${role.id}`} className="px-3 py-2.5 text-center">
                        <span
                          className={cn(
                            'inline-flex h-6 w-6 items-center justify-center rounded-md',
                            granted
                              ? 'bg-primary-muted text-primary'
                              : 'bg-surface/40 text-muted-foreground/30',
                          )}
                        >
                          {granted ? <Check className="h-3.5 w-3.5" /> : '—'}
                        </span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-3 text-[11px] text-secondary-foreground">
          <div className="flex items-center gap-2">
            <ScopeBadge scope={scopeTab} />
            <span>Showing {scopedPerms.length} permissions across {scopedRoles.length} roles</span>
          </div>
          <Badge variant="elevated" className="gap-1 text-[10px]">
            <Lock className="h-2.5 w-2.5 text-warning" />
            Protected permissions require Platform Owner authority
          </Badge>
        </div>
      </Card>
    </PageContainer>
  );
}
