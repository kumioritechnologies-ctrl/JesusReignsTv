import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { HelmetProvider } from 'react-helmet-async';
import { createBrowserRouter, Outlet, RouterProvider } from 'react-router-dom';
import { ScrollManager } from '@/components/layout/PublicLayout';
import { ToastProvider } from '@/components/ui/Toast';
import { AuthProvider } from '@/lib/auth';
import { ErrorBoundary } from './ErrorBoundary';
import { RouteError } from './RouteError';
import { routes } from './routes';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      refetchOnWindowFocus: false,
      // Retry flaky networks once; never retry "not allowed"/"not found".
      retry: (count, error) => {
        const status = (error as { status?: number; code?: string } | null)?.status;
        if (status && status >= 400 && status < 500) return false;
        return count < 1;
      },
    },
  },
});

function Root() {
  return (
    <AuthProvider>
      <ScrollManager />
      <Outlet />
    </AuthProvider>
  );
}

// Route and lazy-chunk errors are caught by the router, not by <ErrorBoundary>: without an errorElement React Router
// shows its raw developer screen. The pathless child keeps the branded panel inside <Root/> (auth context available).
const router = createBrowserRouter([
  {
    element: <Root />,
    errorElement: <RouteError bare />,
    children: [{ errorElement: <RouteError />, children: routes }],
  },
]);

export function App() {
  return (
    <ErrorBoundary>
      <HelmetProvider>
        <QueryClientProvider client={queryClient}>
          <ToastProvider>
            <RouterProvider router={router} />
          </ToastProvider>
        </QueryClientProvider>
      </HelmetProvider>
    </ErrorBoundary>
  );
}
