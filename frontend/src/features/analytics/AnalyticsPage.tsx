import { useMemo } from 'react';
import {
  Activity,
  Brain,
  CheckSquare,
  Cpu,
  FileText,
  MessageSquare,
  Sparkles,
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
import { CountUp } from '@/components/reactbits/CountUp';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { PageLoader } from '@/components/ui/loading';
import { useAssistantStore } from '@/store/useAssistantStore';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';
import type { MemoryCategory } from '@/types';

const MEMORY_CATEGORIES: Array<{ key: MemoryCategory; label: string }> = [
  { key: 'semantic', label: 'Semantic' },
  { key: 'episodic', label: 'Episodic' },
  { key: 'procedural', label: 'Procedural' },
  { key: 'preferences', label: 'Preferences' },
  { key: 'working', label: 'Working' },
];

export function AnalyticsPage() {
  const memories = useWorkspaceStore((s) => s.memories);
  const tasks = useWorkspaceStore((s) => s.tasks);
  const collections = useWorkspaceStore((s) => s.collections);
  const documents = useWorkspaceStore((s) => s.documents);
  const workspaceLoading = useWorkspaceStore((s) => s.workspaceLoading);
  const workspaceBootstrapped = useWorkspaceStore((s) => s.workspaceBootstrapped);
  const conversations = useAssistantStore((s) => s.conversations);

  const totalMessages = useMemo(
    () => conversations.reduce((sum, c) => sum + c.messages.length, 0),
    [conversations],
  );
  const totalTokens = useMemo(
    () => conversations.reduce((sum, c) => sum + c.tokenCount, 0),
    [conversations],
  );
  const completedTasks = tasks.filter((t) => t.status === 'completed').length;
  const totalVectors = collections.reduce((sum, c) => sum + c.totalVectors, 0);
  const embeddedMemories = memories.filter((m) => m.dimensions > 0).length;

  const categoryDistribution = useMemo(
    () =>
      MEMORY_CATEGORIES.map((cat) => ({
        name: cat.label,
        count: memories.filter((m) => m.category === cat.key).length,
      })),
    [memories],
  );

  const modelBreakdown = useMemo(() => {
    const counts = new Map<string, { conversations: number; tokens: number }>();
    for (const conv of conversations) {
      const key = conv.model || 'unassigned';
      const entry = counts.get(key) ?? { conversations: 0, tokens: 0 };
      entry.conversations += 1;
      entry.tokens += conv.tokenCount;
      counts.set(key, entry);
    }
    return Array.from(counts.entries()).map(([model, stats]) => ({
      model,
      conversations: stats.conversations,
      tokens: stats.tokens,
      sharePct:
        conversations.length > 0
          ? Math.round((stats.conversations / conversations.length) * 100)
          : 0,
    }));
  }, [conversations]);

  const knowledgeBreakdown = useMemo(
    () =>
      collections.map((col) => ({
        name: col.name,
        documents: col.documentCount,
        vectors: col.totalVectors,
      })),
    [collections],
  );

  if (workspaceLoading && !workspaceBootstrapped) {
    return <PageLoader variant="analytics" />;
  }

  return (
    <PageContainer>
      <PageHeader
        eyebrow="Workspace Telemetry"
        eyebrowIcon={<Activity className="h-3.5 w-3.5" />}
        title="Analytics & Usage"
        description="Live metrics derived from your persisted conversations, memories, knowledge vectors, and tasks."
      />

      {/* KPI Row */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="bg-sidebar p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-muted-foreground font-mono uppercase">
            <span>Conversations</span>
            <Sparkles className="h-4 w-4 text-primary" />
          </div>
          <CountUp to={conversations.length} className="text-2xl font-semibold text-foreground" />
          <p className="font-mono text-[11px] text-primary">
            {totalMessages} messages recorded
          </p>
        </Card>

        <Card className="bg-sidebar p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-muted-foreground font-mono uppercase">
            <span>Token Usage</span>
            <Cpu className="h-4 w-4 text-primary" />
          </div>
          <CountUp
            to={Number((totalTokens / 1000).toFixed(1))}
            decimals={1}
            suffix="k"
            className="text-2xl font-semibold text-foreground"
          />
          <p className="font-mono text-[11px] text-secondary-foreground">
            Persisted turn totals
          </p>
        </Card>

        <Card className="bg-sidebar p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-muted-foreground font-mono uppercase">
            <span>Memories &amp; Docs</span>
            <Brain className="h-4 w-4 text-primary" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-semibold text-foreground">
              {memories.length}
            </span>
            <span className="font-mono text-xs text-secondary-foreground">
              / {documents.length} docs
            </span>
          </div>
          <p className="font-mono text-[11px] text-secondary-foreground">
            {embeddedMemories} vector-indexed memories
          </p>
        </Card>

        <Card className="bg-sidebar p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-muted-foreground font-mono uppercase">
            <span>Tasks Completed</span>
            <CheckSquare className="h-4 w-4 text-primary" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-semibold text-foreground">
              {completedTasks}/{tasks.length}
            </span>
            <span className="font-mono text-xs text-primary">completed</span>
          </div>
          <p className="font-mono text-[11px] text-secondary-foreground">
            {collections.length} knowledge collections
          </p>
        </Card>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="min-w-0 lg:col-span-6 bg-sidebar p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-[15px] font-medium text-foreground">
                Knowledge Vectors by Collection
              </h2>
              <p className="text-xs text-secondary-foreground">
                Indexed pgvector chunks per workspace collection
              </p>
            </div>
            <Badge variant="secondary" className="font-mono text-[10px]">
              {totalVectors} vectors
            </Badge>
          </div>

          {knowledgeBreakdown.length === 0 ? (
            <div className="flex h-64 items-center justify-center rounded-lg border border-dashed border-border-subtle text-xs text-muted-foreground">
              No collections created yet.
            </div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={knowledgeBreakdown}
                  margin={{ top: 8, right: 8, left: -16, bottom: 0 }}
                >
                  <CartesianGrid stroke="rgba(255, 255, 255, 0.08)" strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="name"
                    stroke="#8A92A8"
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                  />
                  <YAxis
                    stroke="#8A92A8"
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'rgba(20, 22, 33, 0.88)',
                      backdropFilter: 'blur(20px) saturate(145%)',
                      border: '1px solid rgba(255, 255, 255, 0.14)',
                      borderRadius: '12px',
                      color: '#F4F6FA',
                      fontSize: '12px',
                    }}
                  />
                  <Bar
                    dataKey="vectors"
                    name="Chunks"
                    fill="#38BDF8"
                    radius={[6, 6, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        <Card className="min-w-0 lg:col-span-6 bg-sidebar p-5 space-y-4">
          <div>
            <h2 className="text-[15px] font-medium text-foreground">
              Memory Distribution
            </h2>
            <p className="text-xs text-secondary-foreground">
              Live count across Kairo&apos;s five cognitive categories
            </p>
          </div>

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={categoryDistribution}
                margin={{ top: 8, right: 8, left: -16, bottom: 0 }}
              >
                <CartesianGrid stroke="rgba(255, 255, 255, 0.08)" strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="name"
                  stroke="#8A92A8"
                  fontSize={11}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis
                  stroke="#8A92A8"
                  fontSize={11}
                  tickLine={false}
                  axisLine={false}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: 'rgba(20, 22, 33, 0.88)',
                    backdropFilter: 'blur(20px) saturate(145%)',
                    border: '1px solid rgba(255, 255, 255, 0.14)',
                    borderRadius: '12px',
                    color: '#F4F6FA',
                    fontSize: '12px',
                  }}
                />
                <Bar
                  dataKey="count"
                  name="Records"
                  fill="#34D399"
                  radius={[6, 6, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      {/* Model Breakdown & Activity Summary */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="min-w-0 lg:col-span-7 bg-sidebar p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-[15px] font-medium text-foreground">
              Model Usage Breakdown
            </h2>
            <span className="font-mono text-[11px] text-secondary-foreground">
              Live Conversations
            </span>
          </div>

          {modelBreakdown.length === 0 ? (
            <p className="py-6 text-center text-xs text-muted-foreground">
              Start an AI Assistant conversation to populate model usage metrics.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[360px] text-left text-xs">
                <thead>
                  <tr className="border-b border-border-subtle font-mono text-[11px] text-muted-foreground">
                    <th className="pb-2.5 font-medium">Model</th>
                    <th className="pb-2.5 font-medium">Conversations</th>
                    <th className="pb-2.5 font-medium">Tokens</th>
                    <th className="pb-2.5 font-medium text-right">Share</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle">
                  {modelBreakdown.map((row) => (
                    <tr key={row.model}>
                      <td className="py-3 font-medium text-foreground">{row.model}</td>
                      <td className="py-3 font-mono text-secondary-foreground">
                        {row.conversations}
                      </td>
                      <td className="py-3 font-mono text-secondary-foreground">
                        {row.tokens.toLocaleString()}
                      </td>
                      <td className="py-3 text-right font-mono text-primary">
                        {row.sharePct}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card className="lg:col-span-5 bg-sidebar p-5 space-y-3">
          <h2 className="text-[15px] font-medium text-foreground">
            Workspace Storage Summary
          </h2>
          <div className="space-y-2.5">
            {[
              {
                icon: MessageSquare,
                label: 'Persisted Conversations',
                value: `${conversations.length} threads · ${totalMessages} msgs`,
              },
              {
                icon: FileText,
                label: 'Indexed RAG Chunks',
                value: `${totalVectors} vectors across ${collections.length} collections`,
              },
              {
                icon: Brain,
                label: 'Semantic Memory Graph',
                value: `${embeddedMemories}/${memories.length} embedded`,
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.label}
                  className="flex items-center justify-between rounded-lg border border-border-subtle bg-surface p-3"
                >
                  <div className="flex items-center gap-2.5">
                    <Icon className="h-4 w-4 text-primary" />
                    <span className="text-xs font-medium text-foreground">
                      {item.label}
                    </span>
                  </div>
                  <span className="font-mono text-[11px] text-secondary-foreground">
                    {item.value}
                  </span>
                </div>
              );
            })}
          </div>
        </Card>
      </div>
    </PageContainer>
  );
}
