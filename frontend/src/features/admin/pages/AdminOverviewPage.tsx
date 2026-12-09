import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Database,
  Layers,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  Users,
  UserX,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { PageHeader } from '@/components/common/page-header';
import { PageContainer } from '@/components/layout/page-container';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { PageLoader } from '@/components/ui/loading';
import { AdminStats } from '../components/AdminStats';
import { useAdminPermissions } from '../hooks/useAdminPermissions';
import { fetchAdminOverview } from '../services/adminApi';
import type { AdminOverviewData } from '../types/admin';

export function AdminOverviewPage() {
  const { can } = useAdminPermissions();
  const [data, setData] = useState<AdminOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAdminOverview();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load admin overview');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading && !data) {
    return <PageLoader variant="dashboard" label="Loading platform overview" />;
  }

  if (error && !data) {
    return (
      <PageContainer>
        <Card className="bg-sidebar p-6 space-y-3">
          <div className="flex items-center gap-2 text-destructive">
            <AlertCircle className="h-4 w-4" />
            <h2 className="text-sm font-medium">Unable to load Admin Overview</h2>
          </div>
          <p className="text-xs text-secondary-foreground">{error}</p>
          <Button type="button" size="sm" onClick={() => void load()}>
            Retry
          </Button>
        </Card>
      </PageContainer>
    );
  }

  if (!data) return null;

  return (
    <PageContainer className="space-y-6">
      <PageHeader
        eyebrow="Platform Governance"
        title="Platform Overview"
        description="Aggregate user metrics, RBAC posture, and recent governance actions. Private workspace data remains strictly isolated."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant={data.database_ready ? 'success' : 'destructive'}
              className="gap-1.5 font-mono text-[11px]"
            >
              {data.database_ready ? (
                <CheckCircle2 className="h-3.5 w-3.5" />
              ) : (
                <AlertCircle className="h-3.5 w-3.5" />
              )}
              DB {data.database_ready ? 'Healthy' : 'Degraded'}
            </Badge>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={loading}
              onClick={() => void load()}
            >
              <RefreshCw className={loading ? 'h-3.5 w-3.5 animate-spin' : 'h-3.5 w-3.5'} />
              <span>Refresh</span>
            </Button>
          </div>
        }
      />

      <AdminStats
        items={[
          {
            label: 'Total Users',
            value: data.total_users,
            hint: `${data.total_workspaces} isolated workspaces`,
            icon: Users,
            tone: 'primary',
          },
          {
            label: 'Active Accounts',
            value: data.active_users,
            hint: 'Eligible for authenticated sessions',
            icon: UserCheck,
            tone: 'success',
          },
          {
            label: 'Suspended Accounts',
            value: data.suspended_users,
            hint: 'Blocked from protected APIs',
            icon: UserX,
            tone: data.suspended_users > 0 ? 'destructive' : 'info',
          },
          {
            label: 'RBAC Roles',
            value: data.total_roles,
            hint: `${data.custom_roles} custom roles · ${data.audit_events_24h} audit events (24h)`,
            icon: ShieldCheck,
            tone: 'info',
          },
        ]}
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* 14-day Registrations Chart */}
        <Card className="bg-sidebar p-4 sm:p-6 min-w-0 lg:col-span-7 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-medium text-foreground">
                New Registrations (Last 14 Days)
              </h2>
              <p className="text-xs text-secondary-foreground">
                Daily account creation volume across the platform.
              </p>
            </div>
            <Activity className="h-4 w-4 text-primary shrink-0" />
          </div>
          <div className="h-60 w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.registrations_by_day}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.08)" />
                <XAxis
                  dataKey="date"
                  tickFormatter={(v: string) => v.slice(5)}
                  tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: 'var(--sidebar)',
                    borderColor: 'var(--border)',
                    borderRadius: '8px',
                    color: 'var(--foreground)',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="count" fill="var(--primary)" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        {/* Role Distribution & Aggregate Feature Totals */}
        <Card className="bg-sidebar p-4 sm:p-6 min-w-0 lg:col-span-5 space-y-5">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-medium text-foreground">
                Platform Role Distribution
              </h2>
              <Layers className="h-4 w-4 text-info shrink-0" />
            </div>
            <div className="space-y-2">
              {data.platform_role_distribution.map((bucket) => (
                <div
                  key={bucket.role}
                  className="flex items-center justify-between rounded-lg border border-border-subtle bg-surface/65 px-3 py-2 text-xs"
                >
                  <span className="font-mono font-medium text-foreground">{bucket.role}</span>
                  <span className="font-mono text-secondary-foreground">{bucket.count}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="border-t border-border-subtle pt-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-medium text-secondary-foreground uppercase tracking-wider font-mono">
                Aggregate Platform Counts
              </h3>
              <Database className="h-3.5 w-3.5 text-muted-foreground" />
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-lg border border-border-subtle bg-surface/50 p-2.5">
                <p className="text-muted-foreground">Conversations</p>
                <p className="font-mono text-base font-semibold text-foreground">
                  {data.aggregate_conversations}
                </p>
              </div>
              <div className="rounded-lg border border-border-subtle bg-surface/50 p-2.5">
                <p className="text-muted-foreground">Tasks</p>
                <p className="font-mono text-base font-semibold text-foreground">
                  {data.aggregate_tasks}
                </p>
              </div>
              <div className="rounded-lg border border-border-subtle bg-surface/50 p-2.5">
                <p className="text-muted-foreground">Memories</p>
                <p className="font-mono text-base font-semibold text-foreground">
                  {data.aggregate_memories}
                </p>
              </div>
              <div className="rounded-lg border border-border-subtle bg-surface/50 p-2.5">
                <p className="text-muted-foreground">Knowledge Docs</p>
                <p className="font-mono text-base font-semibold text-foreground">
                  {data.aggregate_documents}
                </p>
              </div>
            </div>
          </div>
        </Card>
      </div>

      {/* Recent Audit Events (shown only when actor holds audit.read) */}
      {can('audit.read') && (
        <Card className="bg-sidebar p-4 sm:p-6 min-w-0 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-medium text-foreground">
                Recent Administrative Audit Events
              </h2>
              <p className="text-xs text-secondary-foreground">
                Sanitized security-sensitive governance trail.
              </p>
            </div>
            <Button asChild variant="outline" size="sm">
              <Link to="/admin/audit-logs">View All Audit Logs</Link>
            </Button>
          </div>
          {data.recent_audit_logs.length === 0 ? (
            <p className="text-xs text-muted-foreground">No audit events recorded yet.</p>
          ) : (
            <div className="space-y-2">
              {data.recent_audit_logs.map((log) => (
                <div
                  key={log.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border-subtle bg-surface/60 px-3 py-2 text-xs"
                >
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <Badge variant="elevated" className="font-mono text-[10px]">
                      {log.action}
                    </Badge>
                    <span className="text-foreground truncate">
                      {log.actor_email ?? 'CLI / System'}
                    </span>
                    {log.target_email && (
                      <span className="text-secondary-foreground truncate">
                        → {log.target_email}
                      </span>
                    )}
                  </div>
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {new Date(log.created_at).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}
    </PageContainer>
  );
}
