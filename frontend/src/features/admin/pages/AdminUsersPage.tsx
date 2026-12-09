import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, ChevronLeft, ChevronRight, Eye, Search } from 'lucide-react';
import { PageHeader } from '@/components/common/page-header';
import { PageContainer } from '@/components/layout/page-container';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { PageLoader } from '@/components/ui/loading';
import { PLATFORM_ROLES, type PlatformRole } from '@/types';
import {
  PlatformRoleBadge,
  UserStatusBadge,
  WorkspaceRoleBadge,
} from '../components/UserStatusBadge';
import { fetchAdminUsers } from '../services/adminApi';
import type { AdminUserSummary } from '../types/admin';

const PAGE_SIZE = 15;

export function AdminUsersPage() {
  const [users, setUsers] = useState<AdminUserSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [search, setSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'active' | 'suspended' | ''>('');
  const [roleFilter, setRoleFilter] = useState<PlatformRole | ''>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAdminUsers({
        offset,
        limit: PAGE_SIZE,
        search: appliedSearch,
        status: statusFilter,
        platform_role: roleFilter,
        sort_by: 'created_at',
        sort_dir: 'desc',
      });
      setUsers(res.items);
      setTotal(res.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load users');
    } finally {
      setLoading(false);
    }
  }, [offset, appliedSearch, statusFilter, roleFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    setOffset(0);
    setAppliedSearch(search);
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const currentPage = Math.floor(offset / PAGE_SIZE) + 1;

  if (loading && users.length === 0 && !error) {
    return <PageLoader variant="list" label="Loading user directory" />;
  }

  return (
    <PageContainer className="space-y-6">
      <PageHeader
        eyebrow="Account Directory"
        title="User Management"
        description="Inspect permitted account metadata, assign platform/workspace roles, suspend accounts, or revoke active sessions."
      />

      {/* Filters */}
      <Card className="bg-sidebar p-4 space-y-3 min-w-0">
        <form
          onSubmit={handleSearchSubmit}
          className="flex flex-col gap-3 lg:flex-row lg:items-center"
        >
          <div className="relative flex-1 min-w-0">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              aria-label="Search users"
              placeholder="Search by email, name, or workspace..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => {
                setOffset(0);
                setStatusFilter(e.target.value as 'active' | 'suspended' | '');
              }}
              className="h-9 rounded-lg border border-border bg-surface px-3 text-xs text-foreground focus:border-primary focus:outline-none"
            >
              <option value="">All Statuses</option>
              <option value="active">Active</option>
              <option value="suspended">Suspended</option>
            </select>

            <select
              aria-label="Filter by platform role"
              value={roleFilter}
              onChange={(e) => {
                setOffset(0);
                setRoleFilter(e.target.value as PlatformRole | '');
              }}
              className="h-9 rounded-lg border border-border bg-surface px-3 text-xs text-foreground focus:border-primary focus:outline-none"
            >
              <option value="">All Platform Roles</option>
              {PLATFORM_ROLES.map((roleOpt) => (
                <option key={roleOpt} value={roleOpt}>
                  {roleOpt}
                </option>
              ))}
            </select>

            <Button type="submit" size="sm">
              Search
            </Button>
          </div>
        </form>
      </Card>

      {error && (
        <Card className="bg-sidebar p-5 space-y-3">
          <div className="flex items-center gap-2 text-destructive text-sm font-medium">
            <AlertCircle className="h-4 w-4" />
            <span>{error}</span>
          </div>
          <Button type="button" size="sm" onClick={() => void load()}>
            Retry
          </Button>
        </Card>
      )}

      {!error && (
        <Card className="bg-sidebar overflow-hidden min-w-0">
          {users.length === 0 ? (
            <div className="p-8 text-center text-sm text-secondary-foreground">
              No matching user accounts found.
            </div>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border bg-surface/60 font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                    <tr>
                      <th className="px-4 py-3">User</th>
                      <th className="px-4 py-3">Workspace</th>
                      <th className="px-4 py-3">Platform Role</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Registered</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle">
                    {users.map((u) => (
                      <tr key={u.id} className="hover:bg-surface-hover/40 transition-colors">
                        <td className="px-4 py-3 min-w-0">
                          <div className="font-medium text-foreground">{u.name}</div>
                          <div className="font-mono text-[11px] text-secondary-foreground">
                            {u.email}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="text-foreground">{u.workspace_name}</div>
                          <WorkspaceRoleBadge role={u.workspace_role} />
                        </td>
                        <td className="px-4 py-3">
                          <PlatformRoleBadge role={u.platform_role} />
                        </td>
                        <td className="px-4 py-3">
                          <UserStatusBadge
                            isActive={u.is_active}
                            suspendedAt={u.suspended_at}
                          />
                        </td>
                        <td className="px-4 py-3 font-mono text-[11px] text-muted-foreground">
                          {new Date(u.created_at).toLocaleDateString()}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Button asChild variant="outline" size="sm">
                            <Link to={`/admin/users/${u.id}`}>
                              <Eye className="h-3.5 w-3.5" />
                              <span>Manage</span>
                            </Link>
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile Stacked Cards */}
              <div className="divide-y divide-border-subtle md:hidden">
                {users.map((u) => (
                  <div key={u.id} className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-foreground truncate">{u.name}</p>
                        <p className="font-mono text-[11px] text-secondary-foreground truncate">
                          {u.email}
                        </p>
                      </div>
                      <UserStatusBadge
                        isActive={u.is_active}
                        suspendedAt={u.suspended_at}
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <PlatformRoleBadge role={u.platform_role} />
                      <WorkspaceRoleBadge role={u.workspace_role} />
                    </div>
                    <div className="flex items-center justify-between pt-1">
                      <span className="font-mono text-[11px] text-muted-foreground truncate">
                        {u.workspace_name}
                      </span>
                      <Button asChild variant="outline" size="sm">
                        <Link to={`/admin/users/${u.id}`}>Manage</Link>
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {/* Pagination */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3 text-xs text-secondary-foreground">
            <span>
              Showing {users.length} of {total} users (Page {currentPage} of {totalPages})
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
