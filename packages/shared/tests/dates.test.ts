import { describe, expect, it } from 'vite-plus/test';
import { compareDateStrings, daysInMonth, isDateInRange, isValidDateString } from '../src/index.ts';

describe('isValidDateString', () => {
  it.each([
    '2028-02-29', // leap day
    '2000-02-29', // divisible by 400: leap
    '2026-01-01',
    '2026-01-31',
    '2026-02-28',
    '2026-03-01',
    '2026-03-31',
    '2026-04-30',
    '2026-12-31',
    '0001-01-01',
    '9999-12-31',
  ])('accepts %s', (value) => {
    expect(isValidDateString(value)).toBe(true);
  });

  it.each([
    '2026-02-29', // not a leap year
    '1900-02-29', // divisible by 100 but not 400: not leap
    '2026-02-30',
    '2026-04-31',
    '2026-06-31',
    '2026-09-31',
    '2026-11-31',
    '2026-01-32',
    '2026-13-01',
    '2026-00-10',
    '2026-01-00',
    '0000-01-01',
    '2026-3-1', // not zero padded
    '2026-03-1',
    '26-03-01',
    '2026/03/01',
    '20260301',
    '2026-03-01T00:00:00Z',
    ' 2026-03-01',
    '2026-03-01 ',
    '',
    'not a date',
    '+02026-03-01',
  ])('rejects %j', (value) => {
    expect(isValidDateString(value)).toBe(false);
  });
});

describe('daysInMonth', () => {
  it('knows month lengths and leap years', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((m) => daysInMonth(2026, m))).toEqual([
      31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31,
    ]);
    expect(daysInMonth(2028, 2)).toBe(29);
    expect(daysInMonth(2100, 2)).toBe(28);
    expect(daysInMonth(2400, 2)).toBe(29);
  });
});

describe('isDateInRange', () => {
  it('is inclusive at both ends', () => {
    expect(isDateInRange('2026-02-28', '2026-03-01', '2026-03-31')).toBe(false);
    expect(isDateInRange('2026-03-01', '2026-03-01', '2026-03-31')).toBe(true);
    expect(isDateInRange('2026-03-15', '2026-03-01', '2026-03-31')).toBe(true);
    expect(isDateInRange('2026-03-31', '2026-03-01', '2026-03-31')).toBe(true);
    expect(isDateInRange('2026-04-01', '2026-03-01', '2026-03-31')).toBe(false);
  });

  it('compares across years and months as strings correctly', () => {
    expect(isDateInRange('2027-01-01', '2026-12-01', '2027-01-31')).toBe(true);
    expect(isDateInRange('2026-10-01', '2026-09-01', '2026-09-30')).toBe(false);
  });
});

describe('compareDateStrings', () => {
  it('orders ISO dates', () => {
    expect(compareDateStrings('2026-03-01', '2026-03-02')).toBeLessThan(0);
    expect(compareDateStrings('2026-03-02', '2026-03-01')).toBeGreaterThan(0);
    expect(compareDateStrings('2026-03-01', '2026-03-01')).toBe(0);
    expect(['2026-10-01', '2026-02-15', '2025-12-31'].toSorted(compareDateStrings)).toEqual([
      '2025-12-31',
      '2026-02-15',
      '2026-10-01',
    ]);
  });
});
