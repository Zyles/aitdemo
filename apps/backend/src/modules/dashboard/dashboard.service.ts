import {
  DASHBOARD_RECENT_TRANSACTIONS_LIMIT,
  DASHBOARD_TOP_MEMBERS_LIMIT,
  type DashboardDto,
  type DashboardKpis,
  type DashboardMonth,
  type DashboardTier,
  type Tier,
} from '@aitdemo/shared';
import type { DataScope } from '../../auth/scope.ts';
import { toDisplayId } from '../../db/id-mapping.ts';
import type { AppDb, KpiTotals } from '../../db/types.ts';
import { notFound } from '../../errors.ts';
import { listCampaigns } from '../campaigns/campaigns.repository.ts';
import { campaignVisibility } from '../campaigns/campaigns.service.ts';
import { findMember } from '../members/members.repository.ts';
import { listTiers } from '../tiers/tiers.repository.ts';
import { listTransactions } from '../transactions/transactions.repository.ts';
import {
  type MonthTotals,
  readMemberMonths,
  readMemberTiers,
  readMemberTotals,
  readShopMonths,
  readShopTiers,
  readShopTotals,
  readTopMembers,
  type TierTotals,
} from './kpi.repository.ts';

/** `Math.round(totalPoints * 10 / count) / 10`, 0 without transactions. Display only. */
export function averagePoints(totalPoints: number, count: number): number {
  return count === 0 ? 0 : Math.round((totalPoints * 10) / count) / 10;
}

function toKpis(totals: KpiTotals, memberCount: number | null): DashboardKpis {
  return {
    transactionCount: totals.transaction_count,
    totalAmountMinor: totals.amount_minor,
    totalPoints: totals.points,
    averagePoints: averagePoints(totals.points, totals.transaction_count),
    campaignTransactionCount: totals.campaign_transaction_count,
    campaignBonusPoints: totals.bonus_points,
    memberCount,
  };
}

/** The month after `YYYY-MM`, by string arithmetic (no `Date`). */
export function nextMonth(month: string): string {
  const year = Number(month.slice(0, 4));
  const monthNumber = Number(month.slice(5, 7));
  return monthNumber === 12
    ? `${String(year + 1).padStart(4, '0')}-01`
    : `${String(year).padStart(4, '0')}-${String(monthNumber + 1).padStart(2, '0')}`;
}

/**
 * Months ascending from the first to the last month with activity; months in between without
 * activity get zeros. The zeros are made here, never stored.
 */
export function fillMonths(rows: readonly MonthTotals[]): DashboardMonth[] {
  const first = rows[0];
  const last = rows.at(-1);
  if (first === undefined || last === undefined) {
    return [];
  }
  const byMonth = new Map(rows.map((row) => [row.month, row]));
  const result: DashboardMonth[] = [];
  for (let month = first.month; month <= last.month; month = nextMonth(month)) {
    const row = byMonth.get(month);
    result.push({
      month,
      transactionCount: row?.transaction_count ?? 0,
      amountMinor: row?.amount_minor ?? 0,
      points: row?.points ?? 0,
      bonusPoints: row?.bonus_points ?? 0,
    });
  }
  return result;
}

/** One row per tier in `tiers`, in sort order (zeros allowed). */
function tierRows(tiers: readonly Tier[], totals: readonly TierTotals[]): DashboardTier[] {
  const byTier = new Map(totals.map((row) => [row.tier_code, row]));
  return tiers.map((tier) => ({
    tierCode: tier.code,
    tierName: tier.name,
    transactionCount: byTier.get(tier.code)?.transaction_count ?? 0,
    points: byTier.get(tier.code)?.points ?? 0,
  }));
}

export interface DashboardService {
  /** `GET /dashboard`: scoped by the caller's role, never by a request parameter. */
  get(scope: DataScope): Promise<DashboardDto>;
}

/**
 * Builds the dashboard from the KPI aggregate tables (SPEC section 14). The only reads of
 * `transactions` are the two `LIMIT 5` index lookups for `recentTransactions`; `memberCount`
 * counts the small `members` table. Cost does not grow with the number of transactions.
 */
export function createDashboardService(db: AppDb): DashboardService {
  async function shopDashboard(): Promise<DashboardDto> {
    const [totals, months, tierTotals, tiers, top, memberCount, recent, campaigns] =
      await Promise.all([
        readShopTotals(db),
        readShopMonths(db),
        readShopTiers(db),
        listTiers(db),
        readTopMembers(db, DASHBOARD_TOP_MEMBERS_LIMIT),
        db
          .selectFrom('members')
          .select((eb) => eb.fn.countAll<number>().as('count'))
          .executeTakeFirstOrThrow(),
        listTransactions(db, { limit: DASHBOARD_RECENT_TRANSACTIONS_LIMIT }),
        listCampaigns(db, { activeOnly: true }),
      ]);
    return {
      scope: 'ALL',
      member: null,
      kpis: toKpis(totals, memberCount.count),
      pointsByMonth: fillMonths(months),
      pointsByTier: tierRows(tiers, tierTotals),
      topMembers: top.map((row) => ({
        memberId: toDisplayId('member', row.member_id),
        memberName: row.member_name,
        tierName: row.tier_name,
        transactionCount: row.transaction_count,
        points: row.points,
      })),
      recentTransactions: recent,
      campaigns,
    };
  }

  async function memberDashboard(memberId: number, scope: DataScope): Promise<DashboardDto> {
    const member = await findMember(db, memberId);
    if (member === undefined) {
      throw notFound(`Member ${toDisplayId('member', memberId)} was not found`);
    }
    const [totals, months, tierTotals, tiers, recent, campaigns, visible] = await Promise.all([
      readMemberTotals(db, memberId),
      readMemberMonths(db, memberId),
      readMemberTiers(db, memberId),
      listTiers(db),
      listTransactions(db, { memberId, limit: DASHBOARD_RECENT_TRANSACTIONS_LIMIT }),
      listCampaigns(db, { activeOnly: true }),
      campaignVisibility(db, scope),
    ]);
    const tier = tiers.find((t) => t.code === member.tierCode);
    // Their current tier, plus any tier their history was registered under (tier snapshots).
    const shownTiers = tiers.filter(
      (t) => t.code === member.tierCode || tierTotals.some((row) => row.tier_code === t.code),
    );
    return {
      scope: 'MEMBER',
      member: {
        id: member.id,
        name: member.name,
        tierCode: member.tierCode,
        tierName: member.tierName,
        earnRateMilli: tier?.earnRateMilli ?? 0,
      },
      kpis: toKpis(totals, null),
      pointsByMonth: fillMonths(months),
      pointsByTier: tierRows(shownTiers, tierTotals),
      topMembers: [],
      recentTransactions: recent,
      campaigns: campaigns.filter(visible),
    };
  }

  return {
    get(scope) {
      return scope.kind === 'ALL' ? shopDashboard() : memberDashboard(scope.memberId, scope);
    },
  };
}
