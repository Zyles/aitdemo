import type { UserRecord } from '../modules/auth/auth.repository.ts';

/**
 * What data a request may see (SPEC section 12). Services take a scope on every read that a
 * MEMBER can reach, so the rule lives in the backend and not only in the UI.
 *
 * - `ALL`: an admin, or internal callers (the seed command).
 * - `MEMBER`: a member user, limited to their own member.
 */
export type DataScope =
  | { readonly kind: 'ALL' }
  | { readonly kind: 'MEMBER'; readonly memberId: number };

/** Full access. For admins and for internal callers such as the seed command. */
export const ALL_DATA: DataScope = { kind: 'ALL' };

/** The scope of a signed-in user. A MEMBER without a member link (impossible by CHECK) sees nothing. */
export function scopeOf(user: UserRecord): DataScope {
  if (user.role === 'ADMIN') {
    return ALL_DATA;
  }
  // The `users_member_link` CHECK guarantees a member for MEMBER users. `0` matches no row.
  return { kind: 'MEMBER', memberId: user.memberId ?? 0 };
}
