import { NavLink, useNavigate } from 'react-router-dom';
import {
  ChevronsUpDown,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  ShieldCheck,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { hasPlatformAdminAccess } from '@/features/admin/utils/permissions';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/store/useAuthStore';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';
import { PRIMARY_NAV_ITEMS, SECONDARY_NAV_ITEMS, type NavItem } from './nav-items';

interface SidebarLinkProps {
  item: NavItem;
  collapsed: boolean;
  hasUnreadNotifications?: boolean;
}

function SidebarLink({ item, collapsed, hasUnreadNotifications }: SidebarLinkProps) {
  const Icon = item.icon;

  const linkEl = (
    <NavLink
      to={item.to}
      className={({ isActive }) =>
        cn(
          'group relative flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-[13px] transition-all duration-150 min-h-[38px]',
          collapsed && 'justify-center px-0',
          isActive
            ? 'border border-white/15 bg-white/[0.08] text-foreground font-medium shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]'
            : 'border border-transparent text-secondary-foreground hover:bg-surface-hover hover:text-foreground'
        )
      }
    >
      <Icon className="h-[18px] w-[18px] shrink-0" />
      {!collapsed && <span className="truncate flex-1">{item.label}</span>}
      {item.badge && hasUnreadNotifications && (
        <span
          className={cn(
            'h-2 w-2 rounded-full bg-primary shrink-0',
            collapsed && 'absolute right-2 top-2'
          )}
          aria-label="Unread notifications"
        />
      )}
    </NavLink>
  );

  if (!collapsed) return linkEl;

  return (
    <Tooltip delayDuration={120}>
      <TooltipTrigger asChild>{linkEl}</TooltipTrigger>
      <TooltipContent side="right">{item.label}</TooltipContent>
    </Tooltip>
  );
}

/**
 * Persistent desktop navigation rail matching Kairo's Stitch sidebar architecture.
 */
export function AppSidebar() {
  const navigate = useNavigate();
  const authUser = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const showAdminEntry = hasPlatformAdminAccess(authUser);
  const collapsed = useWorkspaceStore((s) => s.sidebarCollapsed);
  const toggleSidebar = useWorkspaceStore((s) => s.toggleSidebar);
  const user = useWorkspaceStore((s) => s.user);
  const unreadCount = useWorkspaceStore(
    (s) => s.notifications.filter((n) => !n.read).length
  );

  return (
    <aside
      className={cn(
        'fixed left-0 top-0 z-40 hidden h-dvh flex-col justify-between border-r border-border bg-sidebar glass-surface select-none transition-[width] duration-200 md:flex',
        collapsed ? 'w-16' : 'w-60'
      )}
      aria-label="Workspace navigation"
    >
      <div className="flex flex-col flex-1 min-h-0">
        {/* Brand Header */}
        <div
          className={cn(
            'flex h-14 items-center border-b border-border px-3',
            collapsed ? 'justify-center' : 'justify-between'
          )}
        >
          {!collapsed && (
            <button
              type="button"
              onClick={() => navigate('/dashboard')}
              className="flex items-center gap-2.5 min-w-0 text-left focus-visible:outline-none"
            >
              <img
                src="/kairo-emblem.svg"
                alt="Kairo emblem"
                className="h-8 w-8 shrink-0 rounded-md"
              />
              <div className="flex flex-col min-w-0">
                <span className="truncate text-[15px] font-medium leading-tight text-foreground">
                  Kairo
                </span>
                <span className="truncate text-[11px] text-secondary-foreground">
                  {user.workspaceName}
                </span>
              </div>
            </button>
          )}
          <button
            type="button"
            onClick={toggleSidebar}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="flex h-8 w-8 items-center justify-center rounded-md text-secondary-foreground transition-colors hover:bg-surface-hover hover:text-foreground"
          >
            {collapsed ? (
              <PanelLeftOpen className="h-[18px] w-[18px]" />
            ) : (
              <PanelLeftClose className="h-[18px] w-[18px]" />
            )}
          </button>
        </div>

        {/* Section Header */}
        {!collapsed && (
          <div className="px-3.5 pt-4 pb-1.5">
            <span className="font-mono text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
              Workspace
            </span>
          </div>
        )}

        {/* Primary Links */}
        <nav className={cn('flex flex-1 min-h-0 flex-col gap-1 overflow-y-auto px-2 pb-2', collapsed && 'pt-3')}>
          {PRIMARY_NAV_ITEMS.map((item) => (
            <SidebarLink key={item.to} item={item} collapsed={collapsed} />
          ))}
        </nav>
      </div>

      {/* Bottom Utilities & Profile */}
      <div className="flex flex-col border-t border-border">
        <nav className="flex flex-col gap-1 px-2 pt-2">
          {showAdminEntry && (
            <SidebarLink
              item={{ label: 'Admin Panel', to: '/admin', icon: ShieldCheck }}
              collapsed={collapsed}
            />
          )}
          {SECONDARY_NAV_ITEMS.map((item) => (
            <SidebarLink
              key={item.to}
              item={item}
              collapsed={collapsed}
              hasUnreadNotifications={unreadCount > 0}
            />
          ))}
        </nav>

        <div className="p-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className={cn(
                  'flex w-full items-center rounded-lg border border-border bg-surface glass-control p-2 text-left transition-colors hover:bg-surface-hover',
                  collapsed ? 'justify-center' : 'justify-between gap-2'
                )}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
                    {user.avatarInitials}
                    <span className="absolute bottom-0 right-0 h-2 w-2 rounded-full bg-success ring-2 ring-surface" />
                  </div>
                  {!collapsed && (
                    <div className="flex flex-col min-w-0">
                      <span className="truncate text-[13px] font-medium text-foreground">
                        {user.name}
                      </span>
                      <span className="truncate font-mono text-[11px] text-secondary-foreground">
                        {user.platformRole} · WS {user.workspaceRole}
                      </span>
                    </div>
                  )}
                </div>
                {!collapsed && (
                  <ChevronsUpDown className="h-4 w-4 shrink-0 text-muted-foreground" />
                )}
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" side="top" className="w-56">
              <DropdownMenuItem onClick={() => navigate('/settings')}>
                <UserCheck className="h-4 w-4 text-primary" />
                <span>Workspace Settings</span>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => navigate('/onboarding')}>
                <Sparkles className="h-4 w-4 text-primary" />
                <span>Run Onboarding Setup</span>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={async () => {
                  await logout();
                  navigate('/login', { replace: true });
                }}
              >
                <LogOut className="h-4 w-4 text-destructive" />
                <span>Sign out</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </aside>
  );
}
