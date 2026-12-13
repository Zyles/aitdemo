/**
 * Sequential, human-readable IDs: `<PREFIX>-<number zero-padded to at least 3 digits>`
 * (`M-002`, `C-1000`, `U-001`). See SPEC sections 5 and 12. Transactions are not in this list:
 * a transaction's public ID is the one the caller sends (SPEC section 22), and its integer
 * primary key never leaves the database.
 */

export const ID_PREFIXES = {
  member: 'M',
  campaign: 'C',
  user: 'U',
} as const;

export type IdPrefix = (typeof ID_PREFIXES)[keyof typeof ID_PREFIXES];

/** Minimum number of digits after the dash. */
export const ID_MIN_DIGITS = 3;

export const MEMBER_ID_PATTERN = /^M-\d{3,}$/;
export const CAMPAIGN_ID_PATTERN = /^C-\d{3,}$/;
export const USER_ID_PATTERN = /^U-\d{3,}$/;

const ALL_PREFIXES: readonly IdPrefix[] = [
  ID_PREFIXES.member,
  ID_PREFIXES.campaign,
  ID_PREFIXES.user,
];

const ID_DIGITS_PATTERN = /^\d{3,}$/;

export interface ParsedId {
  readonly prefix: IdPrefix;
  readonly value: number;
}

/** `formatId('M', 7) -> "M-007"`, `formatId('M', 1000) -> "M-1000"`. `n` is a whole number from 1. */
export function formatId(prefix: IdPrefix, n: number): string {
  if (!Number.isSafeInteger(n) || n < 1) {
    throw new RangeError(`ID number must be a whole number from 1, got ${String(n)}`);
  }
  return `${prefix}-${String(n).padStart(ID_MIN_DIGITS, '0')}`;
}

/**
 * Parses `"M-007"` into `{ prefix: 'M', value: 7 }`. Returns `null` for anything that is not a
 * well-formed ID, for a prefix other than `expectedPrefix` (when given), and for numbers that are
 * zero or too large to be a safe integer.
 */
export function parseId(id: string, expectedPrefix?: IdPrefix): ParsedId | null {
  for (const prefix of ALL_PREFIXES) {
    if (!id.startsWith(`${prefix}-`)) {
      continue;
    }
    if (expectedPrefix !== undefined && prefix !== expectedPrefix) {
      return null;
    }
    const digits = id.slice(prefix.length + 1);
    if (!ID_DIGITS_PATTERN.test(digits)) {
      return null;
    }
    const value = Number(digits);
    if (value < 1 || !Number.isSafeInteger(value)) {
      return null;
    }
    return { prefix, value };
  }
  return null;
}

/**
 * Orders IDs by their numeric part so `C-999` sorts before `C-1000` (plain string comparison
 * would not). Unparseable IDs fall back to string order after all parseable ones.
 */
export function compareIds(a: string, b: string): number {
  const pa = parseId(a);
  const pb = parseId(b);
  if (pa !== null && pb !== null && pa.prefix === pb.prefix && pa.value !== pb.value) {
    return pa.value - pb.value;
  }
  if (pa !== null && pb === null) {
    return -1;
  }
  if (pa === null && pb !== null) {
    return 1;
  }
  if (a === b) {
    return 0;
  }
  return a < b ? -1 : 1;
}
