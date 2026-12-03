import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  ShieldCheck,
} from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import {
  authorizeGitHubOAuth,
  type GitHubIntegrationDetailResponse,
} from '@/services/integrationsApi';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';
import { GitHubIcon } from './GitHubIcon';

interface GitHubConnectDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mcpEndpoint: string;
  oauthConfigured: boolean;
  mode?: 'connect' | 'reconnect';
  currentAccountIdentifier?: string | null;
  initialReadonlyMode?: boolean;
  onConnected: (detail: GitHubIntegrationDetailResponse) => void;
  onManageTools: () => void;
}

type ConnectStep = 'intro' | 'auth' | 'verifying' | 'done';

const VERIFY_PHASES = [
  'Authenticating with GitHub',
  'Establishing MCP connection',
  'Discovering available tools',
  'Configuring permissions',
  'Connected successfully',
];

export function GitHubConnectDialog({
  open,
  onOpenChange,
  mcpEndpoint,
  oauthConfigured,
  mode = 'connect',
  currentAccountIdentifier,
  initialReadonlyMode = true,
  onConnected,
  onManageTools,
}: GitHubConnectDialogProps) {
  const connectGitHubWithPat = useWorkspaceStore((s) => s.connectGitHubWithPat);
  const isReconnect = mode === 'reconnect';

  const [step, setStep] = useState<ConnectStep>(isReconnect ? 'auth' : 'intro');
  const [token, setToken] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [readonlyMode, setReadonlyMode] = useState(initialReadonlyMode);
  const [verifyIndex, setVerifyIndex] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [connectedDetail, setConnectedDetail] =
    useState<GitHubIntegrationDetailResponse | null>(null);
  const [oauthStarting, setOauthStarting] = useState(false);

  useEffect(() => {
    if (open) {
      setStep(isReconnect ? 'auth' : 'intro');
      setReadonlyMode(initialReadonlyMode);
      setErrorMessage(null);
      setVerifyIndex(0);
      setConnectedDetail(null);
    } else {
      setToken('');
      setShowToken(false);
      setErrorMessage(null);
      setVerifyIndex(0);
      setStep(isReconnect ? 'auth' : 'intro');
      setConnectedDetail(null);
    }
  }, [open, isReconnect, initialReadonlyMode]);

  async function handleStartOAuth() {
    setOauthStarting(true);
    setErrorMessage(null);
    try {
      const returnTo = `${window.location.origin}/integrations/github`;
      const res = await authorizeGitHubOAuth(returnTo);
      if (!res.configured || !res.authorize_url) {
        setErrorMessage(
          res.message || 'GitHub OAuth is not configured on this server.',
        );
        return;
      }
      window.location.assign(res.authorize_url);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to start GitHub OAuth flow',
      );
    } finally {
      setOauthStarting(false);
    }
  }

  async function handleConnectWithPat() {
    const clean = token.trim();
    if (!clean) {
      setErrorMessage('Enter your GitHub Personal Access Token.');
      return;
    }
    setErrorMessage(null);
    setStep('verifying');
    setVerifyIndex(0);

    const timer = window.setInterval(() => {
      setVerifyIndex((prev) => (prev < 3 ? prev + 1 : prev));
    }, 650);

    try {
      const detail = await connectGitHubWithPat(clean, readonlyMode);
      window.clearInterval(timer);
      setVerifyIndex(4);
      setToken('');
      setConnectedDetail(detail);
      setStep('done');
      onConnected(detail);
      toast.success(`Connected GitHub as @${detail.integration.account_identifier}`);
    } catch (err) {
      window.clearInterval(timer);
      setStep('auth');
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to verify GitHub MCP connection.',
      );
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg border-border bg-surface text-foreground">
        <DialogHeader>
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-surface-elevated text-foreground">
              <GitHubIcon className="h-5 w-5" />
            </div>
            <div>
              <DialogTitle className="text-base">
                {isReconnect ? 'Change GitHub Token' : 'Connect GitHub'}
              </DialogTitle>
              <DialogDescription className="text-xs text-secondary-foreground">
                {isReconnect
                  ? currentAccountIdentifier
                    ? `Replace the stored GitHub token or reauthorize @${currentAccountIdentifier}. Existing enabled tools are preserved.`
                    : 'Replace the stored GitHub token or reauthorize your GitHub MCP integration.'
                  : 'Allow Kairo to securely access your GitHub repositories and development activity through the official GitHub MCP integration.'}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {step === 'intro' && (
          <div className="space-y-4 py-1">
            <div className="rounded-xl border border-border-subtle bg-sidebar p-3.5 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Provider</span>
                <span className="font-medium text-foreground">GitHub</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">MCP server</span>
                <span className="font-medium text-foreground">Official GitHub MCP</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Transport</span>
                <Badge variant="elevated" className="font-mono text-[10px]">
                  Streamable HTTP
                </Badge>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-muted-foreground shrink-0">Endpoint</span>
                <span className="truncate font-mono text-[11px] text-primary">
                  {mcpEndpoint}
                </span>
              </div>
            </div>

            <div className="rounded-xl border border-border-subtle bg-surface-elevated/60 p-3.5 space-y-1.5 text-xs text-secondary-foreground">
              <p className="flex items-center gap-1.5 font-medium text-foreground">
                <ShieldCheck className="h-4 w-4 text-primary" />
                <span>Zero-trust defaults enabled</span>
              </p>
              <p>
                Write operations stay disabled on initial connection. Read-only MCP enforcement (`X-MCP-Readonly`) is enabled by default, and any write operation requires explicit user approval.
              </p>
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button onClick={() => setStep('auth')}>Continue</Button>
            </DialogFooter>
          </div>
        )}

        {step === 'auth' && (
          <div className="space-y-4 py-1">
            {oauthConfigured ? (
              <div className="rounded-xl border border-primary/30 bg-primary/5 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-foreground">
                    GitHub OAuth Authorization (Recommended)
                  </span>
                  <Badge variant="default" className="text-[10px]">
                    PKCE Enabled
                  </Badge>
                </div>
                <p className="text-xs text-secondary-foreground">
                  Sign in with GitHub OAuth to authorize Kairo securely without manually managing tokens.
                </p>
                <Button
                  type="button"
                  onClick={() => void handleStartOAuth()}
                  disabled={oauthStarting}
                  className="w-full"
                >
                  {oauthStarting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <GitHubIcon className="h-4 w-4" />
                  )}
                  <span>Continue with GitHub</span>
                </Button>
              </div>
            ) : (
              <div className="rounded-xl border border-warning/30 bg-warning/10 p-3 text-xs text-secondary-foreground space-y-1">
                <p className="font-medium text-warning">
                  GitHub OAuth App is not configured on this server
                </p>
                <p>
                  Connect using a Fine-grained Personal Access Token below, or configure `GITHUB_OAUTH_CLIENT_ID` and `GITHUB_OAUTH_CLIENT_SECRET` on the backend.
                </p>
              </div>
            )}

            <div className="space-y-3 rounded-xl border border-border-subtle bg-sidebar p-3.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="github-pat-input" className="text-xs font-medium">
                  Fine-grained Personal Access Token
                </Label>
                <a
                  href="https://github.com/settings/personal-access-tokens/new"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline"
                >
                  <span>Create token on GitHub</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>

              <div className="relative">
                <Input
                  id="github-pat-input"
                  type={showToken ? 'text' : 'password'}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="github_pat_..."
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  className="pr-9 font-mono text-xs"
                />
                <button
                  type="button"
                  aria-label="Toggle token visibility"
                  onClick={() => setShowToken((prev) => !prev)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  {showToken ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>

              <div className="space-y-1 text-[11px] text-secondary-foreground">
                <p className="font-medium text-foreground">Recommended minimal permissions:</p>
                <ul className="list-disc pl-4 space-y-0.5">
                  <li>Select specific repositories instead of all repositories when testing.</li>
                  <li>Grant read-only access for Metadata, Contents, Issues, and Pull Requests.</li>
                </ul>
              </div>

              <label className="flex items-center gap-2 pt-1 text-xs text-secondary-foreground cursor-pointer">
                <Checkbox
                  checked={readonlyMode}
                  onCheckedChange={(v) => setReadonlyMode(v === true)}
                />
                <span>Enforce server-side read-only mode (`X-MCP-Readonly`)</span>
              </label>

              <p className="flex items-start gap-1.5 rounded-lg border border-border bg-background/60 p-2 text-[11px] text-muted-foreground">
                <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                <span>
                  Never share your token. Kairo encrypts credentials with Fernet on the backend and never stores tokens in browser storage or logs.
                </span>
              </p>
            </div>

            {errorMessage && (
              <div className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-2.5 text-xs text-destructive">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{errorMessage}</span>
              </div>
            )}

            <DialogFooter>
              {isReconnect ? (
                <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                  Cancel
                </Button>
              ) : (
                <Button type="button" variant="outline" onClick={() => setStep('intro')}>
                  Back
                </Button>
              )}
              <Button
                type="button"
                onClick={() => void handleConnectWithPat()}
                disabled={!token.trim()}
              >
                {isReconnect ? 'Update Token' : 'Connect'}
              </Button>
            </DialogFooter>
          </div>
        )}

        {step === 'verifying' && (
          <div className="space-y-3 py-3">
            <div className="rounded-xl border border-border-subtle bg-sidebar p-4 space-y-2.5">
              {VERIFY_PHASES.map((label, idx) => {
                const done = idx < verifyIndex;
                const active = idx === verifyIndex;
                return (
                  <div key={label} className="flex items-center gap-2.5 text-xs">
                    {done ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-success" />
                    ) : active ? (
                      <Loader2 className="h-4 w-4 shrink-0 animate-spin text-primary" />
                    ) : (
                      <span className="h-4 w-4 shrink-0 rounded-full border border-border" />
                    )}
                    <span
                      className={cn(
                        done
                          ? 'text-foreground'
                          : active
                            ? 'font-medium text-primary'
                            : 'text-muted-foreground',
                      )}
                    >
                      {label}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {step === 'done' && connectedDetail && (
          <div className="space-y-4 py-1">
            <div className="rounded-xl border border-success/40 bg-success/10 p-4 space-y-2">
              <div className="flex items-center gap-2 text-sm font-medium text-success">
                <CheckCircle2 className="h-4 w-4" />
                <span>Connected to GitHub MCP</span>
              </div>
              <p className="text-xs text-secondary-foreground">
                Verified account{' '}
                <span className="font-mono font-medium text-foreground">
                  @{connectedDetail.integration.account_identifier}
                </span>{' '}
                and discovered{' '}
                <span className="font-medium text-foreground">
                  {connectedDetail.tools.length}
                </span>{' '}
                tool(s) ({connectedDetail.integration.enabled_tools_count} read-only enabled by default).
              </p>
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                Done
              </Button>
              <Button
                onClick={() => {
                  onOpenChange(false);
                  onManageTools();
                }}
              >
                Manage GitHub Tools
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
