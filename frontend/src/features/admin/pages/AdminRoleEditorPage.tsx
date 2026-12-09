import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AlertCircle, ArrowLeft, Loader2, Lock } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/common/page-header';
import { PageContainer } from '@/components/layout/page-container';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PageLoader } from '@/components/ui/loading';
import { Switch } from '@/components/ui/switch';
import { PermissionMatrix } from '../components/PermissionMatrix';
import { ScopeBadge } from '../components/UserStatusBadge';
import { useAdminPermissions } from '../hooks/useAdminPermissions';
import {
  createAdminRole,
  fetchAdminPermissions,
  fetchAdminRole,
  updateAdminRole,
  updateAdminRolePermissions,
} from '../services/adminApi';
import type { AdminPermissionItem, AdminRoleItem, AdminScope } from '../types/admin';

export function AdminRoleEditorPage() {
  const { roleId } = useParams<{ roleId?: string }>();
  const navigate = useNavigate();
  const isNew = !roleId;
  const { permissions: actorPermissions, isOwner, can } = useAdminPermissions();

  const [role, setRole] = useState<AdminRoleItem | null>(null);
  const [catalog, setCatalog] = useState<AdminPermissionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [description, setDescription] = useState('');
  const [scope, setScope] = useState<AdminScope>('PLATFORM');
  const [isActive, setIsActive] = useState(true);
  const [selectedPerms, setSelectedPerms] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [permsRes, roleRes] = await Promise.all([
        fetchAdminPermissions(),
        roleId ? fetchAdminRole(roleId) : Promise.resolve(null),
      ]);
      setCatalog(permsRes);
      if (roleRes) {
        setRole(roleRes);
        setName(roleRes.name);
        setSlug(roleRes.slug);
        setDescription(roleRes.description);
        setScope(roleRes.scope);
        setIsActive(roleRes.is_active);
        setSelectedPerms(roleRes.permissions);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load role details');
    } finally {
      setLoading(false);
    }
  }, [roleId]);

  useEffect(() => {
    void load();
  }, [load]);

  function handleScopeChange(nextScope: AdminScope) {
    setScope(nextScope);
    // Clear permissions from the other scope to avoid cross-scope selection
    const validForScope = new Set(
      catalog.filter((p) => p.scope === nextScope).map((p) => p.slug),
    );
    setSelectedPerms((prev) => prev.filter((p) => validForScope.has(p)));
  }

  function handleTogglePerm(permSlug: string, checked: boolean) {
    setSelectedPerms((prev) =>
      checked ? Array.from(new Set([...prev, permSlug])) : prev.filter((s) => s !== permSlug),
    );
  }

  async function handleSave() {
    if (name.trim().length < 2) {
      toast.error('Role name must be at least 2 characters');
      return;
    }
    setSaving(true);
    try {
      if (isNew) {
        const created = await createAdminRole({
          name: name.trim(),
          slug: slug.trim() || undefined,
          description: description.trim(),
          scope,
          permission_slugs: selectedPerms,
        });
        toast.success(`Created role '${created.name}'`);
        navigate(`/admin/roles/${created.id}`, { replace: true });
      } else if (role) {
        if (role.is_system) return;
        const updatedMeta = await updateAdminRole(role.id, {
          name: name.trim(),
          description: description.trim(),
          is_active: isActive,
          expected_version: role.version,
        });
        const updatedFinal = can('permissions.manage')
          ? await updateAdminRolePermissions(role.id, selectedPerms)
          : updatedMeta;
        setRole(updatedFinal);
        setSelectedPerms(updatedFinal.permissions);
        toast.success('Role configuration saved');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to save role');
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <PageLoader variant="detail" label="Loading role editor" />;
  }

  if (error) {
    return (
      <PageContainer>
        <Card className="bg-sidebar p-6 space-y-3">
          <div className="flex items-center gap-2 text-destructive text-sm font-medium">
            <AlertCircle className="h-4 w-4" />
            <span>{error}</span>
          </div>
          <Button asChild variant="outline" size="sm">
            <Link to="/admin/roles">Back to Roles</Link>
          </Button>
        </Card>
      </PageContainer>
    );
  }

  const readOnlySystem = Boolean(role?.is_system);

  return (
    <PageContainer className="space-y-6">
      <PageHeader
        eyebrow="RBAC Editor"
        title={isNew ? 'Create Custom Role' : role?.name ?? 'Role Details'}
        description={
          readOnlySystem
            ? 'System roles are immutable to guarantee platform security invariants.'
            : 'Configure role metadata and strictly scope-matched permissions.'
        }
        actions={
          <Button asChild variant="outline" size="sm">
            <Link to="/admin/roles">
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>All Roles</span>
            </Link>
          </Button>
        }
      />

      <Card className="bg-sidebar p-4 sm:p-6 space-y-4 min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <ScopeBadge scope={scope} />
          {readOnlySystem && (
            <Badge variant="warning" className="gap-1 text-[10px]">
              <Lock className="h-2.5 w-2.5" />
              Protected System Role
            </Badge>
          )}
          {role && (
            <Badge variant="elevated" className="font-mono text-[10px]">
              v{role.version} · {role.assignment_count} assigned
            </Badge>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="role-name">Role Name</Label>
            <Input
              id="role-name"
              value={name}
              disabled={readOnlySystem}
              onChange={(e) => setName(e.target.value)}
              placeholder="Security Auditor"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="role-slug">Slug Identifier</Label>
            <Input
              id="role-slug"
              value={slug}
              disabled={!isNew}
              onChange={(e) => setSlug(e.target.value)}
              placeholder="auto_generated_from_name"
            />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="role-desc">Description</Label>
            <Input
              id="role-desc"
              value={description}
              disabled={readOnlySystem}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe the scope and responsibility of this role"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="role-scope">Authorization Scope</Label>
            <select
              id="role-scope"
              value={scope}
              disabled={!isNew}
              onChange={(e) => handleScopeChange(e.target.value as AdminScope)}
              className="h-9 w-full min-w-0 max-w-full rounded-lg border border-border bg-sidebar px-3 text-sm text-foreground focus:border-primary focus:outline-none disabled:opacity-60"
            >
              <option value="PLATFORM">PLATFORM (Kairo-wide admin permissions)</option>
              <option value="WORKSPACE">WORKSPACE (Tenant-scoped permissions)</option>
            </select>
          </div>
          {!isNew && (
            <div className="flex items-center justify-between rounded-lg border border-border-subtle bg-surface/60 px-3 py-2">
              <div>
                <p className="text-xs font-medium text-foreground">Role Active</p>
                <p className="text-[11px] text-secondary-foreground">
                  Deactivating revokes permissions from assigned users.
                </p>
              </div>
              <Switch
                checked={isActive}
                disabled={readOnlySystem}
                onCheckedChange={setIsActive}
              />
            </div>
          )}
        </div>
      </Card>

      <Card className="bg-sidebar p-4 sm:p-6 space-y-4 min-w-0">
        <div>
          <h2 className="text-sm font-medium text-foreground">
            {scope === 'PLATFORM' ? 'Platform Permissions' : 'Workspace Permissions'} (
            {selectedPerms.length} selected)
          </h2>
          <p className="text-xs text-secondary-foreground">
            Cross-scope permissions are filtered out automatically to prevent privilege leakage.
          </p>
        </div>

        <PermissionMatrix
          permissions={catalog}
          scope={scope}
          selectedSlugs={selectedPerms}
          onToggle={handleTogglePerm}
          readOnly={readOnlySystem || (!isNew && !can('permissions.manage'))}
          actorPermissions={actorPermissions}
          isOwner={isOwner}
        />

        {!readOnlySystem && (
          <div className="flex justify-end pt-2">
            <Button type="button" disabled={saving} onClick={() => void handleSave()}>
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>{isNew ? 'Create Role' : 'Save Changes'}</span>
            </Button>
          </div>
        )}
      </Card>
    </PageContainer>
  );
}
