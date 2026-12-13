import { computePointsBreakdown, parseSekToMinor, type PointsBreakdown } from '@aitdemo/shared';
import { toDisplayId } from '../../db/id-mapping.ts';
import type { AppDb, DbExecutor } from '../../db/types.ts';
import { fieldError } from '../../errors.ts';
import { listCampaignEntries } from '../campaigns/campaigns.repository.ts';
import { findMemberWithTier } from '../members/members.repository.ts';

/** A would-be transaction, with the member as its stored integer ID. */
export interface PointsInput {
  readonly memberId: number;
  /** `YYYY-MM-DD`, already validated by the request schema. */
  readonly transactionDate: string;
  /** Decimal SEK string such as `"99.99"`. */
  readonly amount: string;
}

export interface MemberPointsBreakdown {
  readonly memberId: number;
  /** The member's tier at calculation time (stored as the transaction snapshot). */
  readonly tierCode: string;
  /** Integer ID of the campaign that applied, or null (stored as the snapshot). */
  readonly campaignKey: number | null;
  /** The breakdown as the API returns it (display IDs). */
  readonly breakdown: PointsBreakdown;
}

/**
 * Calculates the points for a would-be transaction from the member's current tier and the active
 * campaigns. All point maths is `computePointsBreakdown` from `@aitdemo/shared`; nothing is
 * duplicated here. Reads only.
 *
 * Errors are 400s keyed by request field: an unknown member on `memberId`, an amount that does not
 * parse on `amount` (the request schema normally catches that first).
 */
export async function calculateBreakdown(
  db: DbExecutor,
  input: PointsInput,
): Promise<MemberPointsBreakdown> {
  const amount = parseSekToMinor(input.amount);
  if (!amount.ok) {
    throw fieldError('amount', amount.error.message);
  }
  const member = await findMemberWithTier(db, input.memberId);
  if (member === undefined) {
    throw fieldError('memberId', `Member ${toDisplayId('member', input.memberId)} does not exist`);
  }
  const entries = await listCampaignEntries(db, { activeOnly: true });
  const breakdown = computePointsBreakdown({
    tier: { code: member.tierCode, earnRateMilli: member.earnRateMilli },
    campaigns: entries.map((entry) => entry.campaign),
    date: input.transactionDate,
    amountMinor: amount.value,
  });
  const applied = entries.find((entry) => entry.campaign.id === breakdown.campaignId);
  return {
    memberId: member.memberId,
    tierCode: member.tierCode,
    campaignKey: applied === undefined ? null : applied.key,
    breakdown,
  };
}

export interface PointsService {
  /** `POST /points/preview`: the breakdown a transaction would get. Writes nothing. */
  preview(input: PointsInput): Promise<PointsBreakdown>;
}

export function createPointsService(db: AppDb): PointsService {
  return {
    async preview(input) {
      const result = await calculateBreakdown(db, input);
      return result.breakdown;
    },
  };
}
