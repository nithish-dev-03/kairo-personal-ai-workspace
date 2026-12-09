import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, Edit3, Lock, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/common/page-header';
import { PageContainer } from '@/components/layout/page-container';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { PageLoader } from '@/components/ui/loading';
import { AdminConfirmDialog } from '../components/AdminConfirmDialog';
import { ScopeBadge } from '../components/UserStatusBadge';
import { useAdminPermissions } from '../hooks/useAdminPermissions';
import { deleteAdminRole, fetchAdminRoles } from '../services/adminApi';
import type { AdminRoleItem } from '../types/admin';

export function AdminRolesPage() {
  const { can } = useAdminPermissions();
  const [roles, setRoles] = useState<AdminRoleItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AdminRoleItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchAdminRoles();
      setRoles(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load roles');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteAdminRole(deleteTarget.id);
      toast.success(`Deleted role '${deleteTarget.name}'`);
      setDeleteTarget(null);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to delete role');
    } finally {
      setDeleting(false);
    }
  }

  if (loading && roles.length === 0 && !error) {
    return <PageLoader variant="cards" label="Loading RBAC roles" />;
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

  const systemRoles = roles.filter((r) => r.is_system);
  const customRoles = roles.filter((r) => !r.is_system);

  return (
    <PageContainer className="space-y-6">
      <PageHeader
        eyebrow="RBAC Catalog"
        title="Roles & Permissions"
        description="System roles enforce core platform and workspace boundaries. Custom roles delegate scoped capabilities safely."
        actions={
          can('roles.create') ? (
            <Button asChild size="sm">
              <Link to="/admin/roles/new">
                <Plus className="h-3.5 w-3.5" />
                <span>Create Custom Role</span>
              </Link>
            </Button>
          ) : undefined
        }
      />

      {/* System Roles */}
      <div className="space-y-3">
        <h2 className="font-mono text-xs uppercase tracking-wider text-muted-foreground">
          Protected System Roles ({systemRoles.length})
        </h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {systemRoles.map((role) => (
            <Card key={role.id} className="bg-sidebar p-4 sm:p-5 space-y-3 min-w-0">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-medium text-foreground">{role.name}</h3>
                    <ScopeBadge scope={role.scope} />
                    <Badge variant="elevated" className="gap-1 text-[10px]">
                      <Lock className="h-2.5 w-2.5" />
                      System
                    </Badge>
                  </div>
                  <p className="font-mono text-[11px] text-muted-foreground">{role.slug}</p>
                </div>
                <span className="font-mono text-xs text-secondary-foreground">
                  {role.assignment_count} assigned
                </span>
              </div>
              <p className="text-xs text-secondary-foreground">{role.description}</p>
              <div className="flex items-center justify-between pt-1">
                <span className="font-mono text-[11px] text-muted-foreground">
                  {role.permissions.length} permission(s)
                </span>
                <Button asChild variant="outline" size="sm">
                  <Link to={`/admin/roles/${role.id}`}>Inspect</Link>
                </Button>
              </div>
            </Card>
          ))}
        </div>
      </div>

      {/* Custom Roles */}
      <div className="space-y-3">
        <h2 className="font-mono text-xs uppercase tracking-wider text-muted-foreground">
          Custom Roles ({customRoles.length})
        </h2>
        {customRoles.length === 0 ? (
          <Card className="bg-sidebar p-6 text-center text-xs text-secondary-foreground">
            No custom roles created yet.
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {customRoles.map((role) => (
              <Card key={role.id} className="bg-sidebar p-4 sm:p-5 space-y-3 min-w-0">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-medium text-foreground">{role.name}</h3>
                      <ScopeBadge scope={role.scope} />
                      <Badge
                        variant={role.is_active ? 'success' : 'destructive'}
                        className="text-[10px]"
                      >
                        {role.is_active ? 'Active' : 'Inactive'}
                      </Badge>
                    </div>
                    <p className="font-mono text-[11px] text-muted-foreground">{role.slug}</p>
                  </div>
                  <span className="font-mono text-xs text-secondary-foreground">
                    {role.assignment_count} assigned
                  </span>
                </div>
                <p className="text-xs text-secondary-foreground">
                  {role.description || 'No description provided.'}
                </p>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {role.permissions.length} permission(s) · v{role.version}
                  </span>
                  <div className="flex items-center gap-2">
                    <Button asChild variant="outline" size="sm">
                      <Link to={`/admin/roles/${role.id}`}>
                        <Edit3 className="h-3.5 w-3.5" />
                        <span>Configure</span>
                      </Link>
                    </Button>
                    {can('roles.delete') && (
                      <Button
                        type="button"
                        variant="destructive"
                        size="sm"
                        disabled={role.assignment_count > 0}
                        title={
                          role.assignment_count > 0
                            ? 'Unassign role before deleting'
                            : 'Delete custom role'
                        }
                        onClick={() => setDeleteTarget(role)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>

      <AdminConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title={`Delete custom role '${deleteTarget?.name ?? ''}'?`}
        description="This action permanently deletes the custom role definition and records an audit event."
        confirmLabel="Delete Role"
        destructive
        loading={deleting}
        onConfirm={handleConfirmDelete}
      />
    </PageContainer>
  );
}
