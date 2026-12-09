import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Loader2, Shield } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/common/page-header';
import { PageContainer } from '@/components/layout/page-container';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PageLoader } from '@/components/ui/loading';
import { Switch } from '@/components/ui/switch';
import {
  fetchAdminPlatformSettings,
  updateAdminPlatformSettings,
} from '../services/adminApi';
import type { AdminPlatformSettings } from '../types/admin';

export function AdminSettingsPage() {
  const [settings, setSettings] = useState<AdminPlatformSettings | null>(null);
  const [allowReg, setAllowReg] = useState(true);
  const [requireVerifiedBoot, setRequireVerifiedBoot] = useState(true);
  const [retentionDays, setRetentionDays] = useState(90);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchAdminPlatformSettings();
      setSettings(data);
      setAllowReg(data.allow_public_registration);
      setRequireVerifiedBoot(data.require_verified_owner_bootstrap);
      setRetentionDays(data.audit_retention_days);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load platform settings');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleSave() {
    setSaving(true);
    try {
      const updated = await updateAdminPlatformSettings({
        allow_public_registration: allowReg,
        require_verified_owner_bootstrap: requireVerifiedBoot,
        audit_retention_days: retentionDays,
      });
      setSettings(updated);
      toast.success('Platform settings saved');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to save platform settings');
    } finally {
      setSaving(false);
    }
  }

  if (loading && !settings) {
    return <PageLoader variant="settings" label="Loading platform settings" />;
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

  return (
    <PageContainer className="space-y-6">
      <PageHeader
        eyebrow="Owner Governance"
        title="Platform Settings"
        description="Highest-privilege security and registration policy controls restricted to Platform Owners."
      />

      <Card className="bg-sidebar p-4 sm:p-6 space-y-5 min-w-0 max-w-2xl">
        <div className="flex items-center gap-2 border-b border-border-subtle pb-3">
          <Shield className="h-4 w-4 text-primary" />
          <h2 className="text-sm font-medium text-foreground">
            Registration &amp; Security Policy
          </h2>
        </div>

        <div className="flex items-center justify-between gap-4 rounded-lg border border-border-subtle bg-surface/60 p-3.5">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-foreground">Allow Public Registration</p>
            <p className="text-[11px] text-secondary-foreground">
              New accounts always register as platform USER with Owner membership only in their own workspace.
            </p>
          </div>
          <Switch checked={allowReg} onCheckedChange={setAllowReg} />
        </div>

        <div className="flex items-center justify-between gap-4 rounded-lg border border-border-subtle bg-surface/60 p-3.5">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-foreground">
              Require Verified Account for Owner Bootstrap
            </p>
            <p className="text-[11px] text-secondary-foreground">
              Enforces email verification before CLI Owner provisioning can promote an account.
            </p>
          </div>
          <Switch checked={requireVerifiedBoot} onCheckedChange={setRequireVerifiedBoot} />
        </div>

        <div className="space-y-1.5 max-w-xs">
          <Label htmlFor="admin-retention-days">Audit Log Retention (Days)</Label>
          <Input
            id="admin-retention-days"
            type="number"
            min={7}
            max={3650}
            value={retentionDays}
            onChange={(e) => setRetentionDays(Number(e.target.value) || 90)}
          />
        </div>

        <div className="flex justify-end pt-2">
          <Button type="button" disabled={saving} onClick={() => void handleSave()}>
            {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>Save Platform Policy</span>
          </Button>
        </div>
      </Card>
    </PageContainer>
  );
}
