import { Type, type Static } from 'typebox';
import { messages } from '../messages.ts';
import { withRules } from '../schema-rules.ts';
import { campaignDtoSchema } from './campaigns.ts';
import {
  earnRateMilliSchema,
  memberIdSchema,
  nameSchema,
  nonNegativeIntSchema,
  nullable,
  tierCodeSchema,
} from './common.ts';
import { transactionDtoSchema } from './transactions.ts';

/** `GET /dashboard` scope: the whole shop for ADMIN, one member for MEMBER (SPEC section 14). */
export const DASHBOARD_SCOPES = ['ALL', 'MEMBER'] as const;
export const dashboardScopeSchema = Type.Enum(DASHBOARD_SCOPES, { type: 'string' });
export type DashboardScope = Static<typeof dashboardScopeSchema>;

/** Calendar month as `YYYY-MM`, taken from the date string (no `Date` objects). */
export const MONTH_STRING_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;
export const monthStringSchema = withRules(
  Type.String({
    pattern: MONTH_STRING_PATTERN.source,
    description: 'Calendar month, YYYY-MM',
    example: '2026-03',
  }),
  { keywords: { pattern: messages.month.format } },
);

/**
 * A non-negative integer count or sum (money in öre, points). `example` is the value the Swagger
 * UI shows; without it the UI shows the largest safe integer, 9007199254740991.
 */
const countSchema = (label: string, example: number) => nonNegativeIntSchema(label, { example });

/** MEMBER scope: the signed-in member and their tier's current rate. */
export const dashboardMemberSchema = Type.Object(
  {
    id: memberIdSchema,
    name: nameSchema('Name'),
    tierCode: tierCodeSchema,
    tierName: nameSchema('Tier name'),
    earnRateMilli: earnRateMilliSchema,
  },
  { additionalProperties: false },
);
export type DashboardMember = Static<typeof dashboardMemberSchema>;

export const dashboardKpisSchema = Type.Object(
  {
    transactionCount: countSchema('Transaction count', 12),
    totalAmountMinor: countSchema('Total amount', 123450),
    totalPoints: countSchema('Total points', 1840),
    /** `Math.round(totalPoints * 10 / transactionCount) / 10`, 0 without transactions. Display only. */
    averagePoints: Type.Number({ minimum: 0, example: 153.3 }),
    /** Transactions with a campaign applied. */
    campaignTransactionCount: countSchema('Campaign transaction count', 4),
    /** Sum of `points - points at multiplier 1000`, from each row's snapshot. Never negative. */
    campaignBonusPoints: countSchema('Campaign bonus points', 620),
    /** ALL scope: members in the shop. MEMBER scope: `null`. */
    memberCount: nullable(countSchema('Member count', 8)),
  },
  { additionalProperties: false },
);
export type DashboardKpis = Static<typeof dashboardKpisSchema>;

/** One month of the chart. Months without transactions between the first and last are zeros. */
export const dashboardMonthSchema = Type.Object(
  {
    month: monthStringSchema,
    transactionCount: countSchema('Transaction count', 12),
    amountMinor: countSchema('Amount', 45000),
    points: countSchema('Points', 690),
    bonusPoints: countSchema('Bonus points', 230),
  },
  { additionalProperties: false },
);
export type DashboardMonth = Static<typeof dashboardMonthSchema>;

/** Points per tier (by the tier snapshot on each transaction), in tier sort order. */
export const dashboardTierSchema = Type.Object(
  {
    tierCode: tierCodeSchema,
    tierName: nameSchema('Tier name'),
    transactionCount: countSchema('Transaction count', 12),
    points: countSchema('Points', 690),
  },
  { additionalProperties: false },
);
export type DashboardTier = Static<typeof dashboardTierSchema>;

/** ALL scope: top 5 members by points, ties by member ID. */
export const dashboardTopMemberSchema = Type.Object(
  {
    memberId: memberIdSchema,
    memberName: nameSchema('Member name'),
    tierName: nameSchema('Tier name'),
    transactionCount: countSchema('Transaction count', 12),
    points: countSchema('Points', 690),
  },
  { additionalProperties: false },
);
export type DashboardTopMember = Static<typeof dashboardTopMemberSchema>;

/** `GET /dashboard` response (SPEC section 14). Scoped by the session role only. */
export const dashboardDtoSchema = Type.Object(
  {
    scope: dashboardScopeSchema,
    /** MEMBER scope only; `null` for ALL. */
    member: nullable(dashboardMemberSchema),
    kpis: dashboardKpisSchema,
    /** Ascending by month, gaps filled with zeros. Empty when there are no transactions. */
    pointsByMonth: Type.Array(dashboardMonthSchema),
    /** Every tier in sort order (zeros allowed). MEMBER scope: only their tier. */
    pointsByTier: Type.Array(dashboardTierSchema),
    /** ALL scope: at most 5. MEMBER scope: empty. */
    topMembers: Type.Array(dashboardTopMemberSchema),
    /** The 5 newest transactions (date desc, ID desc). */
    recentTransactions: Type.Array(transactionDtoSchema),
    /** Active campaigns. MEMBER scope: only those that list their tier. */
    campaigns: Type.Array(campaignDtoSchema),
  },
  { additionalProperties: false },
);
export type DashboardDto = Static<typeof dashboardDtoSchema>;

/** How many rows `topMembers` and `recentTransactions` hold at most. */
export const DASHBOARD_TOP_MEMBERS_LIMIT = 5;
export const DASHBOARD_RECENT_TRANSACTIONS_LIMIT = 5;
