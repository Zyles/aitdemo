import { describe, expect, it } from 'vite-plus/test';
import {
  MAX_AMOUNT_MINOR,
  MAX_PARSED_MILLI,
  SEK_SEPARATOR,
  formatMilli,
  formatMinorAsDecimal,
  formatMultiplier,
  formatPoints,
  formatSek,
  parseDecimalToMilli,
  parseSekToMinor,
} from '../src/index.ts';

function parseOrThrow(text: string): number {
  const parsed = parseSekToMinor(text);
  if (!parsed.ok) {
    throw new Error(`Test setup: ${text} should parse`);
  }
  return parsed.value;
}

describe('parseSekToMinor', () => {
  it.each([
    ['100', 10000],
    ['99.9', 9990],
    ['99.99', 9999],
    ['0.01', 1],
    ['1', 100],
    ['1.5', 150],
    ['1.05', 105],
    ['007', 700],
    ['0.10', 10],
    ['10000000', MAX_AMOUNT_MINOR],
    ['10000000.00', MAX_AMOUNT_MINOR],
    ['9999999.99', MAX_AMOUNT_MINOR - 1],
  ])('accepts %j as %i öre', (input, expected) => {
    expect(parseSekToMinor(input)).toEqual({ ok: true, value: expected });
  });

  it.each([
    ['0', 'NOT_POSITIVE'],
    ['0.00', 'NOT_POSITIVE'],
    ['000', 'NOT_POSITIVE'],
    ['-1', 'NOT_POSITIVE'],
    ['-0.5', 'NOT_POSITIVE'],
    ['1.234', 'INVALID_FORMAT'],
    ['1,5', 'INVALID_FORMAT'],
    ['abc', 'INVALID_FORMAT'],
    ['', 'EMPTY'],
    [' 1', 'INVALID_FORMAT'],
    ['1 ', 'INVALID_FORMAT'],
    ['1e3', 'INVALID_FORMAT'],
    ['+1', 'INVALID_FORMAT'],
    ['1.', 'INVALID_FORMAT'],
    ['.5', 'INVALID_FORMAT'],
    ['1 000', 'INVALID_FORMAT'],
    ['0x10', 'INVALID_FORMAT'],
    ['Infinity', 'INVALID_FORMAT'],
    ['NaN', 'INVALID_FORMAT'],
    ['١٠٠', 'INVALID_FORMAT'], // non-ASCII digits
    ['10000000.01', 'TOO_LARGE'],
    ['99999999999', 'TOO_LARGE'],
    ['1234567890123456789012345', 'TOO_LARGE'],
  ])('rejects %j with %s', (input, code) => {
    const result = parseSekToMinor(input);
    expect(result).toMatchObject({ ok: false, error: { code } });
    expect(result.ok ? '' : result.error.message).toMatch(/\S/);
  });

  it('gives user-facing messages', () => {
    expect(parseSekToMinor('')).toEqual({
      ok: false,
      error: { code: 'EMPTY', message: 'Amount is required' },
    });
    expect(parseSekToMinor('0')).toEqual({
      ok: false,
      error: { code: 'NOT_POSITIVE', message: 'Amount must be greater than 0' },
    });
    expect(parseSekToMinor('10000000.01')).toEqual({
      ok: false,
      error: { code: 'TOO_LARGE', message: 'Amount must be at most 10,000,000\u00A0SEK' },
    });
  });
});

