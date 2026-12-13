/** REST API base path (SPEC section 6). */
export const API_BASE_PATH = '/api/v1';

/** Name of the HTTP-only session cookie (SPEC section 12). */
export const SESSION_COOKIE_NAME = 'sid';

/**
 * CSRF guard: every state-changing request (POST, PUT, PATCH, DELETE) must send this header with
 * `CSRF_HEADER_VALUE`. A cross-site form cannot set a custom header. Lower case, as Node reports
 * header names (HTTP header names are case-insensitive).
 */
export const CSRF_HEADER_NAME = 'x-requested-with';

/** Required value of the `CSRF_HEADER_NAME` header. */
export const CSRF_HEADER_VALUE = 'aitdemo';

/** Öre per krona. Amounts are stored in minor units: SEK 99.99 is `9999`. */
export const MINOR_UNITS_PER_SEK = 100;

/** Rates and multipliers are stored as integer thousandths: 1.5 is `1500`. */
export const MILLI_PER_UNIT = 1000;

/** Multiplier used when no campaign applies (1x). */
export const BASE_MULTIPLIER_MILLI = 1000;

/** Smallest campaign multiplier (1x). */
export const MIN_MULTIPLIER_MILLI = 1000;

/** Largest campaign multiplier (100x). Keeps every points result far below 2^53. */
export const MAX_MULTIPLIER_MILLI = 100_000;

/** Largest tier earn rate (1000 points per SEK). Keeps every points result far below 2^53. */
export const MAX_EARN_RATE_MILLI = 1_000_000;

/** Longest transaction ID (the shop's own ID, which is also the idempotency key). */
export const TRANSACTION_ID_MAX_LENGTH = 64;

/**
 * Transaction IDs are chosen by the caller (a shop, a till, an admin), not by us: 1 to 64
 * characters, starting with a letter or digit, then letters, digits and `. _ : / -`. Matching is
 * exact (case sensitive) after trimming. No spaces.
 */
export const TRANSACTION_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:/-]*$/;

/** Largest transaction amount: SEK 10,000,000.00 in öre. */
export const MAX_AMOUNT_MINOR = 1_000_000_000;

/**
 * Divisor in the points formula:
 * `points = floor(amountMinor * earnRateMilli * multiplierMilli / (100 * 1000 * 1000))`.
 */
export const POINTS_DIVISOR = MINOR_UNITS_PER_SEK * MILLI_PER_UNIT * MILLI_PER_UNIT;

/** Largest tier `sortOrder`. Sort positions start at 0 and are never negative. */
export const MAX_SORT_ORDER = 999;
