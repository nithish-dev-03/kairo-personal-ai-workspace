import { Outlet } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';
import { AppHeader } from './app-header';
import { AppSidebar } from './app-sidebar';
import { CommandPalette } from './command-palette';
import { MobileNavigation } from './mobile-navigation';

/**
 * Unified authenticated workspace shell:
 * persistent sidebar + top header + responsive main content outlet.
 */
export function AppLayout() {
  const collapsed = useWorkspaceStore((s) => s.sidebarCollapsed);

  return (
    <div className="min-h-screen bg-background text-foreground">
      <AppSidebar />
      <MobileNavigation />
      <CommandPalette />

      <div
        className={cn(
          'flex min-h-screen flex-col transition-[padding] duration-200',
          collapsed ? 'md:pl-16' : 'md:pl-60'
        )}
      >
        <AppHeader />
        <main className="flex-1 min-w-0">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
