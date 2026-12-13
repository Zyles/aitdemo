import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, type RenderResult } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { createMemoryRouter, RouterProvider, type RouteObject } from 'react-router';
import { AuthProvider } from '@/auth/AuthProvider';
import { SESSION_QUERY_KEY } from '@/auth/session';
import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { routes as appRoutes } from '@/routes';
import { authUser } from '@/test/mock-api';

export function createTestQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Number.POSITIVE_INFINITY, refetchOnWindowFocus: false },
      mutations: { retry: false },
    },
  });
}

interface RenderOptions {
  /** Route to start at (full app routes) when no `element` is given. */
  route?: string;
  /**
   * The session at start: a demo username (default `admin`, matching `mockApi()`) or null for
   * signed out. Ignored with `loadSession`.
   */
  session?: string | null;
  /** Load the session from `GET /auth/me` at start, like the real app. */
  loadSession?: boolean;
}

type TestRouter = ReturnType<typeof createMemoryRouter>;

/**
 * Renders `element` (or the full app routes) with a fresh QueryClient, the AuthProvider, a
 * memory router and the toaster, and returns a user-event instance and the router.
 */
export function renderWithProviders(
  element: ReactElement | null,
  options: RenderOptions = {},
): RenderResult & { user: UserEvent; queryClient: QueryClient; router: TestRouter } {
  const queryClient = createTestQueryClient();
  if (options.loadSession !== true) {
    const session = options.session === undefined ? 'admin' : options.session;
    queryClient.setQueryData(SESSION_QUERY_KEY, session === null ? null : authUser(session));
  }
  const routes: RouteObject[] = element === null ? appRoutes : [{ path: '*', element }];
  const router = createMemoryRouter(routes, { initialEntries: [options.route ?? '/'] });
  const user = userEvent.setup();
  const result = render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <TooltipProvider>
          <RouterProvider router={router} />
          <Toaster />
        </TooltipProvider>
      </AuthProvider>
    </QueryClientProvider>,
  );
  return { ...result, user, queryClient, router };
}
