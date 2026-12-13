import type { AuthUser, UserRole } from '@aitdemo/shared';

/** How each role is shown in the UI (SPEC 12: "Admin" and "User"). */
export const ROLE_LABELS: Readonly<Record<UserRole, string>> = {
  ADMIN: 'Admin',
  MEMBER: 'User',
};

export function roleLabel(role: UserRole): string {
  return ROLE_LABELS[role];
}

/** Up to two initials from the display name: "Anna Svensson" -> "AS", "Admin" -> "A". */
export function initials(displayName: string): string {
  const letters = displayName
    .trim()
    .split(/\s+/)
    .filter((word) => word !== '')
    .map((word) => word.charAt(0).toUpperCase());
  if (letters.length <= 2) return letters.join('');
  return `${letters[0] ?? ''}${letters.at(-1) ?? ''}`;
}

/** Number of avatar colours (`--color-avatar-1..4` in tokens.css). */
export const AVATAR_COLOR_COUNT = 4;

/**
 * Deterministic avatar colour (1-based) from the username, so a user always gets the same
 * colour: the sum of the character codes, modulo the palette size.
 */
export function avatarColorIndex(username: string): number {
  let sum = 0;
  for (const character of username) {
    sum += character.codePointAt(0) ?? 0;
  }
  return (sum % AVATAR_COLOR_COUNT) + 1;
}

/**
 * Demo accounts shown on the login screen with a one-click "fill in" (the owner asked for it,
 * SPEC 12). These are the documented seed values, not secrets, and the README says the block
 * must be removed for any real use.
 */
export interface DemoAccount {
  readonly username: string;
  readonly password: string;
  readonly role: UserRole;
  readonly description: string;
}

export const DEMO_ACCOUNTS: readonly DemoAccount[] = [
  { username: 'admin', password: 'admin123', role: 'ADMIN', description: 'Whole shop' },
  { username: 'anna', password: 'anna123', role: 'MEMBER', description: 'M-001, Silver' },
  { username: 'erik', password: 'erik123', role: 'MEMBER', description: 'M-002, Gold' },
];

/** Everyone lands on the dashboard after signing in (SPEC 14). */
export const HOME_PATH = '/';

export function isAdmin(user: Pick<AuthUser, 'role'>): boolean {
  return user.role === 'ADMIN';
}
