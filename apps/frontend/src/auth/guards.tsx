import type { UserRole } from '@aitdemo/shared';
import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { useAuth, useSignedInUser } from '@/auth/auth-context';
import { HOME_PATH } from '@/auth/roles';
import { ErrorState } from '@/components/states';
import { Skeleton } from '@/components/ui/skeleton';

/** Router state that /login reads to send the user back where they were going. */
export interface LoginRedirectState {
  from: string;
}

export function isLoginRedirectState(value: unknown): value is LoginRedirectState {
  return (
    typeof value === 'object' && value !== null && 'from' in value && typeof value.from === 'string'
  );
}

/** Where to go after signing in: the intended app path, never /login itself or another site. */
export function redirectTarget(state: unknown): string {
  if (!isLoginRedirectState(state)) return HOME_PATH;
  const { from } = state;
  if (!from.startsWith('/') || from.startsWith('//') || from.startsWith('/login')) {
    return HOME_PATH;
  }
  return from;
}

function SessionCheck() {
  return (
    <div
      aria-busy="true"
      className="flex min-h-svh flex-col items-center justify-center gap-3 bg-background p-6"
    >
      <p className="text-sm text-muted-foreground">Checking your session…</p>
      <Skeleton className="h-2 w-40" />
    </div>
  );
}

/**
 * Renders its children only for a signed-in user. Signed out: redirect to /login, keeping the
 * intended path (and query) so login can return there.
 */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { status, error, retry } = useAuth();
  const location = useLocation();
  if (status === 'loading') return <SessionCheck />;
  if (status === 'error') {
    return (
      <div className="flex min-h-svh items-center justify-center bg-background p-6">
        <ErrorState title="Could not check your session" error={error} onRetry={retry} />
      </div>
    );
  }
  if (status === 'signedOut') {
    const state: LoginRedirectState = { from: `${location.pathname}${location.search}` };
    return <Navigate to="/login" replace state={state} />;
  }
  return children;
}

/** Renders its children only for the given roles; anyone else goes to the dashboard. */
export function RequireRole({
  roles,
  children,
}: {
  roles: readonly UserRole[];
  children: ReactNode;
}) {
  const user = useSignedInUser();
  if (!roles.includes(user.role)) {
    return <Navigate to={HOME_PATH} replace />;
  }
  return children;
}

/** One route, a different page per role (for example Campaigns: editable for ADMIN). */
export function ByRole({ admin, member }: { admin: ReactNode; member: ReactNode }) {
  const user = useSignedInUser();
  return user.role === 'ADMIN' ? admin : member;
}
