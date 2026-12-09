import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  KeyRound,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  UserX,
} from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/common/page-header';
import { PageContainer } from '@/components/layout/page-container';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PageLoader } from '@/components/ui/loading';
import { AdminConfirmDialog } from '../components/AdminConfirmDialog';
import {
  PlatformRoleBadge,
  UserStatusBadge,
  WorkspaceRoleBadge,
} from '../components/UserStatusBadge';
import { useAdminPermissions } from '../hooks/useAdminPermissions';
import {
  assignAdminUserRoles,
  fetchAdminRoles,
  fetchAdminUserDetail,
  revokeAdminUserSessions,
  updateAdminUserMetadata,
  updateAdminUserStatus,
} from '../services/adminApi';
import type { AdminRoleItem, AdminUserDetail } from '../types/admin';

export function AdminUserDetailsPage() {
  const { userId = '' } = useParams<{ userId: string }>();
  const { user: actor, isOwner, can } = useAdminPermissions();

  const [detail, setDetail] = useState<AdminUserDetail | null>(null);
  const [roles, setRoles] = useState<AdminRoleItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [nameDraft, setNameDraft] = useState('');
  const [wsNameDraft, setWsNameDraft] = useState('');
  const [verifiedDraft, setVerifiedDraft] = useState(false);
  const [selectedPlatformRoles, setSelectedPlatformRoles] = useState<string[]>([]);
  const [selectedWorkspaceRoleSlug, setSelectedWorkspaceRoleSlug] = useState<string>('');

  const [savingMeta, setSavingMeta] = useState(false);
  const [savingRoles, setSavingRoles] = useState(false);
  const [statusDialogOpen, setStatusDialogOpen] = useState(false);
  const [statusBusy, setStatusBusy] = useState(false);
  const [revokeDialogOpen, setRevokeDialogOpen] = useState(false);
  const [revokeBusy, setRevokeBusy] = useState(false);

  const load = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setError(null);
    try {
      const [userRes, rolesRes] = await Promise.all([
        fetchAdminUserDetail(userId),
        can('roles.read') ? fetchAdminRoles() : Promise.resolve([]),
      ]);
      setDetail(userRes);
      setRoles(rolesRes);
      setNameDraft(userRes.name);
      setWsNameDraft(userRes.workspace_name);
      setVerifiedDraft(userRes.is_verified);
      setSelectedPlatformRoles(userRes.platform_roles);
      const wsAssignment = userRes.role_assignments.find((a) => a.scope === 'WORKSPACE');
      setSelectedWorkspaceRoleSlug(wsAssignment?.role_slug ?? '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load user details');
    } finally {
      setLoading(false);
    }
  }, [userId, can]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading && !detail) {
    return <PageLoader variant="detail" label="Loading user governance record" />;
  }

  if (error || !detail) {
    return (
      <PageContainer>
        <Card className="bg-sidebar p-6 space-y-3">
          <div className="flex items-center gap-2 text-destructive text-sm font-medium">
            <AlertCircle className="h-4 w-4" />
            <span>{error ?? 'User record unavailable'}</span>
          </div>
          <Button asChild variant="outline" size="sm">
            <Link to="/admin/users">Back to Users</Link>
          </Button>
        </Card>
      </PageContainer>
    );
  }

  const isSelf = actor?.id === detail.id;
  const targetIsProtectedOwner = detail.platform_role === 'OWNER' && !isOwner;
  const platformRolesCatalog = roles.filter((r) => r.scope === 'PLATFORM' && r.is_active);
  const workspaceRolesCatalog = roles.filter((r) => r.scope === 'WORKSPACE' && r.is_active);

  async function handleSaveMetadata() {
    if (!detail) return;
    setSavingMeta(true);
    try {
      const updated = await updateAdminUserMetadata(detail.id, {
        name: nameDraft.trim() || detail.name,
        workspace_name: wsNameDraft.trim() || detail.workspace_name,
        is_verified: verifiedDraft,
      });
      setDetail(updated);
      toast.success('User metadata updated');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to update metadata');
    } finally {
      setSavingMeta(false);
    }
  }

  async function handleSaveRoles() {
    if (!detail) return;
    setSavingRoles(true);
    try {
      const payloadRoles =
        selectedPlatformRoles.length > 0 ? selectedPlatformRoles : ['platform_user'];
      const updated = await assignAdminUserRoles(detail.id, {
        platform_role_slugs: isSelf ? undefined : payloadRoles,
        workspace_role_slug: selectedWorkspaceRoleSlug || undefined,
      });
      setDetail(updated);
      setSelectedPlatformRoles(updated.platform_roles);
      const wsAssignment = updated.role_assignments.find((a) => a.scope === 'WORKSPACE');
      setSelectedWorkspaceRoleSlug(wsAssignment?.role_slug ?? selectedWorkspaceRoleSlug);
      toast.success('Role assignments updated & active sessions invalidated');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to update roles');
    } finally {
      setSavingRoles(false);
    }
  }

  async function handleToggleStatus(reason: string) {
    if (!detail) return;
    setStatusBusy(true);
    try {
      const updated = await updateAdminUserStatus(detail.id, {
        is_active: !detail.is_active,
        reason,
      });
      setDetail(updated);
      setStatusDialogOpen(false);
      toast.success(
        updated.is_active ? 'Account reactivated' : 'Account suspended & sessions revoked',
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to change account status');
    } finally {
      setStatusBusy(false);
    }
  }

  async function handleRevokeSessions() {
    if (!detail) return;
    setRevokeBusy(true);
    try {
      const res = await revokeAdminUserSessions(detail.id);
      setRevokeDialogOpen(false);
      toast.success(`Sessions revoked (auth v${res.auth_version})`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to revoke sessions');
    } finally {
      setRevokeBusy(false);
    }
  }

  return (
    <PageContainer className="space-y-6">
      <PageHeader
        eyebrow="Account Governance"
        title={detail.name}
        description={detail.email}
        actions={
          <Button asChild variant="outline" size="sm">
            <Link to="/admin/users">
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>All Users</span>
            </Link>
          </Button>
        }
      />

      {/* Account Identity & Metadata-Only Notice */}
      <Card className="bg-sidebar p-4 sm:p-6 space-y-4 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <PlatformRoleBadge role={detail.platform_role} />
            <WorkspaceRoleBadge role={detail.workspace_role} />
            <UserStatusBadge isActive={detail.is_active} suspendedAt={detail.suspended_at} />
            <Badge variant="elevated" className="font-mono text-[10px]">
              {detail.is_verified ? 'Verified' : 'Unverified'}
            </Badge>
          </div>
          <span className="font-mono text-[11px] text-muted-foreground">
            ID: {detail.id}
          </span>
        </div>

        <div className="rounded-lg border border-border-subtle bg-surface/60 px-3.5 py-2.5 text-xs text-secondary-foreground flex items-start gap-2.5">
          <ShieldCheck className="h-4 w-4 text-info shrink-0 mt-0.5" />
          <span>
            Privacy boundary enforced: administrators view account metadata and RBAC state only. Private conversations, memories, knowledge documents, tasks, and API keys are never exposed here.
          </span>
        </div>

        {detail.suspended_reason && (
          <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive">
            Suspension reason: {detail.suspended_reason}
          </div>
        )}
      </Card>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Permitted Metadata Editor */}
        <Card className="bg-sidebar p-4 sm:p-6 space-y-4 min-w-0">
          <h2 className="text-sm font-medium text-foreground">Account Metadata</h2>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="admin-user-name">Full Name</Label>
              <Input
                id="admin-user-name"
                value={nameDraft}
                disabled={!can('users.update') || targetIsProtectedOwner}
                onChange={(e) => setNameDraft(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="admin-user-ws">Workspace Title</Label>
              <Input
                id="admin-user-ws"
                value={wsNameDraft}
                disabled={!can('users.update') || targetIsProtectedOwner}
                onChange={(e) => setWsNameDraft(e.target.value)}
              />
            </div>
            <label className="flex items-center gap-2.5 text-xs text-foreground pt-1">
              <Checkbox
                checked={verifiedDraft}
                disabled={!can('users.update') || targetIsProtectedOwner}
                onCheckedChange={(v) => setVerifiedDraft(Boolean(v))}
              />
              <span>Email verified</span>
            </label>
          </div>
          {can('users.update') && (
            <div className="flex justify-end">
              <Button
                type="button"
                size="sm"
                disabled={savingMeta || targetIsProtectedOwner}
                onClick={() => void handleSaveMetadata()}
              >
                {savingMeta && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>Save Metadata</span>
              </Button>
            </div>
          )}
        </Card>

        {/* Role Assignment */}
        <Card className="bg-sidebar p-4 sm:p-6 space-y-4 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-medium text-foreground">Platform Role Assignment</h2>
              <p className="text-xs text-secondary-foreground">
                Changes immediately increment token auth_version.
              </p>
            </div>
            <KeyRound className="h-4 w-4 text-primary shrink-0" />
          </div>

          {isSelf && (
            <div className="rounded-lg border border-warning/30 bg-warning/10 p-2.5 text-xs text-warning">
              Self-modification guard: you cannot alter your own platform roles.
            </div>
          )}

          <div className="space-y-2">
            {platformRolesCatalog.map((r) => {
              const checked = selectedPlatformRoles.includes(r.slug);
              const ownerOnlyRole =
                (r.slug === 'platform_owner' || r.slug === 'platform_admin') && !isOwner;
              const disabled =
                !can('roles.assign') ||
                isSelf ||
                targetIsProtectedOwner ||
                ownerOnlyRole;
              return (
                <label
                  key={r.id}
                  className="flex items-start gap-2.5 rounded-lg border border-border-subtle bg-surface/60 p-2.5 text-xs"
                >
                  <Checkbox
                    checked={checked}
                    disabled={disabled}
                    onCheckedChange={(val) => {
                      const on = Boolean(val);
                      setSelectedPlatformRoles((prev) =>
                        on
                          ? Array.from(new Set([...prev, r.slug]))
                          : prev.filter((s) => s !== r.slug),
                      );
                    }}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-medium text-foreground">{r.name}</span>
                      <span className="font-mono text-[10px] text-muted-foreground">
                        ({r.slug})
                      </span>
                    </div>
                    <p className="text-[11px] text-secondary-foreground">{r.description}</p>
                  </div>
                </label>
              );
            })}
          </div>

          {workspaceRolesCatalog.length > 0 && (
            <div className="space-y-1.5 border-t border-border-subtle pt-3">
              <Label htmlFor="admin-ws-role-select">
                Workspace Role ({detail.workspace_name})
              </Label>
              <select
                id="admin-ws-role-select"
                value={selectedWorkspaceRoleSlug}
                disabled={!can('roles.assign') || targetIsProtectedOwner}
                onChange={(e) => setSelectedWorkspaceRoleSlug(e.target.value)}
                className="h-9 w-full min-w-0 max-w-full rounded-lg border border-border bg-surface px-3 text-xs text-foreground focus:border-primary focus:outline-none disabled:opacity-60"
              >
                <option value="">Keep current ({detail.workspace_role})</option>
                {workspaceRolesCatalog.map((wr) => (
                  <option key={wr.id} value={wr.slug}>
                    {wr.name} ({wr.slug})
                  </option>
                ))}
              </select>
            </div>
          )}

          {can('roles.assign') && (
            <div className="flex justify-end">
              <Button
                type="button"
                size="sm"
                disabled={savingRoles || targetIsProtectedOwner || (isSelf && !selectedWorkspaceRoleSlug)}
                onClick={() => void handleSaveRoles()}
              >
                {savingRoles && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>Apply Role Assignments</span>
              </Button>
            </div>
          )}
        </Card>
      </div>

      {/* Security & Session Controls */}
      {can('users.suspend') && (
        <Card className="bg-sidebar p-4 sm:p-6 space-y-4 min-w-0">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-warning" />
            <h2 className="text-sm font-medium text-foreground">
              Security &amp; Session Controls
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={targetIsProtectedOwner}
              onClick={() => setRevokeDialogOpen(true)}
            >
              Revoke Active Sessions
            </Button>

            <Button
              type="button"
              variant={detail.is_active ? 'destructive' : 'default'}
              size="sm"
              disabled={isSelf || targetIsProtectedOwner}
              onClick={() => setStatusDialogOpen(true)}
            >
              {detail.is_active ? (
                <>
                  <UserX className="h-3.5 w-3.5" />
                  <span>Suspend Account</span>
                </>
              ) : (
                <>
                  <UserCheck className="h-3.5 w-3.5" />
                  <span>Reactivate Account</span>
                </>
              )}
            </Button>
          </div>
        </Card>
      )}

      {/* Effective Permissions Preview */}
      <Card className="bg-sidebar p-4 sm:p-6 space-y-3 min-w-0">
        <h2 className="text-sm font-medium text-foreground">
          Server-Resolved Effective Permissions ({detail.permissions.length})
        </h2>
        <div className="flex flex-wrap gap-1.5">
          {detail.permissions.map((perm) => (
            <Badge key={perm} variant="elevated" className="font-mono text-[10px]">
              {perm}
            </Badge>
          ))}
        </div>
      </Card>

      <AdminConfirmDialog
        open={statusDialogOpen}
        onOpenChange={setStatusDialogOpen}
        title={detail.is_active ? `Suspend ${detail.email}?` : `Reactivate ${detail.email}?`}
        description={
          detail.is_active
            ? 'Suspending this account immediately revokes all active sessions and blocks protected API requests without deleting user data.'
            : 'Reactivating allows the user to authenticate again.'
        }
        confirmLabel={detail.is_active ? 'Confirm Suspension' : 'Confirm Reactivation'}
        destructive={detail.is_active}
        requireReason
        loading={statusBusy}
        onConfirm={handleToggleStatus}
      />

      <AdminConfirmDialog
        open={revokeDialogOpen}
        onOpenChange={setRevokeDialogOpen}
        title={`Revoke sessions for ${detail.email}?`}
        description="This immediately invalidates all existing access JWTs and revokes active refresh tokens."
        confirmLabel="Revoke Sessions"
        destructive
        loading={revokeBusy}
        onConfirm={handleRevokeSessions}
      />
    </PageContainer>
  );
}
