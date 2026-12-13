import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import { dateFromDateString, dateStringFromDate } from '@/lib/date-string';

/**
 * Run the same assertions with the process forced into far-off time zones (Node applies a
 * changed `process.env.TZ` immediately). East of UTC, `toISOString()` would move local midnight
 * to the previous day; west of UTC, `new Date('2026-03-01')` (UTC midnight) is the previous
 * local day. The helpers must be immune to both.
 */
const ZONES = [
  {
    zone: 'Pacific/Auckland',
    // UTC+13 in January (NZDT).
    januaryOffsetMinutes: -780,
    // DST ends 2026-04-05, starts 2026-09-27.
    dstDays: ['2026-04-05', '2026-09-27'],
  },
  {
    zone: 'America/Los_Angeles',
    // UTC-8 in January (PST).
    januaryOffsetMinutes: 480,
    // DST starts 2026-03-08, ends 2026-11-01.
    dstDays: ['2026-03-08', '2026-11-01'],
  },
] as const;

const originalTz = process.env['TZ'];

for (const { zone, januaryOffsetMinutes, dstDays } of ZONES) {
  describe(`date-string in ${zone}`, () => {
    beforeAll(() => {
      process.env['TZ'] = zone;
    });
    afterAll(() => {
      if (originalTz === undefined) {
        delete process.env['TZ'];
      } else {
        process.env['TZ'] = originalTz;
      }
    });

    it('really runs in the forced time zone', () => {
      expect(new Date(2026, 0, 15).getTimezoneOffset()).toBe(januaryOffsetMinutes);
    });

    it.each(['2026-03-01', '2026-03-31', '2028-02-29', '2026-12-31', '2026-01-01', ...dstDays])(
      'round-trips %s unchanged',
      (value) => {
        const date = dateFromDateString(value);
        expect(date).not.toBeNull();
        expect(date === null ? null : dateStringFromDate(date)).toBe(value);
      },
    );

    it('builds local midnight of that calendar day', () => {
      const date = dateFromDateString('2026-03-01');
      expect([date?.getFullYear(), date?.getMonth(), date?.getDate(), date?.getHours()]).toEqual([
        2026, 2, 1, 0,
      ]);
    });

    it('reads a day the calendar produced (local midnight) back as the same string', () => {
      expect(dateStringFromDate(new Date(2026, 2, 31))).toBe('2026-03-31');
      expect(dateStringFromDate(new Date(2028, 1, 29, 23, 59))).toBe('2028-02-29');
    });

    it('rejects anything that is not a real YYYY-MM-DD date', () => {
      for (const value of ['', '2026-02-29', '2026-02-30', '2026-13-01', '2026-3-1', 'soon']) {
        expect(dateFromDateString(value)).toBeNull();
      }
      expect(dateFromDateString(null)).toBeNull();
      expect(dateFromDateString(undefined)).toBeNull();
    });

    it('keeps years below 100 exact (no 19xx mapping)', () => {
      expect(dateStringFromDate(dateFromDateString('0099-01-01') ?? new Date(Number.NaN))).toBe(
        '0099-01-01',
      );
    });
  });
}
