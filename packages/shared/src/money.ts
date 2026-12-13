import { MAX_AMOUNT_MINOR, MILLI_PER_UNIT, MINOR_UNITS_PER_SEK } from './constants.ts';
import { messages } from './messages.ts';
import { err, ok, type ParseError, type Result } from './result.ts';

/** Accepted SEK input: digits, optionally followed by a dot and one or two decimals. */
export const SEK_AMOUNT_PATTERN = /^(\d+)(?:\.(\d{1,2}))?$/;

/** Accepted decimal input for rates and multipliers: up to three decimals (milli precision). */
export const MILLI_DECIMAL_PATTERN = /^(\d+)(?:\.(\d{1,3}))?$/;

export type SekParseErrorCode = 'EMPTY' | 'INVALID_FORMAT' | 'NOT_POSITIVE' | 'TOO_LARGE';
export type SekParseError = ParseError<SekParseErrorCode>;

export type MilliParseErrorCode = 'EMPTY' | 'INVALID_FORMAT' | 'TOO_LARGE';
export type MilliParseError = ParseError<MilliParseErrorCode>;

/** More integer digits than this can never be a valid amount (guards Number precision). */
const MAX_INTEGER_DIGITS = 12;

/** Largest value `parseDecimalToMilli` returns (1,000,000.000). Schemas apply tighter bounds. */
export const MAX_PARSED_MILLI = 1_000_000_000;

/** Splits an already validated decimal string into its whole and fraction digits. */
function splitDecimal(input: string): { whole: string; fraction: string } {
  const dot = input.indexOf('.');
  if (dot === -1) {
    return { whole: input, fraction: '' };
  }
  return { whole: input.slice(0, dot), fraction: input.slice(dot + 1) };
}

function stripLeadingZeros(digits: string): string {
  const stripped = digits.replace(/^0+/, '');
  return stripped === '' ? '0' : stripped;
}

/**
 * Parses a user-typed SEK amount (`"99.99"`) into öre (`9999`) without floating point maths.
 * Rejects empty input, whitespace, signs, commas, exponents, more than two decimals, zero and
 * amounts above `MAX_AMOUNT_MINOR`.
 */
export function parseSekToMinor(input: string): Result<number, SekParseError> {
  if (input === '') {
    return err({ code: 'EMPTY', message: messages.sek.required });
  }
  if (input.startsWith('-')) {
    return err({ code: 'NOT_POSITIVE', message: messages.sek.positive });
  }
  if (!SEK_AMOUNT_PATTERN.test(input)) {
    return err({ code: 'INVALID_FORMAT', message: messages.sek.format });
  }
  const { whole, fraction } = splitDecimal(input);
  const wholeDigits = stripLeadingZeros(whole);
  if (wholeDigits.length > MAX_INTEGER_DIGITS) {
    return err({ code: 'TOO_LARGE', message: tooLargeMessage() });
  }
  const fractionDigits = fraction.padEnd(2, '0');
  const minor = Number(wholeDigits) * MINOR_UNITS_PER_SEK + Number(fractionDigits);
  if (minor === 0) {
    return err({ code: 'NOT_POSITIVE', message: messages.sek.positive });
  }
  if (minor > MAX_AMOUNT_MINOR) {
    return err({ code: 'TOO_LARGE', message: tooLargeMessage() });
  }
  return ok(minor);
}

function tooLargeMessage(): string {
  return messages.sek.tooLarge(formatSek(MAX_AMOUNT_MINOR));
}

/** Non-breaking space (U+00A0) between the amount and `SEK` in `formatSek`. */
export const SEK_SEPARATOR = '\u00A0';

/** Inserts `,` thousands separators into a string of digits. */
function groupThousands(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function assertSafeInteger(value: number, name: string): void {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`${name} must be a safe integer, got ${String(value)}`);
  }
}

/** Splits an integer into its sign and the whole and remainder parts for `divisor`. */
function splitInteger(
  value: number,
  divisor: number,
): { negative: boolean; whole: number; remainder: number } {
  const negative = value < 0;
  const abs = Math.abs(value);
  const remainder = abs % divisor;
  return { negative, whole: (abs - remainder) / divisor, remainder };
}

