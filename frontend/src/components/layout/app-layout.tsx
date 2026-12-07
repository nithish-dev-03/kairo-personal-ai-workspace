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
    <div className="relative min-h-dvh bg-transparent text-foreground">
      {/* Subtle multi-tone ambient orbs so smoked glass cards refract balanced depth */}
      <div className="pointer-events-none fixed inset-0 -z-10 overflow-hidden" aria-hidden="true">
        <div className="absolute -left-24 -top-24 h-[440px] w-[440px] rounded-full bg-[#38bdf8]/[0.09] blur-[140px]" />
        <div className="absolute right-[-6%] top-[14%] h-[420px] w-[420px] rounded-full bg-[#8b5cf6]/[0.11] blur-[145px]" />
        <div className="absolute bottom-[-12%] left-[35%] h-[380px] w-[500px] rounded-full bg-[#34d399]/[0.06] blur-[150px]" />
      </div>

      <AppSidebar />
      <MobileNavigation />
      <CommandPalette />

      <div
        className={cn(
          'flex min-h-dvh min-w-0 flex-col transition-[padding] duration-200',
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
