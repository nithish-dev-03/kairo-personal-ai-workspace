import { useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, LogOut, Menu, Shield, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/store/useAuthStore';
import { useAdminPermissions } from '../hooks/useAdminPermissions';
import { PlatformRoleBadge } from './UserStatusBadge';

export function AdminLayout() {
  const navigate = useNavigate();
  const location = useLocation();
  const logout = useAuthStore((s) => s.logout);
  const { user, allowedNavItems } = useAdminPermissions();
  const [mobileOpen, setMobileOpen] = useState(false);

  const activeItem =
    allowedNavItems.find((item) =>
      item.end
        ? location.pathname === item.to
        : location.pathname.startsWith(item.to),
    ) ?? allowedNavItems[0];

  const navContent = (
    <div className="flex h-full flex-col justify-between">
      <div className="flex flex-col overflow-y-auto">
        <div className="flex h-14 items-center justify-between border-b border-border px-4">
          <button
            type="button"
            onClick={() => {
              navigate('/admin');
              setMobileOpen(false);
            }}
            className="flex items-center gap-2.5 min-w-0 text-left"
          >
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary-muted text-primary">
              <Shield className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-foreground">
                Kairo Admin
              </p>
              <p className="truncate font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                Platform RBAC
              </p>
            </div>
          </button>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            aria-label="Close admin navigation"
            className="flex h-10 w-10 items-center justify-center rounded-lg text-secondary-foreground hover:bg-surface-hover hover:text-foreground md:hidden"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="px-3.5 pt-4 pb-1.5">
          <span className="font-mono text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            Governance
          </span>
        </div>

        <nav className="flex flex-col gap-1 px-2 pb-4" aria-label="Admin navigation">
          {allowedNavItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={() => setMobileOpen(false)}
                className={({ isActive }) =>
                  cn(
                    'flex min-h-[42px] items-center gap-2.5 rounded-xl px-3 py-2 text-[13px] transition-colors',
                    isActive
                      ? 'border border-white/15 bg-white/[0.08] text-foreground font-medium'
                      : 'border border-transparent text-secondary-foreground hover:bg-surface-hover hover:text-foreground',
                  )
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </NavLink>
            );
          })}
        </nav>
      </div>

      <div className="border-t border-border p-3 space-y-2">
        <div className="rounded-lg border border-border-subtle bg-surface p-2.5 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-xs font-medium text-foreground">
              {user?.name}
            </span>
            {user?.platform_role && <PlatformRoleBadge role={user.platform_role} />}
          </div>
          <p className="truncate font-mono text-[11px] text-muted-foreground">
            {user?.email}
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="w-full justify-start"
          onClick={() => navigate('/dashboard')}
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Return to Workspace</span>
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="w-full justify-start text-destructive hover:text-destructive"
          onClick={async () => {
            await logout();
            navigate('/login', { replace: true });
          }}
        >
          <LogOut className="h-3.5 w-3.5" />
          <span>Sign out</span>
        </Button>
      </div>
    </div>
  );

  return (
    <div className="relative min-h-dvh w-full bg-transparent text-foreground flex">
      <div className="pointer-events-none fixed inset-0 -z-10 overflow-hidden" aria-hidden="true">
        <div className="absolute -left-24 -top-24 h-[440px] w-[440px] rounded-full bg-[#38bdf8]/[0.07] blur-[140px]" />
        <div className="absolute right-[-6%] top-[20%] h-[380px] w-[380px] rounded-full bg-[#8b5cf6]/[0.08] blur-[140px]" />
      </div>

      {/* Desktop Admin Rail */}
      <aside className="fixed left-0 top-0 z-40 hidden h-dvh w-64 flex-col border-r border-border bg-sidebar glass-surface md:flex">
        {navContent}
      </aside>

      {/* Mobile Drawer */}
      <Dialog open={mobileOpen} onOpenChange={setMobileOpen}>
        <DialogContent className="left-0 top-0 h-dvh max-h-dvh w-[86vw] max-w-[300px] translate-x-0 translate-y-0 rounded-none border-y-0 border-l-0 border-r border-border bg-sidebar glass-elevated p-0 pb-[env(safe-area-inset-bottom)] [&>button]:hidden">
          <DialogTitle className="sr-only">Admin Navigation</DialogTitle>
          {navContent}
        </DialogContent>
      </Dialog>

      {/* Main Content */}
      <div className="flex min-h-dvh flex-1 flex-col min-w-0 md:pl-64">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-border bg-sidebar/70 px-3 sm:px-6 glass-surface">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open admin navigation"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-border bg-surface text-foreground md:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden sm:inline font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                Admin
              </span>
              <span className="hidden sm:inline text-muted-foreground">/</span>
              <h1 className="truncate font-medium text-foreground">
                {activeItem?.label ?? 'Administration'}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => navigate('/dashboard')}
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Workspace</span>
            </Button>
          </div>
        </header>

        <main className="flex-1 min-w-0">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
