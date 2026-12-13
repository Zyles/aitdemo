import {
  type CampaignDto,
  type DashboardDto,
  dashboardDtoSchema,
  type TransactionDto,
} from '@aitdemo/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { TEST_SCRYPT_PARAMS } from '../src/auth/password.ts';
import { createAuthService } from '../src/modules/auth/auth.service.ts';
import {
  averagePoints,
  fillMonths,
  nextMonth,
} from '../src/modules/dashboard/dashboard.service.ts';
import { bonusPointsOf, kpiDeltaOf } from '../src/modules/dashboard/kpi.repository.ts';
import {
  API,
  createTestApp,
  fixedClock,
  jsonBody,
  loginCookie,
  parseBody,
  type TestContext,
  type TestUser,
} from './helpers.ts';

/** SPEC section 14: the dashboard endpoint and its oracle for the seeded database. */

const DASHBOARD = `${API}/dashboard`;

/** A seeded transaction as the API returns it. */
function tx(
  id: string,
  date: string,
  member: 'M-001' | 'M-002',
  amountMinor: number,
  points: number,
  campaign: boolean,
): TransactionDto {
  const gold = member === 'M-002';
  return {
    id,
    transactionDate: date,
    memberId: member,
    memberName: gold ? 'Erik Lindqvist' : 'Anna Svensson',
    tierCode: gold ? 'GOLD' : 'SILVER',
    tierName: gold ? 'Gold' : 'Silver',
    amountMinor,
    earnRateMilli: gold ? 1500 : 1000,
    campaignId: campaign ? 'C-001' : null,
    campaignName: campaign ? 'Gold double points, March 2026' : null,
    multiplierMilli: campaign ? 2000 : 1000,
    points,
    createdAt: fixedClock().toISOString(),
  };
}

const TX_001 = tx('TX-001', '2026-02-15', 'M-001', 10000, 100, false);
const TX_002 = tx('TX-002', '2026-02-15', 'M-002', 10000, 150, false);
const TX_003 = tx('TX-003', '2026-02-15', 'M-002', 9900, 148, false);
const TX_004 = tx('TX-004', '2026-03-10', 'M-002', 9999, 299, true);
const TX_005 = tx('TX-005', '2026-03-10', 'M-001', 10000, 100, false);

const GOLD_CAMPAIGN: CampaignDto = {
  id: 'C-001',
  name: 'Gold double points, March 2026',
  startDate: '2026-03-01',
  endDate: '2026-03-31',
  multiplierMilli: 2000,
  tierCodes: ['GOLD'],
  active: true,
};

const ORACLE_ALL: DashboardDto = {
  scope: 'ALL',
  member: null,
  kpis: {
    transactionCount: 5,
    totalAmountMinor: 49899,
    totalPoints: 797,
    averagePoints: 159.4,
    campaignTransactionCount: 1,
    campaignBonusPoints: 150,
    memberCount: 2,
  },
  pointsByMonth: [
    { month: '2026-02', transactionCount: 3, amountMinor: 29900, points: 398, bonusPoints: 0 },
    { month: '2026-03', transactionCount: 2, amountMinor: 19999, points: 399, bonusPoints: 150 },
  ],
  pointsByTier: [
    { tierCode: 'SILVER', tierName: 'Silver', transactionCount: 2, points: 200 },
    { tierCode: 'GOLD', tierName: 'Gold', transactionCount: 3, points: 597 },
  ],
  topMembers: [
    {
      memberId: 'M-002',
      memberName: 'Erik Lindqvist',
      tierName: 'Gold',
      transactionCount: 3,
      points: 597,
    },
    {
      memberId: 'M-001',
      memberName: 'Anna Svensson',
      tierName: 'Silver',
      transactionCount: 2,
      points: 200,
    },
  ],
  recentTransactions: [TX_005, TX_004, TX_003, TX_002, TX_001],
  campaigns: [GOLD_CAMPAIGN],
};

