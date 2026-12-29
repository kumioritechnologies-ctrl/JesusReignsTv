import { useAppDispatch, useAppSelector } from '../hooks';
import { beginLogin, loginWithPassword, logout as oidcLogout } from './oidc';
import { authResolved } from '../slices/authSlice';
import { signedOut } from '../slices/authSlice';

export function useAuth() {
  const dispatch = useAppDispatch();
  const { status, user, error } = useAppSelector((state) => state.auth);
  return {
    status,
    user,
    error,
    isAuthenticated: status === 'authenticated' && user !== null,
    roles: user?.roles ?? [],
    hasRole: (role: string) => user?.roles.includes(role as never) ?? false,
    login: (returnTo = '/') => beginLogin(returnTo),
    passwordLogin: async (email: string, password: string) => {
      const user = await loginWithPassword(email, password);
      dispatch(authResolved(user));
      return user;
    },
    logout: () => {
      dispatch(signedOut());
      oidcLogout();
    },
  };
}

