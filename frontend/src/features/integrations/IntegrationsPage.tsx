import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Check,
  KeyRound,
  Plug,
  RefreshCw,
  Search,
  Settings2,
  Unplug,
} from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/common/page-header';
import { StatusBadge } from '@/components/common/status-badge';
import { PageContainer } from '@/components/layout/page-container';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { InlineLoader, SkeletonCard } from '@/components/ui/loading';
import { cn } from '@/lib/utils';
import { completeGitHubOAuthCallback } from '@/services/integrationsApi';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';
import { DisconnectGitHubDialog } from './DisconnectGitHubDialog';
import { GitHubConnectDialog } from './GitHubConnectDialog';
import { GitHubIcon } from './GitHubIcon';

const GITHUB_FEATURES = [
  'Search repositories and code.',
  'Read repository files.',
  'Explore issues and pull requests.',
  'Review commits and branches.',
  'Access GitHub information through your AI assistant.',
];

function connectionStatusTone(status?: string): 'success' | 'warning' | 'destructive' | 'neutral' {
  if (status === 'connected') return 'success';
  if (status === 'auth_required' || status === 'connecting' || status === 'reconnecting') {
    return 'warning';
  }
  if (status === 'error') return 'destructive';
  return 'neutral';
}

function connectionStatusLabel(status?: string): string {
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

export function IntegrationsPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const integrationsOverview = useWorkspaceStore((s) => s.integrationsOverview);
  const integrationsLoading = useWorkspaceStore((s) => s.integrationsLoading);
  const integrationsError = useWorkspaceStore((s) => s.integrationsError);
  const loadIntegrations = useWorkspaceStore((s) => s.loadIntegrations);
  const loadGitHubDetail = useWorkspaceStore((s) => s.loadGitHubDetail);
  const disconnectGitHubAccount = useWorkspaceStore((s) => s.disconnectGitHubAccount);

  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'builtin' | 'connected' | 'available'>('all');
  const [connectOpen, setConnectOpen] = useState(false);
  const [disconnectOpen, setDisconnectOpen] = useState(false);
  const [oauthCompleting, setOauthCompleting] = useState(false);

  useEffect(() => {
    void loadIntegrations();
  }, [loadIntegrations]);

  useEffect(() => {
    const code = searchParams.get('code');
    const state = searchParams.get('state');
    if (!code || !state) return;

    setOauthCompleting(true);
    void completeGitHubOAuthCallback(code, state, true)
      .then(async (detail) => {
        await Promise.all([loadIntegrations(), loadGitHubDetail()]);
        toast.success(`Connected GitHub as @${detail.integration.account_identifier}`);
        setSearchParams({}, { replace: true });
      })
      .catch((err) => {
        toast.error(err instanceof Error ? err.message : 'GitHub OAuth connection failed');
      })
      .finally(() => setOauthCompleting(false));
  }, [loadGitHubDetail, loadIntegrations, searchParams, setSearchParams]);

  const builtIn = useMemo(
    () => integrationsOverview?.built_in ?? [],
    [integrationsOverview?.built_in],
  );
  const github = integrationsOverview?.github;
  const hasGitHubRecord = Boolean(github?.id) && github?.connection_status !== 'not_connected';

  const q = searchQuery.trim().toLowerCase();
  const visibleBuiltIn = useMemo(() => {
    if (categoryFilter === 'connected' || categoryFilter === 'available') return [];
    return builtIn.filter(
      (item) =>
        !q ||
        item.name.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q),
    );
  }, [builtIn, categoryFilter, q]);

  const matchesGitHubQuery =
    !q ||
    'github mcp repositories issues pull requests'.includes(q) ||
    (github?.account_identifier ?? '').toLowerCase().includes(q);

  const showConnectedGitHub =
    hasGitHubRecord &&
    (categoryFilter === 'all' || categoryFilter === 'connected') &&
    matchesGitHubQuery;

  const showAvailableGitHub =
    !hasGitHubRecord &&
    (categoryFilter === 'all' || categoryFilter === 'available') &&
    matchesGitHubQuery;

  async function handleConfirmDisconnect() {
    try {
      await disconnectGitHubAccount();
      setDisconnectOpen(false);
      toast.success('GitHub disconnected');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to disconnect GitHub');
      throw err;
    }
  }

  return (
    <PageContainer>
      <PageHeader
        eyebrow="Workspace Connectors"
        eyebrowIcon={<Plug className="h-3.5 w-3.5" />}
        title="Integrations"
        description="Connect your favorite services to Kairo and give your AI assistant access to the tools you trust."
        actions={
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <div className="relative w-full min-w-0 sm:w-56">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                aria-label="Search integrations"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search integrations..."
                className="h-8 pl-8 text-xs"
              />
            </div>
            {!hasGitHubRecord && (
              <Button size="sm" onClick={() => setConnectOpen(true)}>
                <GitHubIcon className="h-4 w-4" />
                <span>Connect GitHub</span>
              </Button>
            )}
          </div>
        }
      />

      {oauthCompleting && (
        <Card className="border-primary/40 bg-primary/10 p-3">
          <InlineLoader
            size="sm"
            label="Completing GitHub OAuth verification and discovering MCP tools..."
            className="text-primary"
          />
        </Card>
      )}

      {/* Category Filters */}
      <div className="flex flex-wrap items-center gap-1.5">
        {(
          [
            { id: 'all', label: 'All' },
            { id: 'builtin', label: 'Built-in' },
            { id: 'connected', label: 'Connected' },
            { id: 'available', label: 'Available' },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setCategoryFilter(item.id)}
            className={cn(
              'rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors',
              categoryFilter === item.id
                ? 'border-primary bg-primary/15 text-primary'
                : 'border-border-subtle bg-sidebar text-secondary-foreground hover:text-foreground',
            )}
          >
            {item.label}
          </button>
        ))}
      </div>

      {integrationsLoading && !integrationsOverview ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {[1, 2, 3].map((n) => (
            <SkeletonCard key={n} lines={3} />
          ))}
        </div>
      ) : integrationsError && !integrationsOverview ? (
        <Card className="flex flex-wrap items-center justify-between gap-3 border-destructive/40 bg-destructive/5 p-5 text-xs">
          <div className="space-y-0.5">
            <p className="font-medium text-destructive">Failed to load integrations</p>
            <p className="text-secondary-foreground">{integrationsError}</p>
          </div>
          <Button size="sm" variant="outline" onClick={() => void loadIntegrations()}>
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Retry</span>
          </Button>
        </Card>
      ) : (
        <div className="space-y-6">
          {/* Built-in integrations */}
          {visibleBuiltIn.length > 0 && (
            <section className="space-y-3">
              <h2 className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                Built-in Integrations
              </h2>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                {visibleBuiltIn.map((item) => (
                  <Card key={item.id} className="bg-sidebar p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-foreground">{item.name}</span>
                      <StatusBadge
                        label={item.status === 'connected' ? 'Connected' : item.status === 'active' ? 'Active' : item.status}
                        tone={
                          item.status === 'connected' || item.status === 'active'
                            ? 'success'
                            : item.status === 'error'
                              ? 'destructive'
                              : 'warning'
                        }
                      />
                    </div>
                    <p className="text-xs text-secondary-foreground">{item.description}</p>
                    <p className="font-mono text-[11px] text-muted-foreground truncate">
                      {item.detail}
                    </p>
                  </Card>
                ))}
              </div>
            </section>
          )}

          {/* Connected external services */}
          {showConnectedGitHub && github && (
            <section className="space-y-3">
              <h2 className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                Connected Services
              </h2>
              <Card className="bg-sidebar p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="flex items-center gap-3.5">
                    <div className="relative">
                      {github.account_avatar_url ? (
                        <img
                          src={github.account_avatar_url}
                          alt={github.account_identifier}
                          className="h-11 w-11 rounded-xl border border-border"
                        />
                      ) : (
                        <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-border bg-surface-elevated">
                          <GitHubIcon className="h-5 w-5" />
                        </div>
                      )}
                      <span className="absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full border border-border bg-surface text-foreground">
                        <GitHubIcon className="h-3 w-3" />
                      </span>
                    </div>

                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-semibold text-foreground">GitHub</h3>
                        <span className="font-mono text-xs text-secondary-foreground">
                          @{github.account_identifier}
                        </span>
                        <StatusBadge
                          label={connectionStatusLabel(github.connection_status)}
                          tone={connectionStatusTone(github.connection_status)}
                        />
                      </div>
                      <p className="text-xs text-secondary-foreground">
                        {github.connection_status === 'connected'
                          ? 'Your GitHub account is connected to Kairo via Official GitHub MCP.'
                          : github.last_error || 'Reconnect GitHub to resume MCP tool access.'}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => navigate('/integrations/github')}
                    >
                      <Settings2 className="h-3.5 w-3.5" />
                      <span>Manage</span>
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setConnectOpen(true)}
                    >
                      {github.connection_status === 'connected' ? (
                        <KeyRound className="h-3.5 w-3.5" />
                      ) : (
                        <RefreshCw className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {github.connection_status === 'connected' ? 'Change Token' : 'Reconnect'}
                      </span>
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setDisconnectOpen(true)}
                      className="border-destructive/40 text-destructive hover:bg-destructive/10"
                    >
                      <Unplug className="h-3.5 w-3.5" />
                      <span>Disconnect</span>
                    </Button>
                  </div>
                </div>

                {github.connection_status === 'auth_required' && (
                  <div className="flex items-center gap-2 rounded-lg border border-warning/40 bg-warning/10 p-2.5 text-xs text-warning">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>GitHub authorization expired or revoked. Click Reconnect to restore tool access.</span>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-4 border-t border-border-subtle pt-3 text-xs text-secondary-foreground">
                  <span>
                    <strong className="text-foreground">{github.available_tools_count}</strong>{' '}
                    available tools
                  </span>
                  <span>
                    <strong className="text-primary">{github.enabled_tools_count}</strong>{' '}
                    enabled
                  </span>
                  <Badge variant="elevated" className="font-mono text-[10px]">
                    {github.readonly_mode ? 'Read-Only Enforced' : 'Read & Write Opt-in'}
                  </Badge>
                  {github.last_verified_at && (
                    <span className="font-mono text-[11px] text-muted-foreground">
                      Last verified: {new Date(github.last_verified_at).toLocaleString()}
                    </span>
                  )}
                </div>
              </Card>
            </section>
          )}

          {/* Available external integrations */}
          {showAvailableGitHub && (
            <section className="space-y-3">
              <h2 className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                Available Integrations
              </h2>
              <Card className="bg-sidebar p-6">
                <div className="flex flex-col justify-between gap-6 md:flex-row md:items-start">
                  <div className="space-y-3 max-w-2xl">
                    <div className="flex items-center gap-3">
                      <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-border bg-surface-elevated text-foreground">
                        <GitHubIcon className="h-5 w-5" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="text-base font-semibold text-foreground">GitHub</h3>
                          <Badge variant="elevated" className="font-mono text-[10px]">
                            Official Remote MCP
                          </Badge>
                        </div>
                        <p className="text-xs text-secondary-foreground">
                          Connect your repositories, issues, pull requests and development workflows to Kairo.
                        </p>
                      </div>
                    </div>

                    <ul className="grid gap-1.5 sm:grid-cols-2 pt-1 text-xs text-secondary-foreground">
                      {GITHUB_FEATURES.map((feat) => (
                        <li key={feat} className="flex items-center gap-1.5">
                          <Check className="h-3.5 w-3.5 shrink-0 text-primary" />
                          <span>{feat}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="flex shrink-0 flex-col items-stretch sm:items-end gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => navigate('/integrations/github')}
                      >
                        <Settings2 className="h-4 w-4" />
                        <span>Configure</span>
                      </Button>
                      <Button type="button" onClick={() => setConnectOpen(true)}>
                        <GitHubIcon className="h-4 w-4" />
                        <span>Connect GitHub</span>
                      </Button>
                    </div>
                    <span className="font-mono text-[10px] text-muted-foreground">
                      Streamable HTTP · Read-only safe default
                    </span>
                  </div>
                </div>
              </Card>
            </section>
          )}
        </div>
      )}

      <GitHubConnectDialog
        open={connectOpen}
        onOpenChange={setConnectOpen}
        mcpEndpoint={
          integrationsOverview?.mcp_endpoint ?? 'https://api.githubcopilot.com/mcp/'
        }
        oauthConfigured={integrationsOverview?.oauth_configured ?? false}
        mode={hasGitHubRecord ? 'reconnect' : 'connect'}
        currentAccountIdentifier={github?.account_identifier}
        initialReadonlyMode={github?.readonly_mode ?? true}
        onConnected={() => {
          void Promise.all([loadIntegrations(), loadGitHubDetail()]);
        }}
        onManageTools={() => navigate('/integrations/github')}
      />

      <DisconnectGitHubDialog
        open={disconnectOpen}
        onOpenChange={setDisconnectOpen}
        accountIdentifier={github?.account_identifier}
        onConfirm={handleConfirmDisconnect}
      />
    </PageContainer>
  );
}
