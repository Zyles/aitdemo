import { queryOptions } from '@tanstack/react-query';
import { getCurrentUser } from '@/api/endpoints';

/** Query key of the session (`GET /auth/me`). Every other cached query belongs to the user. */
export const SESSION_QUERY_KEY = ['auth', 'me'] as const;

/**
 * The signed-in user (`null` when signed out). Loaded once at start; afterwards only login,
 * logout and a 401 from any request change it.
 */
export const sessionQuery = queryOptions({
  queryKey: SESSION_QUERY_KEY,
  queryFn: ({ signal }) => getCurrentUser(signal),
  staleTime: Number.POSITIVE_INFINITY,
  gcTime: Number.POSITIVE_INFINITY,
  retry: false,
});
