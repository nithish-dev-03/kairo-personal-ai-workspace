import { useLocation, useNavigate } from 'react-router-dom';
import { Bell, Menu, Mic, Search, Sparkles } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/store/useAuthStore';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';
import { ROUTE_TITLES } from './nav-items';

/**
 * Top workspace header with breadcrumb trail, Command Palette trigger (⌘K),
 * simulated Gemini provider pill, Voice shortcut, and Notifications trigger.
 */
export function AppHeader() {
  const location = useLocation();
  const navigate = useNavigate();
  const logout = useAuthStore((s) => s.logout);

  const setMobileNavOpen = useWorkspaceStore((s) => s.setMobileNavOpen);
  const setCommandPaletteOpen = useWorkspaceStore((s) => s.setCommandPaletteOpen);
  const provider = useWorkspaceStore((s) => s.provider);
  const user = useWorkspaceStore((s) => s.user);
  const unreadCount = useWorkspaceStore(
    (s) => s.notifications.filter((n) => !n.read).length
  );

  const pageTitle = ROUTE_TITLES[location.pathname] ?? 'Workspace';

  const statusConfig = {
    connected: {
      dot: 'bg-primary animate-pulse',
      text: 'text-primary',
      pill: 'bg-primary-muted/60 border-border',
      label: `${provider.selectedModel} Connected`,
    },
    validating: {
      dot: 'bg-warning animate-pulse',
      text: 'text-warning',
      pill: 'bg-warning/10 border-warning/30',
      label: 'Validating Provider...',
    },
    disconnected: {
      dot: 'bg-muted-foreground',
      text: 'text-secondary-foreground',
      pill: 'bg-surface border-border',
      label: 'Provider Disconnected',
    },
    error: {
      dot: 'bg-destructive',
      text: 'text-destructive',
      pill: 'bg-destructive/10 border-destructive/30',
      label: 'Provider Error',
    },
  }[provider.status];

  return (
    <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-border bg-background/90 px-4 backdrop-blur-xl lg:px-6">
      {/* Left: Mobile drawer button + Breadcrumb */}
      <div className="flex items-center gap-2.5 min-w-0">
        <button
          type="button"
          onClick={() => setMobileNavOpen(true)}
          aria-label="Open navigation menu"
          className="flex h-10 w-10 items-center justify-center rounded-lg border border-border bg-surface text-foreground md:hidden"
        >
          <Menu className="h-5 w-5" />
        </button>

        <div className="flex items-center gap-2 text-[13px] min-w-0">
          <img
            src="/kairo-emblem.svg"
            alt="Kairo"
            className="h-6 w-6 rounded-sm md:hidden"
          />
          <span className="hidden sm:inline text-secondary-foreground">Workspace</span>
          <span className="hidden sm:inline text-muted-foreground">/</span>
          <span className="truncate font-medium text-foreground">{pageTitle}</span>
        </div>
      </div>

      {/* Right: Search, Provider Status, Voice, Notifications, Profile */}
      <div className="flex items-center gap-2 sm:gap-3">
        <button
          type="button"
          onClick={() => setCommandPaletteOpen(true)}
          className="hidden sm:flex h-8 w-56 lg:w-72 items-center justify-between rounded-lg border border-border bg-sidebar px-2.5 text-[13px] text-muted-foreground transition-colors hover:border-primary/60 hover:text-secondary-foreground"
        >
          <span className="flex items-center gap-2 truncate">
            <Search className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Search anything...</span>
          </span>
          <kbd className="rounded-sm border border-border bg-surface px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
            ⌘K
          </kbd>
        </button>

        <button
          type="button"
          onClick={() => navigate('/settings?tab=providers')}
          title="Configure simulated AI provider"
          className={cn(
            'hidden xl:flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono text-[11px] font-medium transition-colors hover:border-primary/60',
            statusConfig.pill,
            statusConfig.text
          )}
        >
          <span className={cn('h-1.5 w-1.5 rounded-full', statusConfig.dot)} />
          <span>{statusConfig.label}</span>
        </button>

        <button
          type="button"
          onClick={() => navigate('/voice')}
          className="flex h-8 items-center gap-1.5 rounded-lg border border-border bg-surface-elevated px-2.5 text-xs font-medium text-foreground transition-colors hover:border-primary"
        >
          <Mic className="h-3.5 w-3.5 text-primary" />
          <span className="hidden sm:inline">Voice</span>
        </button>

        <button
          type="button"
          onClick={() => navigate('/notifications')}
          aria-label={`Notifications (${unreadCount} unread)`}
          className="relative flex h-8 w-8 items-center justify-center rounded-lg text-secondary-foreground transition-colors hover:bg-surface-hover hover:text-foreground"
        >
          <Bell className="h-4 w-4" />
          {unreadCount > 0 && (
            <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-primary" />
          )}
        </button>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label="User account menu"
              className="flex h-8 w-8 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90"
            >
              {user.avatarInitials}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            <div className="px-2.5 py-1.5">
              <p className="text-[13px] font-medium text-foreground">{user.name}</p>
              <p className="font-mono text-[11px] text-muted-foreground truncate">
                {user.email}
              </p>
            </div>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => navigate('/settings')}>
              Profile & Settings
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => navigate('/onboarding')}>
              <Sparkles className="h-3.5 w-3.5 text-primary" />
              Onboarding Tour
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={async () => {
                await logout();
                navigate('/login', { replace: true });
              }}
            >
              Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