const ORACLE_ANNA: DashboardDto = {
  scope: 'MEMBER',
  member: {
    id: 'M-001',
    name: 'Anna Svensson',
    tierCode: 'SILVER',
    tierName: 'Silver',
    earnRateMilli: 1000,
  },
  kpis: {
    transactionCount: 2,
    totalAmountMinor: 20000,
    totalPoints: 200,
    averagePoints: 100,
    campaignTransactionCount: 0,
    campaignBonusPoints: 0,
    memberCount: null,
  },
  pointsByMonth: [
    { month: '2026-02', transactionCount: 1, amountMinor: 10000, points: 100, bonusPoints: 0 },
    { month: '2026-03', transactionCount: 1, amountMinor: 10000, points: 100, bonusPoints: 0 },
  ],
  pointsByTier: [{ tierCode: 'SILVER', tierName: 'Silver', transactionCount: 2, points: 200 }],
  topMembers: [],
  recentTransactions: [TX_005, TX_001],
  campaigns: [],
};

const ORACLE_ERIK: DashboardDto = {
  scope: 'MEMBER',
  member: {
    id: 'M-002',
    name: 'Erik Lindqvist',
    tierCode: 'GOLD',
    tierName: 'Gold',
    earnRateMilli: 1500,
  },
  kpis: {
    transactionCount: 3,
    totalAmountMinor: 29899,
    totalPoints: 597,
    averagePoints: 199,
    campaignTransactionCount: 1,
    campaignBonusPoints: 150,
    memberCount: null,
  },
  pointsByMonth: [
    { month: '2026-02', transactionCount: 2, amountMinor: 19900, points: 298, bonusPoints: 0 },
    { month: '2026-03', transactionCount: 1, amountMinor: 9999, points: 299, bonusPoints: 150 },
  ],
  pointsByTier: [{ tierCode: 'GOLD', tierName: 'Gold', transactionCount: 3, points: 597 }],
  topMembers: [],
  recentTransactions: [TX_004, TX_003, TX_002],
  campaigns: [GOLD_CAMPAIGN],
};

const EMPTY: DashboardDto = {
  scope: 'ALL',
  member: null,
  kpis: {
    transactionCount: 0,
    totalAmountMinor: 0,
    totalPoints: 0,
    averagePoints: 0,
    campaignTransactionCount: 0,
    campaignBonusPoints: 0,
    memberCount: 0,
  },
  pointsByMonth: [],
  pointsByTier: [],
  topMembers: [],
  recentTransactions: [],
  campaigns: [],
};

