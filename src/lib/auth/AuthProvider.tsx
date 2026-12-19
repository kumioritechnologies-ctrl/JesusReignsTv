import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import type { Database } from '@/integrations/supabase/types';
import type { AppRole } from './roles';

export type Profile = Database['public']['Tables']['profiles']['Row'];

interface AuthState {
  /** True until the stored session has been read once. Guards wait on this. */
  loading: boolean;
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  profileLoading: boolean;
  roles: AppRole[];
  isStaff: boolean;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

/**
 * When a person presses "Sign out", the session ends a moment before the page that
 * asked for it can navigate away. Without this, the guard on that page would see
 * "no user" and send them to the sign-in page instead of letting them go home.
 * Guards ask `justSignedOut()` and, for a short moment after a deliberate sign-out,
 * send the visitor to the homepage instead.
 */
let deliberateSignOutAt = 0;
function markDeliberateSignOut() {
  deliberateSignOutAt = Date.now();
}
export function justSignedOut() {
  return Date.now() - deliberateSignOutAt < 1500;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      setSession(data.session);
      setLoading(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, next) => {
      setSession(next);
      setLoading(false);
      if (event === 'SIGNED_OUT') {
        // Never leave one person's private data cached for the next person on this device.
        queryClient.clear();
      }
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [queryClient]);

  const userId = session?.user.id ?? null;

  const profileQuery = useQuery({
    queryKey: ['profile', userId],
    enabled: !!userId,
    queryFn: async () => {
      const { data, error } = await supabase.from('profiles').select('*').eq('id', userId!).maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  const rolesQuery = useQuery({
    queryKey: ['roles', userId],
    enabled: !!userId,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from('user_roles').select('role').eq('user_id', userId!);
      if (error) throw error;
      return data.map((r) => r.role);
    },
  });

  const signOut = useCallback(async () => {
    markDeliberateSignOut();
    await supabase.auth.signOut();
  }, []);

  const refreshProfile = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: ['profile', userId] });
  }, [queryClient, userId]);

  const value = useMemo<AuthState>(() => {
    const roles = rolesQuery.data ?? [];
    return {
      loading: loading || (!!userId && rolesQuery.isLoading),
      session,
      user: session?.user ?? null,
      profile: profileQuery.data ?? null,
      profileLoading: !!userId && profileQuery.isLoading,
      roles,
      isStaff: roles.length > 0,
      signOut,
      refreshProfile,
    };
  }, [loading, userId, session, profileQuery.data, profileQuery.isLoading, rolesQuery.data, rolesQuery.isLoading, signOut, refreshProfile]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
