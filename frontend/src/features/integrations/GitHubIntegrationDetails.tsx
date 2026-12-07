import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  KeyRound,
  Loader2,
  MessageSquare,
  RefreshCw,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Unplug,
  Wrench,
} from 'lucide-react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/common/empty-state';
import { PageHeader } from '@/components/common/page-header';
import { StatusBadge } from '@/components/common/status-badge';
import { PageContainer } from '@/components/layout/page-container';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { SkeletonCard } from '@/components/ui/loading';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';
import { DisconnectGitHubDialog } from './DisconnectGitHubDialog';
import { GitHubConnectDialog } from './GitHubConnectDialog';
import { GitHubIcon } from './GitHubIcon';

const CATEGORIES = [
  'All',
  'Repositories',
  'Code Search',
  'Issues',
  'Pull Requests',
  'Branches and Commits',
  'Actions and Workflows',
  'Other',
];

function connectionTone(status?: string): 'success' | 'warning' | 'destructive' | 'neutral' {
  if (status === 'connected') return 'success';
  if (status === 'auth_required' || status === 'connecting' || status === 'reconnecting') {
    return 'warning';
  }
  if (status === 'error') return 'destructive';
  return 'neutral';
}

function statusLabel(status?: string): string {
  switch (status) {
    case 'connected':
      return 'Connected';
    case 'auth_required':
      return 'Authentication required';
    case 'connecting':
      return 'Connecting';
    case 'reconnecting':
      return 'Reconnecting';
    case 'error':
      return 'Connection error';
    default:
      return 'Not connected';
  }
}

function formatDate(iso?: string | null): string {
  if (!iso) return 'Never';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString();
}

