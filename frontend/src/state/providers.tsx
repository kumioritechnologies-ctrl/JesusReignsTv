'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { Provider } from 'react-redux';
import { setAccessTokenProvider, setUnauthorizedHandler } from './api/client';
import { authApi } from './api/endpoints';
import { clearSession, ensureFreshToken, getAccessToken, hasSession } from './auth/oidc';
import { useAppDispatch } from './hooks';
import { authResolved, signedOut } from './slices/authSlice';
import { makeStore, type AppStore } from './store';

function AuthBootstrap() {
  const dispatch = useAppDispatch();

  useEffect(() => {
    let cancelled = false;
    const resolve = async () => {
      if (!hasSession()) {
        dispatch(authResolved(null));
        return;
      }
      try {
        const token = await ensureFreshToken();
        if (!token) {
          dispatch(authResolved(null));
          return;
        }
        const user = await authApi.me();
        if (!cancelled) dispatch(authResolved(user));
      } catch {
        if (!cancelled) dispatch(authResolved(null));
      }
    };
    void resolve();
    const timer = window.setInterval(() => {
      if (hasSession()) void ensureFreshToken();
    }, 60_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [dispatch]);

  return null;
}

export function AppProviders({ children }: { children: ReactNode }) {
  const [store] = useState<AppStore>(() => makeStore());
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: false },
        },
      }),
  );

  useEffect(() => {
    setAccessTokenProvider(getAccessToken);
    setUnauthorizedHandler(() => {
      clearSession();
      store.dispatch(signedOut());
    });
  }, [store]);

  return (
    <Provider store={store}>
      <QueryClientProvider client={queryClient}>
        <AuthBootstrap />
        {children}
      </QueryClientProvider>
    </Provider>
  );
}
