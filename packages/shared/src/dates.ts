/**
 * Calendar dates are plain `YYYY-MM-DD` strings end to end (SPEC section 4). No `Date` objects,
 * no time zones. ISO date strings compare correctly with `<` / `>` / `===`.
 */

/** Strict shape check: four-digit year, two-digit month and day. */
export const DATE_STRING_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/** Number of days in `month` (1-12) of `year`. */
export function daysInMonth(year: number, month: number): number {
  switch (month) {
    case 2:
      return isLeapYear(year) ? 29 : 28;
    case 4:
    case 6:
    case 9:
    case 11:
      return 30;
    default:
      return 31;
  }
}

/**
 * True when `value` is a real calendar date written as `YYYY-MM-DD`.
 * `2028-02-29` is valid, `2026-02-29`, `2026-02-30`, `2026-13-01` and `2026-3-1` are not.
 */
export function isValidDateString(value: string): boolean {
  const match = DATE_STRING_PATTERN.exec(value);
  if (match === null) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1 || month < 1 || month > 12 || day < 1) {
    return false;
  }
  return day <= daysInMonth(year, month);
}

/** Inclusive range check on ISO date strings: `start <= date <= end`. */
export function isDateInRange(date: string, startDate: string, endDate: string): boolean {
  return startDate <= date && date <= endDate;
}

/** Orders two ISO date strings: negative when `a` is earlier, 0 when equal, positive when later. */
export function compareDateStrings(a: string, b: string): number {
  if (a === b) {
    return 0;
  }
  return a < b ? -1 : 1;
}
