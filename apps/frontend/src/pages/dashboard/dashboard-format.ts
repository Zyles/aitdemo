import { formatMilli, MILLI_PER_UNIT } from '@aitdemo/shared';

const averageFormat = new Intl.NumberFormat('en', { maximumFractionDigits: 1 });

/** The average points per transaction, at most one decimal: `159.4`, `100`, `1,234.5`. */
export function formatAverage(value: number): string {
  return averageFormat.format(value);
}

/** `Gold, 1.5 points per SEK`, `Silver, 1 point per SEK` (SPEC 14 member header). */
export function formatTierRate(tierName: string, earnRateMilli: number): string {
  const unit = earnRateMilli === MILLI_PER_UNIT ? 'point' : 'points';
  return `${tierName}, ${formatMilli(earnRateMilli)} ${unit} per SEK`;
}

/** `1 campaign transaction`, `3 campaign transactions`. */
export function countLabel(count: number, singular: string, plural: string): string {
  return `${String(count)} ${count === 1 ? singular : plural}`;
}
