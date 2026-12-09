import { NavLink, useNavigate } from 'react-router-dom';
import { ShieldCheck, X } from 'lucide-react';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { hasPlatformAdminAccess } from '@/features/admin/utils/permissions';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/store/useAuthStore';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';
import { PRIMARY_NAV_ITEMS, SECONDARY_NAV_ITEMS } from './nav-items';

/**
 * Mobile drawer navigation with >= 44px touch targets for smaller viewports.
 */
export function MobileNavigation() {
  const navigate = useNavigate();
  const authUser = useAuthStore((s) => s.user);
  const showAdminEntry = hasPlatformAdminAccess(authUser);
  const open = useWorkspaceStore((s) => s.mobileNavOpen);
  const setOpen = useWorkspaceStore((s) => s.setMobileNavOpen);
  const user = useWorkspaceStore((s) => s.user);
  const unreadCount = useWorkspaceStore(
    (s) => s.notifications.filter((n) => !n.read).length
  );

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="left-0 top-0 h-dvh max-h-dvh w-[86vw] max-w-[300px] translate-x-0 translate-y-0 rounded-none border-y-0 border-l-0 border-r border-border bg-sidebar glass-elevated p-0 pb-[env(safe-area-inset-bottom)] [&>button]:hidden">
        <DialogTitle className="sr-only">Kairo Navigation</DialogTitle>
        <div className="flex h-full flex-col justify-between">
          <div className="flex flex-col overflow-y-auto">
            <div className="flex h-14 items-center justify-between border-b border-border px-4">
              <button
                type="button"
                onClick={() => {
                  navigate('/dashboard');
                  setOpen(false);
                }}
                className="flex items-center gap-2.5"
              >
                <img src="/kairo-emblem.svg" alt="Kairo" className="h-7 w-7 rounded-md" />
                <span className="text-[15px] font-medium text-foreground">Kairo</span>
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close navigation"
                className="flex h-10 w-10 items-center justify-center rounded-lg text-secondary-foreground hover:bg-surface-hover hover:text-foreground"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <nav className="flex flex-col gap-1 p-3">
              {PRIMARY_NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    onClick={() => setOpen(false)}
                    className={({ isActive }) =>
                      cn(
                        'flex min-h-[44px] items-center gap-3 rounded-lg px-3 text-sm transition-colors',
                        isActive
                          ? 'bg-primary-muted text-primary font-medium'
                          : 'text-secondary-foreground hover:bg-surface-hover hover:text-foreground'
                      )
                    }
                  >
                    <Icon className="h-[18px] w-[18px] shrink-0" />
                    <span>{item.label}</span>
                  </NavLink>
                );
              })}
            </nav>
          </div>

          <div className="border-t border-border p-3 space-y-2">
            {showAdminEntry && (
              <NavLink
                to="/admin"
                onClick={() => setOpen(false)}
                className={({ isActive }) =>
                  cn(
                    'flex min-h-[44px] items-center gap-3 rounded-lg px-3 text-sm transition-colors',
                    isActive
                      ? 'bg-primary-muted text-primary font-medium'
                      : 'text-secondary-foreground hover:bg-surface-hover hover:text-foreground'
                  )
                }
              >
                <ShieldCheck className="h-[18px] w-[18px]" />
                <span>Admin Panel</span>
              </NavLink>
            )}
            {SECONDARY_NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  onClick={() => setOpen(false)}
                  className={({ isActive }) =>
                    cn(
                      'flex min-h-[44px] items-center justify-between rounded-lg px-3 text-sm transition-colors',
                      isActive
                        ? 'bg-primary-muted text-primary font-medium'
                        : 'text-secondary-foreground hover:bg-surface-hover hover:text-foreground'
                    )
                  }
                >
                  <span className="flex items-center gap-3">
                    <Icon className="h-[18px] w-[18px]" />
                    <span>{item.label}</span>
                  </span>
                  {item.badge && unreadCount > 0 && (
                    <span className="rounded-sm bg-primary-muted px-1.5 py-0.5 font-mono text-[11px] text-primary">
                      {unreadCount}
                    </span>
                  )}
                </NavLink>
              );
            })}
            <div className="flex items-center gap-2.5 rounded-lg border border-border bg-surface p-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
                {user.avatarInitials}
              </div>
              <div className="min-w-0">
                <p className="truncate text-[13px] font-medium text-foreground">{user.name}</p>
                <p className="truncate font-mono text-[11px] text-secondary-foreground">
                  {user.workspaceSlug}
                </p>
              </div>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
