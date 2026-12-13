import { DATE_STRING_PATTERN, isValidDateString } from '@aitdemo/shared';

/**
 * The ONLY place where `YYYY-MM-DD` date strings meet `Date` objects (SPEC section 16).
 *
 * Dates are calendar days, not instants. The calendar (react-day-picker) works with `Date`
 * objects in the browser's LOCAL time zone, so both directions use local parts only:
 * `new Date(year, monthIndex, day)` to build, `getFullYear` / `getMonth` / `getDate` to read.
 * Never `toISOString()` (UTC: shifts the day east of Greenwich), `Date.parse` / `new Date(str)`
 * of a bare date (parsed as UTC midnight: shifts the day west of Greenwich) or
 * `toLocaleDateString` (locale-dependent format).
 */

/** Local midnight of the calendar day `value`, or null when it is not a real `YYYY-MM-DD` date. */
export function dateFromDateString(value: string | null | undefined): Date | null {
  if (value === null || value === undefined || !isValidDateString(value)) {
    return null;
  }
  const match = DATE_STRING_PATTERN.exec(value);
  if (match === null) {
    return null;
  }
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  // `new Date(y, m, d)` maps years 0-99 to 1900-1999; pin the year exactly.
  date.setFullYear(Number(match[1]));
  return date;
}

/** The local calendar day of `date` as `YYYY-MM-DD`. */
export function dateStringFromDate(date: Date): string {
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}
