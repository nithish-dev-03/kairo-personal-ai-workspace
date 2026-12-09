import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, ChevronLeft, ChevronRight, Lock, Search } from 'lucide-react';
import { PageHeader } from '@/components/common/page-header';
import { PageContainer } from '@/components/layout/page-container';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { PageLoader } from '@/components/ui/loading';
import { fetchAdminAuditLogs } from '../services/adminApi';
import type { AdminAuditLogItem } from '../types/admin';

const PAGE_SIZE = 20;

export function AdminAuditLogsPage() {
  const [logs, setLogs] = useState<AdminAuditLogItem[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [search, setSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('');
  const [resourceFilter, setResourceFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAdminAuditLogs({
        offset,
        limit: PAGE_SIZE,
        search: appliedSearch,
        action: actionFilter,
        resource_type: resourceFilter,
      });
      setLogs(res.items);
      setTotal(res.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load audit logs');
    } finally {
      setLoading(false);
    }
  }, [offset, appliedSearch, actionFilter, resourceFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setOffset(0);
    setAppliedSearch(search);
  }

  if (loading && logs.length === 0 && !error) {
    return <PageLoader variant="list" label="Loading audit trail" />;
  }

  return (
    <PageContainer className="space-y-6">
      <PageHeader
        eyebrow="Security Audit"
        title="Audit Logs"
        description="Append-only governance log with automated secret redaction."
        actions={
          <Badge variant="elevated" className="gap-1.5 font-mono text-[10px]">
            <Lock className="h-3 w-3 text-info" />
            Append-Only &amp; Read-Only
          </Badge>
        }
      />

      <Card className="bg-sidebar p-4 min-w-0">
        <form
          onSubmit={handleSubmit}
          className="flex flex-col gap-3 lg:flex-row lg:items-center"
        >
          <div className="relative flex-1 min-w-0">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              aria-label="Search audit logs"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search action, resource type, or resource ID..."
              className="pl-9"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter by action"
              value={actionFilter}
              onChange={(e) => {
                setOffset(0);
                setActionFilter(e.target.value);
              }}
              className="h-9 rounded-lg border border-border bg-surface px-3 text-xs text-foreground focus:border-primary focus:outline-none"
            >
              <option value="">All Actions</option>
              <option value="OWNER_BOOTSTRAPPED">OWNER_BOOTSTRAPPED</option>
              <option value="USER_ROLES_UPDATED">USER_ROLES_UPDATED</option>
              <option value="USER_METADATA_UPDATED">USER_METADATA_UPDATED</option>
              <option value="USER_SUSPENDED">USER_SUSPENDED</option>
              <option value="USER_REACTIVATED">USER_REACTIVATED</option>
              <option value="USER_SESSIONS_REVOKED">USER_SESSIONS_REVOKED</option>
              <option value="ROLE_CREATED">ROLE_CREATED</option>
              <option value="ROLE_UPDATED">ROLE_UPDATED</option>
              <option value="ROLE_PERMISSIONS_UPDATED">ROLE_PERMISSIONS_UPDATED</option>
              <option value="ROLE_DELETED">ROLE_DELETED</option>
              <option value="PLATFORM_SETTINGS_UPDATED">PLATFORM_SETTINGS_UPDATED</option>
            </select>

            <select
              aria-label="Filter by resource"
              value={resourceFilter}
              onChange={(e) => {
                setOffset(0);
                setResourceFilter(e.target.value);
              }}
              className="h-9 rounded-lg border border-border bg-surface px-3 text-xs text-foreground focus:border-primary focus:outline-none"
            >
              <option value="">All Resources</option>
              <option value="user">user</option>
              <option value="user_roles">user_roles</option>
              <option value="user_session">user_session</option>
              <option value="role">role</option>
              <option value="platform_settings">platform_settings</option>
            </select>

            <Button type="submit" size="sm">
              Filter
            </Button>
          </div>
        </form>
      </Card>

      {error ? (
        <Card className="bg-sidebar p-6 space-y-3">
          <div className="flex items-center gap-2 text-destructive text-sm font-medium">
            <AlertCircle className="h-4 w-4" />
            <span>{error}</span>
          </div>
          <Button type="button" size="sm" onClick={() => void load()}>
            Retry
          </Button>
        </Card>
      ) : (
        <Card className="bg-sidebar overflow-hidden min-w-0">
          {logs.length === 0 ? (
            <div className="p-8 text-center text-sm text-secondary-foreground">
              No audit log entries match the selected filters.
            </div>
          ) : (
            <div className="divide-y divide-border-subtle">
              {logs.map((log) => (
                <div key={log.id} className="p-4 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="info" className="font-mono text-[10px]">
                        {log.action}
                      </Badge>
                      <Badge variant="elevated" className="font-mono text-[10px]">
                        {log.resource_type}
                      </Badge>
                      <span className="text-foreground">
                        Actor: {log.actor_email ?? 'CLI / System'}
                      </span>
                      {log.target_email && (
                        <span className="text-secondary-foreground">
                          Target: {log.target_email}
                        </span>
                      )}
                    </div>
                    <span className="font-mono text-[11px] text-muted-foreground">
                      {new Date(log.created_at).toLocaleString()}
                    </span>
                  </div>

                  {(log.old_values || log.new_values) && (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 pt-1">
                      {log.old_values && (
                        <div className="rounded-md border border-border-subtle bg-surface/60 p-2 font-mono text-[11px] text-secondary-foreground overflow-x-auto">
                          <span className="text-muted-foreground">Before: </span>
                          {JSON.stringify(log.old_values)}
                        </div>
                      )}
                      {log.new_values && (
                        <div className="rounded-md border border-border-subtle bg-surface/60 p-2 font-mono text-[11px] text-foreground overflow-x-auto">
                          <span className="text-muted-foreground">After: </span>
                          {JSON.stringify(log.new_values)}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3 text-xs text-secondary-foreground">
            <span>
              Showing {logs.length} of {total} audit entries
            </span>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={offset === 0 || loading}
                onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                <span>Previous</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={offset + PAGE_SIZE >= total || loading}
                onClick={() => setOffset(offset + PAGE_SIZE)}
              >
                <span>Next</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        </Card>
      )}
    </PageContainer>
  );
}
