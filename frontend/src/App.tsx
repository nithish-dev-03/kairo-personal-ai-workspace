import { useEffect } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter } from 'react-router-dom';
import { Toaster } from 'sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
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
                background: '#202628',
                border: '1px solid #303937',
                color: '#F1F3EF',
              },
            }}
          />
        </BrowserRouter>
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