export function GitHubIntegrationDetails() {
  const navigate = useNavigate();
  const githubDetail = useWorkspaceStore((s) => s.githubDetail);
  const integrationsOverview = useWorkspaceStore((s) => s.integrationsOverview);
  const loadIntegrations = useWorkspaceStore((s) => s.loadIntegrations);
  const loadGitHubDetail = useWorkspaceStore((s) => s.loadGitHubDetail);
  const verifyGitHub = useWorkspaceStore((s) => s.verifyGitHub);
  const discoverGitHub = useWorkspaceStore((s) => s.discoverGitHub);
  const toggleGitHubTool = useWorkspaceStore((s) => s.toggleGitHubTool);
  const bulkGitHubTools = useWorkspaceStore((s) => s.bulkGitHubTools);
  const updateGitHubReadonlyMode = useWorkspaceStore((s) => s.updateGitHubReadonlyMode);
  const disconnectGitHubAccount = useWorkspaceStore((s) => s.disconnectGitHubAccount);

  const [tab, setTab] = useState<'overview' | 'tools' | 'permissions' | 'activity'>('tools');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [expandedToolId, setExpandedToolId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [disconnectOpen, setDisconnectOpen] = useState(false);
  const [connectOpen, setConnectOpen] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void Promise.all([loadIntegrations(), loadGitHubDetail()]).finally(() => {
      if (active) setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [loadGitHubDetail, loadIntegrations]);

  const integration = githubDetail?.integration ?? integrationsOverview?.github;
  const tools = useMemo(() => githubDetail?.tools ?? [], [githubDetail?.tools]);
  const activity = githubDetail?.activity ?? [];
  const permissionsSummary = githubDetail?.permissions_summary;

  const filteredTools = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tools.filter((tool) => {
      if (selectedCategory !== 'All' && tool.category !== selectedCategory) {
        return false;
      }
      if (!q) return true;
      return (
        tool.tool_name.toLowerCase().includes(q) ||
        tool.description.toLowerCase().includes(q) ||
        tool.category.toLowerCase().includes(q)
      );
    });
  }, [searchQuery, selectedCategory, tools]);

  const isConnected = integration?.connection_status === 'connected';
  const hasRecord = Boolean(integration?.id);

  async function handleVerify() {
    setBusyAction('verify');
    try {
      await verifyGitHub();
      toast.success('GitHub MCP connection verified');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Verification failed');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleDiscover() {
    setBusyAction('discover');
    try {
      await discoverGitHub();
      toast.success('Refreshed GitHub MCP tool registry');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Tool discovery failed');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleDisconnect() {
    setBusyAction('disconnect');
    try {
      await disconnectGitHubAccount();
      setDisconnectOpen(false);
      toast.success('Disconnected GitHub integration');
      navigate('/integrations');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to disconnect GitHub');
      throw err;
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <PageContainer>
      <div className="mb-2">
        <button
          type="button"
          onClick={() => navigate('/integrations')}
          className="inline-flex items-center gap-1.5 text-xs text-secondary-foreground hover:text-foreground transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to Integrations</span>
        </button>
      </div>

      <PageHeader
        eyebrow="External MCP Connector"
        eyebrowIcon={<GitHubIcon className="h-3.5 w-3.5" />}
        title={
          integration?.account_identifier
            ? `GitHub · @${integration.account_identifier}`
            : 'GitHub MCP'
        }
        description="Manage discovered GitHub MCP tools, read/write permissions, and recent execution logs."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge
              label={statusLabel(integration?.connection_status)}
              tone={connectionTone(integration?.connection_status)}
            />
            {hasRecord ? (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busyAction !== null}
                  onClick={() => void handleVerify()}
                >
                  {busyAction === 'verify' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}
                  <span>Verify</span>
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setConnectOpen(true)}
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  <span>
                    {integration?.connection_status === 'connected' ? 'Change Token' : 'Reconnect'}
                  </span>
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="border-destructive/40 text-destructive hover:bg-destructive/10"
                  onClick={() => setDisconnectOpen(true)}
                >
                  <Unplug className="h-3.5 w-3.5" />
                  <span>Disconnect</span>
                </Button>
              </>
            ) : (
              <Button size="sm" onClick={() => setConnectOpen(true)}>
                <GitHubIcon className="h-3.5 w-3.5" />
                <span>Connect GitHub</span>
              </Button>
            )}
          </div>
        }
      />

      {loading ? (
        <div className="grid gap-4 md:grid-cols-2">
          <SkeletonCard lines={4} />
          <SkeletonCard lines={4} />
        </div>
      ) : !hasRecord ? (
        <EmptyState
          icon={<GitHubIcon className="h-5 w-5" />}
          title="GitHub is not connected"
          description="Connect your GitHub account via OAuth or a Fine-grained Personal Access Token to discover repositories, code search, issues, and pull request tools."
          action={
            <Button size="sm" onClick={() => setConnectOpen(true)}>
              <GitHubIcon className="h-4 w-4" />
              <span>Connect GitHub</span>
            </Button>
          }
        />
      ) : (
        <div className="space-y-4">
          {integration?.connection_status === 'auth_required' && (
            <Card className="border-warning/50 bg-warning/10 p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5 text-xs">
                <p className="font-semibold text-warning">GitHub reauthorization required</p>
                <p className="text-secondary-foreground">
                  {integration.last_error || 'Your stored GitHub credential is no longer valid.'}
                </p>
              </div>
              <Button size="sm" onClick={() => setConnectOpen(true)}>
                Reauthorize GitHub
              </Button>
            </Card>
          )}

          {/* Navigation Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
            <div className="flex items-center gap-1">
              {(
                [
                  { id: 'overview', label: 'Overview', icon: Shield },
                  { id: 'tools', label: `Tools (${tools.length})`, icon: Wrench },
                  { id: 'permissions', label: 'Permissions', icon: ShieldCheck },
                  { id: 'activity', label: `Activity (${activity.length})`, icon: Activity },
                ] as const
              ).map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setTab(item.id)}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors',
                      tab === item.id
                        ? 'bg-primary text-primary-foreground'
                        : 'text-secondary-foreground hover:bg-surface-elevated',
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>

            {isConnected && (
              <Button size="sm" variant="secondary" onClick={() => navigate('/assistant')}>
                <MessageSquare className="h-3.5 w-3.5" />
                <span>Use in AI Assistant</span>
              </Button>
            )}
          </div>

          {tab === 'overview' && (
            <div className="grid gap-4 md:grid-cols-2">
              <Card className="bg-sidebar p-5 space-y-3">
                <div className="flex items-center gap-3">
                  {integration?.account_avatar_url ? (
                    <img
                      src={integration.account_avatar_url}
                      alt={integration.account_identifier}
                      className="h-11 w-11 rounded-full border border-border"
                    />
                  ) : (
                    <div className="flex h-11 w-11 items-center justify-center rounded-full border border-border bg-surface-elevated">
                      <GitHubIcon className="h-5 w-5" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-foreground">
                      {integration?.account_display_name || integration?.account_identifier}
                    </p>
                    <p className="font-mono text-xs text-muted-foreground">
                      @{integration?.account_identifier}
                    </p>
                  </div>
                </div>

                <div className="space-y-1.5 border-t border-border-subtle pt-3 text-xs">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Server</span>
                    <span className="text-foreground">{integration?.server_name}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">Endpoint</span>
                    <span className="truncate font-mono text-[11px] text-primary">
                      {integration?.server_endpoint}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Authentication</span>
                    <span className="uppercase font-mono text-[11px] text-foreground">
                      {integration?.authentication_type}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Last verified</span>
                    <span className="text-foreground">
                      {formatDate(integration?.last_verified_at)}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 border-t border-border-subtle pt-3">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setConnectOpen(true)}
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    <span>
                      {integration?.connection_status === 'connected' ? 'Change Token' : 'Reconnect'}
                    </span>
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="border-destructive/40 text-destructive hover:bg-destructive/10"
                    onClick={() => setDisconnectOpen(true)}
                  >
                    <Unplug className="h-3.5 w-3.5" />
                    <span>Disconnect</span>
                  </Button>
                </div>
              </Card>

              <Card className="bg-sidebar p-5 space-y-3">
                <h2 className="text-sm font-medium text-foreground">Security & Tool Posture</h2>
                <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                  <div className="rounded-lg border border-border-subtle bg-surface p-3">
                    <p className="text-muted-foreground">Available Tools</p>
                    <p className="mt-1 text-xl font-semibold text-foreground">
                      {integration?.available_tools_count ?? tools.length}
                    </p>
                  </div>
                  <div className="rounded-lg border border-border-subtle bg-surface p-3">
                    <p className="text-muted-foreground">Enabled Tools</p>
                    <p className="mt-1 text-xl font-semibold text-primary">
                      {integration?.enabled_tools_count ?? 0}
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3 rounded-lg border border-border-subtle bg-surface p-3">
                  <div className="space-y-0.5 text-xs">
                    <p className="font-medium text-foreground">Server Read-Only Enforcement</p>
                    <p className="text-[11px] text-secondary-foreground">
                      Sends `X-MCP-Readonly: true` and keeps all write/admin tools disabled.
                    </p>
                  </div>
                  <Switch
                    aria-label="Enforce server read-only mode"
                    checked={Boolean(integration?.readonly_mode)}
                    onCheckedChange={(checked) =>
                      void updateGitHubReadonlyMode(checked)
                        .then(() =>
                          toast.success(
                            checked
                              ? 'Enabled server read-only enforcement'
                              : 'Disabled server read-only enforcement; write tools still require explicit opt-in & confirmation.',
                          ),
                        )
                        .catch((err) =>
                          toast.error(
                            err instanceof Error ? err.message : 'Unable to update read-only mode',
                          ),
                        )
                    }
                  />
                </div>
              </Card>
            </div>
          )}

          {tab === 'tools' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="relative min-w-0 w-full sm:flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter discovered GitHub tools..."
                    className="h-8 pl-8 text-xs"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busyAction !== null}
                    onClick={() => void handleDiscover()}
                  >
                    {busyAction === 'discover' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="h-3.5 w-3.5" />
                    )}
                    <span>Discover Tools</span>
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      void bulkGitHubTools('enable_readonly', true)
                        .then(() => toast.success('Enabled all read-only GitHub tools'))
                        .catch((err) =>
                          toast.error(err instanceof Error ? err.message : 'Action failed'),
                        )
                    }
                  >
                    Enable All Read-Only
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      void bulkGitHubTools('disable_all')
                        .then(() => toast.success('Disabled all GitHub tools'))
                        .catch((err) =>
                          toast.error(err instanceof Error ? err.message : 'Action failed'),
                        )
                    }
                  >
                    Disable All
                  </Button>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategory(cat)}
                    className={cn(
                      'rounded-md border px-2.5 py-1 text-[11px] transition-colors',
                      selectedCategory === cat
                        ? 'border-primary bg-primary/15 text-primary'
                        : 'border-border-subtle bg-sidebar text-secondary-foreground hover:text-foreground',
                    )}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              {filteredTools.length === 0 ? (
                <EmptyState
                  icon={<Wrench className="h-5 w-5" />}
                  title="No matching GitHub tools"
                  description={
                    tools.length === 0
                      ? 'The connected GitHub MCP server returned zero tools for your current token permissions.'
                      : 'Adjust your search query or category filter.'
                  }
                />
              ) : (
                <div className="space-y-2.5">
                  {filteredTools.map((tool) => {
                    const expanded = expandedToolId === tool.id;
                    const writeBlockedByReadonly =
                      Boolean(integration?.readonly_mode) && !tool.is_readonly;
                    return (
                      <Card key={tool.id} className="bg-sidebar p-4 space-y-2">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-xs font-semibold text-foreground">
                                {tool.tool_name}
                              </span>
                              <Badge variant="elevated" className="text-[10px]">
                                {tool.category}
                              </Badge>
                              <Badge
                                variant={
                                  tool.permission === 'read'
                                    ? 'success'
                                    : tool.permission === 'admin'
                                      ? 'destructive'
                                      : 'warning'
                                }
                                className="font-mono text-[10px]"
                              >
                                {tool.is_readonly ? 'read-only' : `${tool.permission} · confirmation`}
                              </Badge>
                            </div>
                            <p className="text-xs text-secondary-foreground">
                              {tool.description || 'No description provided by server.'}
                            </p>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedToolId(expanded ? null : tool.id)
                              }
                              className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] text-muted-foreground hover:bg-surface-elevated hover:text-foreground"
                            >
                              {expanded ? (
                                <ChevronDown className="h-3.5 w-3.5" />
                              ) : (
                                <ChevronRight className="h-3.5 w-3.5" />
                              )}
                              <span>Details</span>
                            </button>

                            <Switch
                              aria-label={`Toggle ${tool.tool_name}`}
                              checked={tool.enabled}
                              disabled={writeBlockedByReadonly}
                              onCheckedChange={(checked) =>
                                void toggleGitHubTool(tool.id, checked)
                                  .then(() =>
                                    toast.success(
                                      `${tool.tool_name} ${checked ? 'enabled' : 'disabled'}`,
                                    ),
                                  )
                                  .catch((err) =>
                                    toast.error(
                                      err instanceof Error
                                        ? err.message
                                        : 'Failed to update tool state',
                                    ),
                                  )
                              }
                            />
                          </div>
                        </div>

                        {expanded && (
                          <div className="rounded-lg border border-border-subtle bg-background p-3 space-y-2 text-[11px]">
                            <p className="text-secondary-foreground">
                              <span className="font-semibold text-foreground">Permission behavior: </span>
                              {tool.is_readonly
                                ? 'Executes read-only queries against GitHub using X-MCP-Readonly protection.'
                                : 'Modifies GitHub resources. Server read-only mode must be disabled to turn this tool on, and AI Assistant requires explicit user confirmation before executing.'}
                            </p>
                            {writeBlockedByReadonly && (
                              <p className="text-warning">
                                Disabled while Server Read-Only Enforcement is active in Overview.
                              </p>
                            )}
                            <div>
                              <p className="mb-1 font-mono text-[10px] uppercase text-muted-foreground">
                                Discovered Input Schema
                              </p>
                              <pre className="max-h-40 overflow-auto rounded bg-sidebar p-2 font-mono text-[10px] text-secondary-foreground">
                                {JSON.stringify(tool.input_schema, null, 2)}
                              </pre>
                            </div>
                          </div>
                        )}
                      </Card>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {tab === 'permissions' && (
            <div className="grid gap-4 md:grid-cols-2">
              <Card className="bg-sidebar p-5 space-y-3 text-xs">
                <div className="flex items-center gap-2 text-sm font-medium text-foreground">
                  <ShieldCheck className="h-4 w-4 text-primary" />
                  <span>Active Access Level</span>
                </div>
                <p className="text-secondary-foreground">
                  Configured level:{' '}
                  <Badge variant="elevated" className="ml-1 font-mono text-[10px]">
                    {permissionsSummary?.access_level ?? 'read_only'}
                  </Badge>
                </p>
                <ul className="space-y-1 text-secondary-foreground">
                  <li>• Read-only tools enabled: {permissionsSummary?.read_tools_enabled ?? 0}</li>
                  <li>• Write tools enabled: {permissionsSummary?.write_tools_enabled ?? 0}</li>
                  <li>• Admin/destructive tools enabled: {permissionsSummary?.admin_tools_enabled ?? 0}</li>
                </ul>
                <p className="text-muted-foreground">
                  All write and destructive GitHub actions require explicit confirmation inside Kairo before calling the remote MCP server.
                </p>
              </Card>

              <Card className="bg-sidebar p-5 space-y-3 text-xs">
                <div className="flex items-center gap-2 text-sm font-medium text-foreground">
                  <ShieldAlert className="h-4 w-4 text-warning" />
                  <span>Revoking GitHub Access</span>
                </div>
                <p className="text-secondary-foreground">
                  Clicking Disconnect removes your encrypted credential, discovered tools, and GitHub connection record from Kairo immediately. You can also revoke the token or OAuth authorization directly on GitHub.
                </p>
                <a
                  href="https://github.com/settings/tokens"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-primary hover:underline"
                >
                  <span>Manage tokens &amp; authorized apps on GitHub</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              </Card>
            </div>
          )}

          {tab === 'activity' && (
            <Card className="bg-sidebar p-4">
              {activity.length === 0 ? (
                <p className="py-6 text-center text-xs text-muted-foreground">
                  No GitHub MCP tool executions recorded yet. Ask the AI Assistant about a repository after enabling read-only tools.
                </p>
              ) : (
                <div className="space-y-2">
                  {activity.map((entry) => (
                    <div
                      key={entry.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border-subtle bg-surface px-3 py-2 text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <CheckCircle2
                          className={cn(
                            'h-3.5 w-3.5 shrink-0',
                            entry.status === 'success'
                              ? 'text-success'
                              : entry.status === 'awaiting_confirmation'
                                ? 'text-warning'
                                : 'text-destructive',
                          )}
                        />
                        <span className="font-mono font-medium text-foreground">
                          {entry.tool_name}
                        </span>
                        <span className="truncate text-secondary-foreground">{entry.summary}</span>
                      </div>
                      <div className="flex items-center gap-2 font-mono text-[10px] text-muted-foreground">
                        <span>{entry.permission}</span>
                        <span>{entry.duration_ms}ms</span>
                        <span>{formatDate(entry.created_at)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          )}
        </div>
      )}

      <GitHubConnectDialog
        open={connectOpen}
        onOpenChange={setConnectOpen}
        mcpEndpoint={
          integration?.server_endpoint ??
          integrationsOverview?.mcp_endpoint ??
          'https://api.githubcopilot.com/mcp/'
        }
        oauthConfigured={
          integration?.oauth_configured ??
          integrationsOverview?.oauth_configured ??
          false
        }
        mode={hasRecord ? 'reconnect' : 'connect'}
        currentAccountIdentifier={integration?.account_identifier}
        initialReadonlyMode={integration?.readonly_mode ?? true}
        onConnected={() => {
          void Promise.all([loadGitHubDetail(), loadIntegrations()]);
        }}
        onManageTools={() => setTab('tools')}
      />

      <DisconnectGitHubDialog
        open={disconnectOpen}
        onOpenChange={setDisconnectOpen}
        accountIdentifier={integration?.account_identifier}
        description="This removes your encrypted GitHub credentials and disables all GitHub MCP tools for your workspace."
        onConfirm={handleDisconnect}
      />
    </PageContainer>
  );
}