describe('GET /dashboard', () => {
  let ctx: TestContext;

  beforeEach(async () => {
    ctx = await createTestApp();
  });

  afterEach(async () => {
    await ctx.close();
  });

  async function dashboard(as: TestUser, query = ''): Promise<DashboardDto> {
    const response = await ctx.inject({ method: 'GET', url: `${DASHBOARD}${query}`, as });
    expect(response.statusCode).toBe(200);
    return parseBody(dashboardDtoSchema, response);
  }

  async function register(id: string, transactionDate: string, memberId: string, amount: string) {
    const response = await ctx.inject({
      method: 'POST',
      url: `${API}/transactions`,
      payload: { id, transactionDate, memberId, amount },
    });
    expect(response.statusCode).toBe(201);
  }

  it('matches the SPEC oracle for the admin (ALL scope)', async () => {
    expect(await dashboard('admin')).toEqual(ORACLE_ALL);
  });

  it('matches the SPEC oracle for Anna and for Erik (MEMBER scope)', async () => {
    expect(await dashboard('anna')).toEqual(ORACLE_ANNA);
    expect(await dashboard('erik')).toEqual(ORACLE_ERIK);
  });

  it('ignores query parameters: a member cannot widen or change the scope', async () => {
    expect(await dashboard('anna', '?memberId=M-002')).toEqual(ORACLE_ANNA);
    expect(await dashboard('anna', '?scope=ALL')).toEqual(ORACLE_ANNA);
    expect(await dashboard('admin', '?memberId=M-001')).toEqual(ORACLE_ALL);
  });

  it('answers 401 without a session', async () => {
    const response = await ctx.inject({ method: 'GET', url: DASHBOARD, as: null });
    expect(response.statusCode).toBe(401);
    expect(jsonBody(response)).toEqual({
      error: { code: 'UNAUTHENTICATED', message: 'Sign in to continue' },
    });
  });

  it('fills months without transactions with zeros, across a year boundary', async () => {
    await register('TX-006', '2025-11-20', 'M-001', '50.00');
    await register('TX-007', '2026-06-01', 'M-001', '10.00');
    const anna = await dashboard('anna');
    expect(anna.pointsByMonth.map((m) => [m.month, m.transactionCount, m.points])).toEqual([
      ['2025-11', 1, 50],
      ['2025-12', 0, 0],
      ['2026-01', 0, 0],
      ['2026-02', 1, 100],
      ['2026-03', 1, 100],
      ['2026-04', 0, 0],
      ['2026-05', 0, 0],
      ['2026-06', 1, 10],
    ]);
    const all = await dashboard('admin');
    expect(all.pointsByMonth.map((m) => m.month)).toEqual(anna.pointsByMonth.map((m) => m.month));
    expect(all.pointsByMonth.find((m) => m.month === '2025-12')).toEqual({
      month: '2025-12',
      transactionCount: 0,
      amountMinor: 0,
      points: 0,
      bonusPoints: 0,
    });
    expect(all.recentTransactions.map((t) => t.id)).toEqual([
      'TX-007',
      'TX-005',
      'TX-004',
      'TX-003',
      'TX-002',
    ]);
  });

  it('keeps the bonus of existing rows when the campaign multiplier changes', async () => {
    const response = await ctx.inject({
      method: 'PATCH',
      url: `${API}/campaigns/C-001`,
      payload: { multiplierMilli: 3000 },
    });
    expect(response.statusCode).toBe(200);
    const after = await dashboard('admin');
    expect(after.kpis).toEqual(ORACLE_ALL.kpis);
    expect(after.pointsByMonth).toEqual(ORACLE_ALL.pointsByMonth);

    // A new March Gold purchase earns at the new multiplier: 100 SEK * 1.5 * 3 = 450, bonus 300.
    await register('TX-006', '2026-03-20', 'M-002', '100.00');
    const erik = await dashboard('erik');
    expect(erik.kpis.campaignBonusPoints).toBe(150 + 300);
    expect(erik.kpis.campaignTransactionCount).toBe(2);
    expect(erik.kpis.totalPoints).toBe(597 + 450);
  });

  it('keeps tier history under the tier snapshot when a member changes tier', async () => {
    const moved = await ctx.inject({
      method: 'PATCH',
      url: `${API}/members/M-001`,
      payload: { tierCode: 'GOLD' },
    });
    expect(moved.statusCode).toBe(200);
    const anna = await dashboard('anna');
    expect(anna.member).toEqual({
      id: 'M-001',
      name: 'Anna Svensson',
      tierCode: 'GOLD',
      tierName: 'Gold',
      earnRateMilli: 1500,
    });
    // Their current tier, plus the tier their history was registered under.
    expect(anna.pointsByTier).toEqual([
      { tierCode: 'SILVER', tierName: 'Silver', transactionCount: 2, points: 200 },
      { tierCode: 'GOLD', tierName: 'Gold', transactionCount: 0, points: 0 },
    ]);
    expect(anna.campaigns.map((c) => c.id)).toEqual(['C-001']);
    const all = await dashboard('admin');
    expect(all.pointsByTier).toEqual(ORACLE_ALL.pointsByTier);
    expect(all.topMembers.map((m) => [m.memberId, m.tierName])).toEqual([
      ['M-002', 'Gold'],
      ['M-001', 'Gold'],
    ]);
  });

  it('gives a member with no transactions zeros and their tier', async () => {
    const created = await ctx.inject({
      method: 'POST',
      url: `${API}/members`,
      payload: { name: 'Nils Berg', tierCode: 'GOLD' },
    });
    expect(created.statusCode).toBe(201);
    await createAuthService(ctx.db, { passwordParams: TEST_SCRYPT_PARAMS }).createUser({
      username: 'nils',
      displayName: 'Nils Berg',
      password: 'nils1234',
      role: 'MEMBER',
      memberId: 3,
    });
    const cookie = await loginCookie(ctx.app, 'nils', 'nils1234');
    const response = await ctx.app.inject({ method: 'GET', url: DASHBOARD, headers: { cookie } });
    expect(parseBody(dashboardDtoSchema, response)).toEqual({
      scope: 'MEMBER',
      member: {
        id: 'M-003',
        name: 'Nils Berg',
        tierCode: 'GOLD',
        tierName: 'Gold',
        earnRateMilli: 1500,
      },
      kpis: {
        transactionCount: 0,
        totalAmountMinor: 0,
        totalPoints: 0,
        averagePoints: 0,
        campaignTransactionCount: 0,
        campaignBonusPoints: 0,
        memberCount: null,
      },
      pointsByMonth: [],
      pointsByTier: [{ tierCode: 'GOLD', tierName: 'Gold', transactionCount: 0, points: 0 }],
      topMembers: [],
      recentTransactions: [],
      campaigns: [GOLD_CAMPAIGN],
    });
    expect((await dashboard('admin')).kpis.memberCount).toBe(3);
  });

  it('lists the top 5 members by points, ties by member ID', async () => {
    for (const name of ['C', 'D', 'E', 'F', 'G']) {
      // Sequential: member IDs follow creation order.
      // oxlint-disable-next-line no-await-in-loop
      const response = await ctx.inject({
        method: 'POST',
        url: `${API}/members`,
        payload: { name: `Member ${name}`, tierCode: 'SILVER' },
      });
      expect(response.statusCode).toBe(201);
    }
    // M-007 first, so ties are not simply in registration order.
    await register('TX-006', '2026-04-01', 'M-007', '100.00');
    await register('TX-007', '2026-04-01', 'M-004', '100.00');
    await register('TX-008', '2026-04-01', 'M-003', '100.00');
    await register('TX-009', '2026-04-01', 'M-005', '100.00');
    const all = await dashboard('admin');
    expect(all.topMembers.map((m) => [m.memberId, m.points])).toEqual([
      ['M-002', 597],
      ['M-001', 200],
      ['M-003', 100],
      ['M-004', 100],
      ['M-005', 100],
    ]);
    expect(all.kpis.memberCount).toBe(7);
  });
});

