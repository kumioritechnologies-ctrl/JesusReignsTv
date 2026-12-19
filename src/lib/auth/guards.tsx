import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { justSignedOut, useAuth } from './AuthProvider';
import { canAccess, type AdminArea } from './roles';
import { PageLoader } from '@/components/ui/Spinner';
import { NotAllowed } from '@/components/ui/StatePanels';

/** Members-only pages. Sends visitors to login and brings them back afterwards. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { loading, user } = useAuth();
  const location = useLocation();
  if (loading) return <PageLoader label="Checking your sign-in" />;
  if (!user) {
    if (justSignedOut()) return <Navigate to="/" replace />;
    const next = location.pathname + location.search;
    return <Navigate to={`/login?next=${encodeURIComponent(next)}`} replace />;
  }
  return <>{children}</>;
}

/** Staff-only pages. `area` picks the roles allowed (see ADMIN_AREAS). */
export function RequireStaff({ area = 'overview', children }: { area?: AdminArea; children: ReactNode }) {
  const { loading, user, roles } = useAuth();
  const location = useLocation();
  if (loading) return <PageLoader label="Checking your access" />;
  if (!user) {
    if (justSignedOut()) return <Navigate to="/" replace />;
    return <Navigate to={`/login?next=${encodeURIComponent(location.pathname)}`} replace />;
  }
  if (!canAccess(area, roles)) return <NotAllowed />;
  return <>{children}</>;
}

/** Pages that make no sense when already signed in (login, register). */
export function GuestOnly({ children }: { children: ReactNode }) {
  const { loading, user } = useAuth();
  if (loading) return <PageLoader label="Loading" />;
  if (user) return <Navigate to="/member" replace />;
  return <>{children}</>;
}

export { safeNextPath } from './paths';
