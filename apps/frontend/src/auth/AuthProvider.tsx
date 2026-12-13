import type { AuthUser, LoginRequest } from '@aitdemo/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, type ReactNode } from 'react';
import { setUnauthorizedHandler } from '@/api/client';
import { login, logout } from '@/api/endpoints';
import { AuthContext, type AuthContextValue, type AuthStatus } from '@/auth/auth-context';
import { SESSION_QUERY_KEY, sessionQuery } from '@/auth/session';

/**
 * Holds the session (SPEC 12): loads `GET /auth/me` at start, signs in and out, and clears the
 * session when any API call answers 401 (RequireAuth then sends the user to /login).
 * Switching users also drops every cached response, so one user never sees another's data.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const session = useQuery(sessionQuery);

  const setSession = useCallback(
    (user: AuthUser | null) => {
      queryClient.removeQueries({
        predicate: (query) => query.queryKey[0] !== SESSION_QUERY_KEY[0],
      });
      queryClient.setQueryData(SESSION_QUERY_KEY, user);
    },
    [queryClient],
  );

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setSession(null);
    });
    return () => {
      setUnauthorizedHandler(null);
    };
  }, [setSession]);

  const signIn = useCallback(
    async (request: LoginRequest) => {
      const user = await login(request);
      setSession(user);
      return user;
    },
    [setSession],
  );

  // The local session is cleared even when the logout call fails (then the error is rethrown).
  const signOut = useCallback(async () => {
    try {
      await logout();
    } catch (error) {
      setSession(null);
      throw error;
    }
    setSession(null);
  }, [setSession]);

  const { refetch } = session;
  const retry = useCallback(() => {
    void refetch();
  }, [refetch]);

  const status: AuthStatus = session.isPending
    ? 'loading'
    : session.isError
      ? 'error'
      : session.data === null
        ? 'signedOut'
        : 'signedIn';
  const user = session.data ?? null;
  const value = useMemo<AuthContextValue>(
    () => ({ status, user, error: session.error, retry, signIn, signOut }),
    [status, user, session.error, retry, signIn, signOut],
  );

  return <AuthContext value={value}>{children}</AuthContext>;
}
