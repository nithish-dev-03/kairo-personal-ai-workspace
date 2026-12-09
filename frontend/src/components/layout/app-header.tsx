import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Bell, Menu, Mic, Plug, Search, ShieldCheck, Sparkles } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { hasPlatformAdminAccess } from '@/features/admin/utils/permissions';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/store/useAuthStore';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';
import { PRIMARY_NAV_ITEMS, ROUTE_TITLES } from './nav-items';

const HEADER_PILL_ROUTES = PRIMARY_NAV_ITEMS.filter((item) =>
  [
    'Overview',
    'AI Assistant',
    'Memory',
    'Knowledge Base',
    'Tasks',
    'Workflows',
    'Integrations',
  ].includes(item.label)
);

/**
 * Top workspace header with luminous pill tabs, Command Palette trigger (⌘K),
 * Gemini provider status pill, Voice shortcut, and Notifications trigger.
 */
export function AppHeader() {
  const location = useLocation();
  const navigate = useNavigate();
  const authUser = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const showAdminEntry = hasPlatformAdminAccess(authUser);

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
      dot: 'bg-success animate-pulse',
      text: 'text-foreground',
      pill: 'bg-primary-muted/70 border-primary/40',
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
    <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-2 sm:gap-3 border-b border-border bg-sidebar/65 px-3 sm:px-4 glass-surface lg:px-6">
      {/* Left: Mobile drawer button + Quick Pill Nav + Breadcrumb */}
      <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
        <button
          type="button"
          onClick={() => setMobileNavOpen(true)}
          aria-label="Open navigation menu"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-border bg-surface text-foreground md:hidden"
        >
          <Menu className="h-5 w-5" />
        </button>

        <div className="flex items-center gap-2 text-[13px] min-w-0 xl:hidden">
          <img
            src="/kairo-emblem.svg"
            alt="Kairo"
            className="h-6 w-6 rounded-sm md:hidden"
          />
          <span className="hidden sm:inline text-secondary-foreground">Workspace</span>
          <span className="hidden sm:inline text-muted-foreground">/</span>
          <span className="truncate font-medium text-foreground">{pageTitle}</span>
        </div>

        <nav className="hidden xl:flex items-center gap-1" aria-label="Quick navigation">
          {HEADER_PILL_ROUTES.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                cn(
                  'rounded-full px-3.5 py-1.5 text-[12px] font-medium transition-all duration-150',
                  isActive
                    ? 'border border-white/25 bg-white/[0.08] text-foreground shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'
                    : 'border border-transparent text-secondary-foreground hover:bg-surface-hover/70 hover:text-foreground'
                )
              }
            >
              {item.label}
            </NavLink>
          ))}
        </nav>
      </div>

      {/* Right: Search, Provider Status, Voice, Notifications, Profile */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setCommandPaletteOpen(true)}
          className="hidden sm:flex h-8 w-44 lg:w-56 items-center justify-between rounded-full border border-border bg-surface glass-control px-3 text-[12px] text-muted-foreground transition-colors hover:border-primary/60 hover:text-secondary-foreground"
        >
          <span className="flex items-center gap-2 truncate">
            <Search className="h-3.5 w-3.5 shrink-0 text-info" />
            <span className="truncate">Search anything...</span>
          </span>
          <kbd className="rounded-full border border-border bg-surface-elevated px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
            ⌘K
          </kbd>
        </button>

        <button
          type="button"
          onClick={() => navigate('/settings?tab=providers')}
          title="Configure Gemini AI provider"
          className={cn(
            'hidden 2xl:flex items-center gap-1.5 rounded-full border glass-control px-3 py-1 font-mono text-[11px] font-medium transition-colors hover:border-primary/70',
            statusConfig.pill,
            statusConfig.text
          )}
        >
          <span className={cn('h-1.5 w-1.5 rounded-full', statusConfig.dot)} />
          <span>{statusConfig.label}</span>
        </button>

        <button
          type="button"
          onClick={() => navigate('/integrations')}
          className="flex xl:hidden h-8 items-center gap-1.5 rounded-full border border-border bg-surface-elevated glass-control px-3 text-xs font-medium text-foreground transition-colors hover:border-white/25"
        >
          <Plug className="h-3.5 w-3.5 text-primary" />
          <span className="hidden sm:inline">Integrations</span>
        </button>

        <button
          type="button"
          onClick={() => navigate('/voice')}
          className="flex h-8 items-center gap-1.5 rounded-full border border-border bg-surface-elevated glass-control px-3 text-xs font-medium text-foreground transition-colors hover:border-white/25"
        >
          <Mic className="h-3.5 w-3.5 text-info" />
          <span className="hidden sm:inline">Voice</span>
        </button>

        <button
          type="button"
          onClick={() => navigate('/notifications')}
          aria-label={`Notifications (${unreadCount} unread)`}
          className="relative flex h-8 w-8 items-center justify-center rounded-full border border-border-subtle bg-surface glass-control text-secondary-foreground transition-colors hover:border-primary/50 hover:text-foreground"
        >
          <Bell className="h-4 w-4" />
          {unreadCount > 0 && (
            <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-primary shadow-[0_0_8px_#9d6bff]" />
          )}
        </button>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label="User account menu"
              className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-[#a78bfa] to-[#6d28d9] text-xs font-semibold text-white ring-2 ring-primary/35 shadow-[0_0_16px_rgba(139,92,246,0.35)] transition-transform hover:scale-105"
            >
              {user.avatarInitials}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <div className="px-2.5 py-1.5 space-y-1">
              <p className="text-[13px] font-medium text-foreground">{user.name}</p>
              <p className="font-mono text-[11px] text-muted-foreground truncate">
                {user.email}
              </p>
              <div className="flex flex-wrap items-center gap-1 pt-0.5">
                <Badge variant="elevated" className="font-mono text-[10px]">
                  Platform: {user.platformRole}
                </Badge>
                <Badge variant="elevated" className="font-mono text-[10px]">
                  WS: {user.workspaceRole}
                </Badge>
              </div>
            </div>
            <DropdownMenuSeparator />
            {showAdminEntry && (
              <DropdownMenuItem onClick={() => navigate('/admin')}>
                <ShieldCheck className="h-3.5 w-3.5 text-primary" />
                Admin Panel
              </DropdownMenuItem>
            )}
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
