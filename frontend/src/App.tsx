import { useEffect } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter } from 'react-router-dom';
import { Toaster } from 'sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { applyWorkspaceThemeColors } from '@/lib/theme';
import { AppRouter } from '@/routes/AppRouter';
import { useAssistantStore } from '@/store/useAssistantStore';
import { useAuthStore } from '@/store/useAuthStore';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      retry: false,
    },
  },
});

/**
 * Root application component configuring TanStack Query, React Router,
 * auth session hydration, workspace bootstrap, and Sonner notifications.
 */
export function App() {
  const authStatus = useAuthStore((s) => s.status);
  const initializeAuth = useAuthStore((s) => s.initializeAuth);
  const bootstrapWorkspace = useWorkspaceStore((s) => s.bootstrapWorkspace);
  const resetWorkspace = useWorkspaceStore((s) => s.resetWorkspace);
  const initializeAssistant = useAssistantStore((s) => s.initialize);
  const resetAssistant = useAssistantStore((s) => s.resetAssistant);
  const compactDensity = useWorkspaceStore((s) => s.preferences.compactDensity);
  const reducedAnimations = useWorkspaceStore((s) => s.preferences.reducedAnimations);
  const themeColors = useWorkspaceStore((s) => s.preferences.themeColors);

  useEffect(() => {
    document.documentElement.dataset.density = compactDensity ? 'compact' : 'comfortable';
    document.documentElement.dataset.reducedMotion = reducedAnimations ? 'true' : 'false';
  }, [compactDensity, reducedAnimations]);

  useEffect(() => {
    applyWorkspaceThemeColors(themeColors);
  }, [themeColors]);

  useEffect(() => {
    void initializeAuth();
  }, [initializeAuth]);

  useEffect(() => {
    if (authStatus === 'authenticated') {
      void bootstrapWorkspace();
      void initializeAssistant();
    } else if (authStatus === 'unauthenticated') {
      resetWorkspace();
      resetAssistant();
    }
  }, [
    authStatus,
    bootstrapWorkspace,
    initializeAssistant,
    resetAssistant,
    resetWorkspace,
  ]);

  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider delayDuration={150}>
        <BrowserRouter>
          <AppRouter />
          <Toaster
            theme="dark"
            position="bottom-right"
            toastOptions={{
              style: {
                background: 'rgba(22, 25, 38, 0.86)',
                backdropFilter: 'blur(24px) saturate(150%)',
                WebkitBackdropFilter: 'blur(24px) saturate(150%)',
                border: '1px solid rgba(255, 255, 255, 0.14)',
                boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.08), 0 16px 38px rgba(0,0,0,0.55)',
                color: '#F4F6FA',
              },
            }}
          />
        </BrowserRouter>
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
