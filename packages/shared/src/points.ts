import { BASE_MULTIPLIER_MILLI, POINTS_DIVISOR } from './constants.ts';
import { isDateInRange, isValidDateString } from './dates.ts';
import { compareIds } from './ids.ts';
import type { Campaign } from './schemas/campaigns.ts';
import type { PointsBreakdown } from './schemas/points.ts';
import type { Tier } from './schemas/tiers.ts';

export interface CalculatePointsInput {
  /** Amount in öre (SEK 99.99 is 9999). */
  readonly amountMinor: number;
  /** Tier earn rate in thousandths of a point per SEK (1.5 pts/SEK is 1500). */
  readonly earnRateMilli: number;
  /** Campaign multiplier in thousandths (2x is 2000, 1000 when no campaign applies). */
  readonly multiplierMilli: number;
}

const POINTS_DIVISOR_BIG = BigInt(POINTS_DIVISOR);

function assertNonNegativeSafeInteger(value: number, name: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${name} must be a non-negative safe integer, got ${String(value)}`);
  }
}

/**
 * `points = floor(amountMinor * earnRateMilli * multiplierMilli / (100 * 1000 * 1000))`.
 *
 * Exact BigInt maths, floored once after the multiplier. Throws `RangeError` for negative,
 * fractional or unsafe inputs, and when the result would exceed `Number.MAX_SAFE_INTEGER`.
 */
export function calculatePoints(input: CalculatePointsInput): number {
  assertNonNegativeSafeInteger(input.amountMinor, 'amountMinor');
  assertNonNegativeSafeInteger(input.earnRateMilli, 'earnRateMilli');
  assertNonNegativeSafeInteger(input.multiplierMilli, 'multiplierMilli');
  const product =
    BigInt(input.amountMinor) * BigInt(input.earnRateMilli) * BigInt(input.multiplierMilli);
  // BigInt division truncates toward zero, which is floor for non-negative operands.
  const points = product / POINTS_DIVISOR_BIG;
  if (points > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new RangeError('Points result exceeds Number.MAX_SAFE_INTEGER');
  }
  return Number(points);
}

/** The campaign fields the points rules need. `Campaign` and `SeedCampaign` objects satisfy it. */
export interface CampaignRule {
  readonly id: Campaign['id'];
  readonly name: Campaign['name'];
  readonly startDate: Campaign['startDate'];
  readonly endDate: Campaign['endDate'];
  readonly multiplierMilli: Campaign['multiplierMilli'];
  /**
   * Tier codes the campaign applies to. Always listed explicitly; an empty list (which the
   * schemas and the database refuse) matches no tier.
   */
  readonly tierCodes: readonly string[];
  /** Campaigns with `active: false` never apply. Omitted means active. */
  readonly active?: boolean;
}

export interface FindApplicableCampaignInput<C extends CampaignRule> {
  readonly campaigns: readonly C[];
  readonly tierCode: string;
  /** Transaction date, `YYYY-MM-DD`. */
  readonly date: string;
}

/** True when `campaign` applies to a transaction of `tierCode` on `date` (both ends inclusive). */
export function campaignApplies(campaign: CampaignRule, tierCode: string, date: string): boolean {
  if (campaign.active === false) {
    return false;
  }
  // An empty list matches nothing (defensive: it cannot be stored).
  if (!campaign.tierCodes.includes(tierCode)) {
    return false;
  }
  return isDateInRange(date, campaign.startDate, campaign.endDate);
}

/**
 * Picks the campaign that applies to a transaction, or `null`.
 * A campaign matches when it is active, explicitly lists the tier (an empty list matches no tier)
 * and `startDate <= date <= endDate`. When several match, the highest multiplier wins; ties go
 * to the lowest campaign ID (`C-002` before `C-010`). Campaigns never stack.
 */
export function findApplicableCampaign<C extends CampaignRule>(
  input: FindApplicableCampaignInput<C>,
): C | null {
  let best: C | null = null;
  for (const campaign of input.campaigns) {
    if (!campaignApplies(campaign, input.tierCode, input.date)) {
      continue;
    }
    if (
      best === null ||
      campaign.multiplierMilli > best.multiplierMilli ||
      (campaign.multiplierMilli === best.multiplierMilli && compareIds(campaign.id, best.id) < 0)
    ) {
      best = campaign;
    }
  }
  return best;
}

export interface ComputePointsBreakdownInput<C extends CampaignRule> {
  /** The member's current tier. Only `code` and `earnRateMilli` are used. */
  readonly tier: Pick<Tier, 'code' | 'earnRateMilli'>;
  /** Candidate campaigns. Inactive ones and other tiers' campaigns are ignored. */
  readonly campaigns: readonly C[];
  /** Transaction date, `YYYY-MM-DD`. */
  readonly date: string;
  /** Amount in öre. */
  readonly amountMinor: number;
}

/**
 * The single entry point for points: picks the campaign, then calculates the points.
 * Used by the backend service (stored as the snapshot) and by the frontend preview.
 * Throws `RangeError` for an invalid date or invalid integer inputs.
 */
export function computePointsBreakdown<C extends CampaignRule>(
  input: ComputePointsBreakdownInput<C>,
): PointsBreakdown {
  if (!isValidDateString(input.date)) {
    throw new RangeError(`date must be a valid YYYY-MM-DD date, got "${input.date}"`);
  }
  const campaign = findApplicableCampaign({
    campaigns: input.campaigns,
    tierCode: input.tier.code,
    date: input.date,
  });
  const multiplierMilli = campaign === null ? BASE_MULTIPLIER_MILLI : campaign.multiplierMilli;
  const points = calculatePoints({
    amountMinor: input.amountMinor,
    earnRateMilli: input.tier.earnRateMilli,
    multiplierMilli,
  });
  return {
    amountMinor: input.amountMinor,
    earnRateMilli: input.tier.earnRateMilli,
    campaignId: campaign === null ? null : campaign.id,
    campaignName: campaign === null ? null : campaign.name,
    multiplierMilli,
    points,
  };
}
