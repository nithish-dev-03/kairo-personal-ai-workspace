import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, BarChart3, Shield, UserCheck, Users } from 'lucide-react';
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
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { PageLoader } from '@/components/ui/loading';
import { AdminStats } from '../components/AdminStats';
import { fetchAdminAnalytics } from '../services/adminApi';
import type { AdminAnalyticsData } from '../types/admin';

export function AdminAnalyticsPage() {
  const [data, setData] = useState<AdminAnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAdminAnalytics();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load platform analytics');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading && !data) {
    return <PageLoader variant="analytics" label="Loading platform analytics" />;
  }

  if (error || !data) {
    return (
      <PageContainer>
        <Card className="bg-sidebar p-6 space-y-3">
          <div className="flex items-center gap-2 text-destructive text-sm font-medium">
            <AlertCircle className="h-4 w-4" />
            <span>{error ?? 'Analytics unavailable'}</span>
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
        eyebrow="Telemetry & Insights"
        title="Platform Analytics"
        description="Privacy-preserving aggregate growth, role breakdown, and governance event metrics."
      />

      <AdminStats
        items={[
          { label: 'Total Users', value: data.total_users, icon: Users, tone: 'primary' },
          { label: 'Verified Accounts', value: data.verified_users, icon: UserCheck, tone: 'success' },
          { label: 'Workspaces', value: data.total_workspaces, icon: Shield, tone: 'info' },
          {
            label: 'Total Resources',
            value: Object.values(data.workspace_resource_totals).reduce((a, b) => a + b, 0),
            icon: BarChart3,
            tone: 'primary',
          },
        ]}
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card className="bg-sidebar p-4 sm:p-6 space-y-4 min-w-0">
          <h2 className="text-sm font-medium text-foreground">
            Daily Signups (14-Day Window)
          </h2>
          <div className="h-64 w-full min-w-0">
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
                <Bar dataKey="count" fill="var(--info)" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="bg-sidebar p-4 sm:p-6 space-y-4 min-w-0">
          <h2 className="text-sm font-medium text-foreground">
            Top Audit Action Volume
          </h2>
          {data.audit_actions_distribution.length === 0 ? (
            <p className="text-xs text-muted-foreground">No audit actions recorded yet.</p>
          ) : (
            <div className="space-y-2.5">
              {data.audit_actions_distribution.map((row) => (
                <div
                  key={row.role}
                  className="flex items-center justify-between rounded-lg border border-border-subtle bg-surface/65 px-3 py-2 text-xs"
                >
                  <span className="font-mono text-foreground truncate">{row.role}</span>
                  <span className="font-mono text-primary font-semibold">{row.count}</span>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </PageContainer>
  );
}