/**
 * Formats öre as a plain decimal SEK string without prefix or grouping, as typed into a form:
 * `9999 -> "99.99"`, `9990 -> "99.90"`, `10000 -> "100"`.
 */
export function formatMinorAsDecimal(minor: number): string {
  assertSafeInteger(minor, 'minor');
  const { negative, whole, remainder } = splitInteger(minor, MINOR_UNITS_PER_SEK);
  const sign = negative ? '-' : '';
  if (remainder === 0) {
    return `${sign}${String(whole)}`;
  }
  return `${sign}${String(whole)}.${String(remainder).padStart(2, '0')}`;
}

/**
 * Formats öre for display, currency code after the amount (SPEC section 13 item 4):
 * `9999 -> "99.99 SEK"`, `10000 -> "100 SEK"`, `123456789 -> "1,234,567.89 SEK"`. The space
 * before `SEK` is a non-breaking space (U+00A0, `SEK_SEPARATOR`) so the code never wraps onto
 * its own line. Whole amounts drop the decimals; thousands are grouped with `,`.
 */
export function formatSek(minor: number): string {
  assertSafeInteger(minor, 'minor');
  const { negative, whole, remainder } = splitInteger(minor, MINOR_UNITS_PER_SEK);
  const sign = negative ? '-' : '';
  const wholeText = groupThousands(String(whole));
  const fractionText = remainder === 0 ? '' : `.${String(remainder).padStart(2, '0')}`;
  return `${sign}${wholeText}${fractionText}${SEK_SEPARATOR}SEK`;
}

/** Formats a points total with thousands separators: `1234567 -> "1,234,567"`. */
export function formatPoints(points: number): string {
  assertSafeInteger(points, 'points');
  const sign = points < 0 ? '-' : '';
  return `${sign}${groupThousands(String(Math.abs(points)))}`;
}

/**
 * Parses a decimal rate or multiplier (`"1.5"`) into integer thousandths (`1500`) without
 * floating point maths. At most three decimals. Range checks (for example multiplier >= 1) are
 * done by the schemas (`validate`), not here.
 */
export function parseDecimalToMilli(input: string): Result<number, MilliParseError> {
  if (input === '') {
    return err({ code: 'EMPTY', message: messages.decimal.required });
  }
  if (!MILLI_DECIMAL_PATTERN.test(input)) {
    return err({ code: 'INVALID_FORMAT', message: messages.decimal.format });
  }
  const { whole, fraction } = splitDecimal(input);
  const wholeDigits = stripLeadingZeros(whole);
  if (wholeDigits.length > MAX_INTEGER_DIGITS) {
    return err({ code: 'TOO_LARGE', message: messages.decimal.tooLarge });
  }
  const fractionDigits = fraction.padEnd(3, '0');
  const milli = Number(wholeDigits) * MILLI_PER_UNIT + Number(fractionDigits);
  if (milli > MAX_PARSED_MILLI) {
    return err({ code: 'TOO_LARGE', message: messages.decimal.tooLarge });
  }
  return ok(milli);
}

/** Formats integer thousandths as a short decimal: `1500 -> "1.5"`, `2000 -> "2"`, `1 -> "0.001"`. */
export function formatMilli(milli: number): string {
  assertSafeInteger(milli, 'milli');
  const { negative, whole, remainder } = splitInteger(milli, MILLI_PER_UNIT);
  const sign = negative ? '-' : '';
  if (remainder === 0) {
    return `${sign}${String(whole)}`;
  }
  const fraction = String(remainder).padStart(3, '0').replace(/0+$/, '');
  return `${sign}${String(whole)}.${fraction}`;
}

/** Formats a multiplier for display: `2000 -> "2x"`, `1500 -> "1.5x"`. */
export function formatMultiplier(multiplierMilli: number): string {
  return `${formatMilli(multiplierMilli)}x`;
}