describe('GET /dashboard on an empty shop', () => {
  it('returns zeros and empty arrays', async () => {
    const ctx = await createTestApp({ seed: false });
    try {
      const response = await ctx.inject({ method: 'GET', url: DASHBOARD });
      expect(response.statusCode).toBe(200);
      expect(parseBody(dashboardDtoSchema, response)).toEqual(EMPTY);
    } finally {
      await ctx.close();
    }
  });
});

describe('dashboard helpers', () => {
  it('nextMonth rolls December over into January', () => {
    expect(nextMonth('2026-01')).toBe('2026-02');
    expect(nextMonth('2026-09')).toBe('2026-10');
    expect(nextMonth('2026-12')).toBe('2027-01');
    expect(nextMonth('0999-12')).toBe('1000-01');
  });

  it('fillMonths returns nothing for no rows and one row for one month', () => {
    expect(fillMonths([])).toEqual([]);
    const row = {
      month: '2026-05',
      transaction_count: 1,
      amount_minor: 100,
      points: 1,
      bonus_points: 0,
      campaign_transaction_count: 0,
    };
    expect(fillMonths([row])).toEqual([
      { month: '2026-05', transactionCount: 1, amountMinor: 100, points: 1, bonusPoints: 0 },
    ]);
  });

  it('averagePoints has one decimal and is 0 without transactions', () => {
    expect(averagePoints(0, 0)).toBe(0);
    expect(averagePoints(797, 5)).toBe(159.4);
    expect(averagePoints(597, 3)).toBe(199);
    expect(averagePoints(1, 3)).toBe(0.3);
    expect(averagePoints(2, 3)).toBe(0.7);
  });

  it('the bonus is the points above the base rate and never negative', () => {
    // TX-004: 99.99 SEK at Gold (1.5) with x2 = 299 points; 149 at the base multiplier.
    expect(bonusPointsOf({ amountMinor: 9999, earnRateMilli: 1500, points: 299 })).toBe(150);
    expect(bonusPointsOf({ amountMinor: 9999, earnRateMilli: 1500, points: 149 })).toBe(0);
    // A multiplier below 1 (or any snapshot below the base) clamps to 0.
    expect(bonusPointsOf({ amountMinor: 10000, earnRateMilli: 1000, points: 50 })).toBe(0);
    expect(
      kpiDeltaOf({
        memberId: 1,
        transactionDate: '2026-03-10',
        tierCode: 'GOLD',
        amountMinor: 9999,
        earnRateMilli: 1500,
        campaignId: 1,
        points: 299,
      }),
    ).toEqual({
      transaction_count: 1,
      amount_minor: 9999,
      points: 299,
      bonus_points: 150,
      campaign_transaction_count: 1,
    });
  });
});
