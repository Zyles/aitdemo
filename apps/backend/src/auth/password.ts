import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

/**
 * Password hashing with `scrypt` from `node:crypto` (SPEC section 12): no native dependency.
 *
 * Stored format: `scrypt$N$r$p$salt$hash`, with the 16-byte random salt and the 32-byte key as
 * lower-case hex. The cost parameters travel with the hash, so they can be raised later without
 * invalidating existing passwords (verification reads them from the stored value).
 */

export interface ScryptParams {
  /** CPU/memory cost, a power of two. */
  readonly N: number;
  /** Block size. */
  readonly r: number;
  /** Parallelisation. */
  readonly p: number;
}

/** About 50 ms and 16 MiB per hash on a laptop: the OWASP minimum for scrypt. */
export const DEFAULT_SCRYPT_PARAMS: ScryptParams = { N: 16_384, r: 8, p: 1 };

/** Cheap parameters for tests and the in-memory test apps. Never use them for real accounts. */
export const TEST_SCRYPT_PARAMS: ScryptParams = { N: 1024, r: 8, p: 1 };

const SCHEME = 'scrypt';
const SALT_BYTES = 16;
const KEY_BYTES = 32;

/** Bounds for parameters read back from the database, so a tampered row cannot hang the server. */
const MAX_N = 1_048_576;
const MAX_R = 32;
const MAX_P = 16;

function isPowerOfTwo(n: number): boolean {
  return Number.isSafeInteger(n) && n > 1 && (n & (n - 1)) === 0;
}

function isValidParams({ N, r, p }: ScryptParams): boolean {
  return (
    isPowerOfTwo(N) &&
    N <= MAX_N &&
    Number.isInteger(r) &&
    r >= 1 &&
    r <= MAX_R &&
    Number.isInteger(p) &&
    p >= 1 &&
    p <= MAX_P
  );
}

function deriveKey(password: string, salt: Buffer, params: ScryptParams): Promise<Buffer> {
  const { N, r, p } = params;
  return new Promise((resolve, reject) => {
    scrypt(password, salt, KEY_BYTES, { N, r, p, maxmem: 256 * N * r * p }, (error, key) => {
      if (error === null) {
        resolve(key);
      } else {
        reject(error);
      }
    });
  });
}

/** Hashes a password with a fresh random salt. */
export async function hashPassword(
  password: string,
  params: ScryptParams = DEFAULT_SCRYPT_PARAMS,
): Promise<string> {
  if (!isValidParams(params)) {
    throw new RangeError('Invalid scrypt parameters');
  }
  const salt = randomBytes(SALT_BYTES);
  const key = await deriveKey(password, salt, params);
  return [SCHEME, params.N, params.r, params.p, salt.toString('hex'), key.toString('hex')].join(
    '$',
  );
}

interface ParsedHash {
  readonly params: ScryptParams;
  readonly salt: Buffer;
  readonly key: Buffer;
}

const DIGITS = /^\d{1,7}$/;
const SALT_HEX = new RegExp(`^[0-9a-f]{${String(SALT_BYTES * 2)}}$`);
const KEY_HEX = new RegExp(`^[0-9a-f]{${String(KEY_BYTES * 2)}}$`);

/** Parses a stored hash, or `null` when it is not exactly in our format. */
export function parsePasswordHash(stored: string): ParsedHash | null {
  const parts = stored.split('$');
  if (parts.length !== 6) {
    return null;
  }
  const [scheme = '', n = '', r = '', p = '', salt = '', key = ''] = parts;
  if (scheme !== SCHEME || ![n, r, p].every((part) => DIGITS.test(part))) {
    return null;
  }
  const params = { N: Number(n), r: Number(r), p: Number(p) };
  if (!isValidParams(params) || !SALT_HEX.test(salt) || !KEY_HEX.test(key)) {
    return null;
  }
  return { params, salt: Buffer.from(salt, 'hex'), key: Buffer.from(key, 'hex') };
}

/**
 * True when `password` matches `stored`. Compares with `timingSafeEqual`. A malformed stored
 * value never matches (and never throws).
 */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parsed = parsePasswordHash(stored);
  if (parsed === null) {
    return false;
  }
  const key = await deriveKey(password, parsed.salt, parsed.params);
  return timingSafeEqual(key, parsed.key);
}

let dummyHash: Promise<string> | undefined;

/**
 * Burns the same time as checking a real password (default cost), for a username that does not
 * exist. Login then takes about as long for an unknown user as for a wrong password, so response
 * times do not reveal which usernames exist. Always resolves to `false`.
 */
export async function verifyAgainstDummy(password: string): Promise<false> {
  dummyHash ??= hashPassword(randomBytes(SALT_BYTES).toString('hex'));
  await verifyPassword(password, await dummyHash);
  return false;
}