describe('formatSek', () => {
  it.each([
    [10000, '100\u00A0SEK'],
    [9900, '99\u00A0SEK'],
    [9999, '99.99\u00A0SEK'],
    [9990, '99.90\u00A0SEK'],
    [1, '0.01\u00A0SEK'],
    [10, '0.10\u00A0SEK'],
    [0, '0\u00A0SEK'],
    [100000, '1,000\u00A0SEK'],
    [123456789, '1,234,567.89\u00A0SEK'],
    [MAX_AMOUNT_MINOR, '10,000,000\u00A0SEK'],
    [-9999, '-99.99\u00A0SEK'],
  ])('formats %i as %j', (input, expected) => {
    expect(formatSek(input)).toBe(expected);
  });

  it('puts the currency after the amount, joined by a non-breaking space', () => {
    expect(SEK_SEPARATOR.codePointAt(0)).toBe(0xa0);
    expect(SEK_SEPARATOR).toHaveLength(1);
    expect(formatSek(9999)).toBe(`99.99${SEK_SEPARATOR}SEK`);
    expect(formatSek(9999)).not.toContain(' ');
  });

  it('round-trips with parseSekToMinor', () => {
    for (const text of ['100', '99.99', '99.90', '0.01', '1234.5']) {
      const minor = parseOrThrow(text);
      expect(parseSekToMinor(formatMinorAsDecimal(minor))).toEqual({ ok: true, value: minor });
    }
  });

  it('rejects non-integers', () => {
    expect(() => formatSek(1.5)).toThrow(RangeError);
    expect(() => formatSek(Number.NaN)).toThrow(RangeError);
    expect(() => formatSek(Number.MAX_SAFE_INTEGER + 2)).toThrow(RangeError);
  });
});

describe('formatMinorAsDecimal', () => {
  it.each([
    [9999, '99.99'],
    [9990, '99.90'],
    [10000, '100'],
    [5, '0.05'],
    [0, '0'],
    [123456789, '1234567.89'],
    [-150, '-1.50'],
    [-200, '-2'],
  ])('formats %i as %j', (input, expected) => {
    expect(formatMinorAsDecimal(input)).toBe(expected);
  });

  it('rejects non-integers', () => {
    expect(() => formatMinorAsDecimal(0.5)).toThrow(RangeError);
  });
});

describe('formatPoints', () => {
  it.each([
    [0, '0'],
    [299, '299'],
    [1000, '1,000'],
    [1234567, '1,234,567'],
    [-1500, '-1,500'],
  ])('formats %i as %j', (input, expected) => {
    expect(formatPoints(input)).toBe(expected);
  });

  it('rejects non-integers', () => {
    expect(() => formatPoints(1.5)).toThrow(RangeError);
  });
});

describe('parseDecimalToMilli', () => {
  it.each([
    ['1', 1000],
    ['1.5', 1500],
    ['2', 2000],
    ['1.25', 1250],
    ['0.001', 1],
    ['0', 0],
    ['100', 100000],
    ['01.50', 1500],
  ])('parses %j as %i', (input, expected) => {
    expect(parseDecimalToMilli(input)).toEqual({ ok: true, value: expected });
  });

  it.each([
    ['', 'EMPTY'],
    ['1.2345', 'INVALID_FORMAT'],
    ['1,5', 'INVALID_FORMAT'],
    ['-1', 'INVALID_FORMAT'],
    [' 2', 'INVALID_FORMAT'],
    ['2x', 'INVALID_FORMAT'],
    ['1e3', 'INVALID_FORMAT'],
    ['1000000.001', 'TOO_LARGE'],
    ['9999999999999', 'TOO_LARGE'],
  ])('rejects %j with %s', (input, code) => {
    expect(parseDecimalToMilli(input)).toMatchObject({ ok: false, error: { code } });
  });

  it('accepts the documented maximum', () => {
    expect(parseDecimalToMilli('1000000')).toEqual({ ok: true, value: MAX_PARSED_MILLI });
  });
});

describe('formatMilli and formatMultiplier', () => {
  it.each([
    [1000, '1'],
    [1500, '1.5'],
    [2000, '2'],
    [1250, '1.25'],
    [1001, '1.001'],
    [1, '0.001'],
    [0, '0'],
    [-1500, '-1.5'],
  ])('formatMilli(%i) is %j', (input, expected) => {
    expect(formatMilli(input)).toBe(expected);
  });

  it('round-trips with parseDecimalToMilli', () => {
    for (const milli of [1, 999, 1000, 1500, 2000, 12345]) {
      expect(parseDecimalToMilli(formatMilli(milli))).toEqual({ ok: true, value: milli });
    }
  });

  it('formats multipliers', () => {
    expect(formatMultiplier(2000)).toBe('2x');
    expect(formatMultiplier(1500)).toBe('1.5x');
  });

  it('rejects non-integers', () => {
    expect(() => formatMilli(1.5)).toThrow(RangeError);
  });
});
