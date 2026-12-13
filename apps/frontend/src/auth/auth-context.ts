import type { AuthUser, LoginRequest } from '@aitdemo/shared';
import { createContext, useContext } from 'react';

export type AuthStatus = 'loading' | 'error' | 'signedOut' | 'signedIn';

export interface AuthContextValue {
  status: AuthStatus;
  /** The signed-in user; null while loading, on error and when signed out. */
  user: AuthUser | null;
  /** Why the session check failed (status 'error'). */
  error: unknown;
  /** Checks the session again after an error. */
  retry: () => void;
  /** Signs in (throws the ApiError of a failed login) and returns the user. */
  signIn: (request: LoginRequest) => Promise<AuthUser>;
  /** Signs out on the server and forgets every cached response. */
  signOut: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (value === null) {
    throw new Error('useAuth must be used inside <AuthProvider>');
  }
  return value;
}

/** The signed-in user. Only for components rendered inside <RequireAuth>. */
export function useSignedInUser(): AuthUser {
  const { user } = useAuth();
  if (user === null) {
    throw new Error('useSignedInUser must be used inside <RequireAuth>');
  }
  return user;
}
