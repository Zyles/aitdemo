import { calculatePoints, type DashboardDto, dashboardDtoSchema, parse } from '@aitdemo/shared';
import SqliteDatabase from 'better-sqlite3';
import { CompiledQuery, Kysely, SqliteDialect, sql } from 'kysely';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { Type } from 'typebox';
import { ALL_DATA, type DataScope } from '../src/auth/scope.ts';
import { migrateToLatest } from '../src/db/migrations.ts';
import type { AppDb, Database } from '../src/db/types.ts';
import { seedDemoData } from '../src/demo-seed.ts';
import { TEST_SCRYPT_PARAMS } from '../src/auth/password.ts';
import { createCampaignsService } from '../src/modules/campaigns/campaigns.service.ts';
import { createDashboardService } from '../src/modules/dashboard/dashboard.service.ts';
import {
  checkKpiConsistency,
  rebuildKpis,
  readMemberMonthsQuery,
  readMemberTiersQuery,
  readMemberTotalsQuery,
  readShopMonthsQuery,
  readShopTiersQuery,
  readShopTotalsQuery,
  readTopMembersQuery,
} from '../src/modules/dashboard/kpi.repository.ts';
import { createMembersService } from '../src/modules/members/members.service.ts';
import { insertTiers } from '../src/modules/tiers/tiers.repository.ts';
import { createTransactionsService } from '../src/modules/transactions/transactions.service.ts';
import { API, createTestApp, createTestDb, fixedClock, parseBody } from './helpers.ts';

/** SPEC section 14, "Aggregate tables": the KPI tables always equal a GROUP BY over transactions. */

async function seededDb(): Promise<AppDb> {
  const db = await createTestDb();
  await seedDemoData(db, { now: fixedClock, passwordParams: TEST_SCRYPT_PARAMS });
  return db;
}

/** The three aggregate tables, in key order. */
async function snapshot(db: AppDb) {
  return {
    monthTier: await db
      .selectFrom('kpi_month_tier')
      .selectAll()
      .orderBy('month')
      .orderBy('tier_code')
      .execute(),
    memberMonth: await db
      .selectFrom('kpi_member_month')
      .selectAll()
      .orderBy('member_id')
      .orderBy('month')
      .orderBy('tier_code')
      .execute(),
    memberTotal: await db.selectFrom('kpi_member_total').selectAll().orderBy('member_id').execute(),
  };
}

async function expectConsistent(db: AppDb): Promise<void> {
  const check = await checkKpiConsistency(db);
  expect(check.differences).toEqual([]);
  expect(check.consistent).toBe(true);
}

/** Deterministic PRNG (mulberry32), so a failure can be reproduced from the seed. */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d_2b_79_f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function pad(value: number, width: number): string {
  return String(value).padStart(width, '0');
}

/** `12345 -> "123.45"`. */
function sekText(amountMinor: number): string {
  return `${String(Math.floor(amountMinor / 100))}.${pad(amountMinor % 100, 2)}`;
}

function total(rows: readonly { transaction_count: number }[]): number {
  return rows.reduce((count, row) => count + row.transaction_count, 0);
}

describe('incremental maintenance', () => {
  let db: AppDb;

  beforeEach(async () => {
    db = await seededDb();
  });

  afterEach(async () => {
    await db.destroy();
  });

  it('holds the seeded totals after the seed', async () => {
    await expectConsistent(db);
    const { memberTotal, monthTier } = await snapshot(db);
    expect(memberTotal).toEqual([
      {
        member_id: 1,
        transaction_count: 2,
        amount_minor: 20000,
        points: 200,
        bonus_points: 0,
        campaign_transaction_count: 0,
      },
      {
        member_id: 2,
        transaction_count: 3,
        amount_minor: 29899,
        points: 597,
        bonus_points: 150,
        campaign_transaction_count: 1,
      },
    ]);
    expect(monthTier.map((row) => [row.month, row.tier_code, row.transaction_count])).toEqual([
      ['2026-02', 'GOLD', 2],
      ['2026-02', 'SILVER', 1],
      ['2026-03', 'GOLD', 1],
      ['2026-03', 'SILVER', 1],
    ]);
  });

  it('equals a GROUP BY over transactions after 200 random registrations', async () => {
    const random = mulberry32(20_261_206);
    const pick = <T>(items: readonly T[]): T => {
      const item = items[Math.floor(random() * items.length)];
      if (item === undefined) {
        throw new Error('empty list');
      }
      return item;
    };
    await insertTiers(db, [{ code: 'BRONZE', name: 'Bronze', earnRateMilli: 500, sortOrder: 0 }]);
    const members = createMembersService(db, { now: fixedClock });
    const campaigns = createCampaignsService(db);
    const transactions = createTransactionsService(db, { now: fixedClock });
    const tierCodes = ['BRONZE', 'SILVER', 'GOLD'] as const;
    for (let i = 0; i < 6; i += 1) {
      // Sequential: member IDs follow creation order.
      // oxlint-disable-next-line no-await-in-loop
      await members.create({ name: `Random member ${String(i)}`, tierCode: pick(tierCodes) });
    }
    await campaigns.create({
      name: 'Summer',
      startDate: '2025-06-01',
      endDate: '2025-08-31',
      multiplierMilli: 1500,
      tierCodes: ['SILVER', 'BRONZE'],
    });
    await campaigns.create({
      name: 'Gold December',
      startDate: '2025-12-01',
      endDate: '2025-12-31',
      multiplierMilli: 3000,
      tierCodes: ['GOLD'],
    });
    await campaigns.create({
      name: 'Paused',
      startDate: '2026-05-01',
      endDate: '2026-05-31',
      multiplierMilli: 2000,
      tierCodes: ['BRONZE', 'SILVER', 'GOLD'],
      active: false,
    });

    const memberIds = [1, 2, 3, 4, 5, 6, 7, 8];
    let registered = 0;
    for (let i = 0; i < 200; i += 1) {
      if (i % 40 === 39) {
        // Members change tier now and then: their history stays under the old tier snapshot.
        // oxlint-disable-next-line no-await-in-loop
        await members.update(pick(memberIds), { tierCode: pick(tierCodes) });
      }
      if (i === 100) {
        // Configuration changes never touch existing rows or aggregates.
        // oxlint-disable-next-line no-await-in-loop
        await campaigns.update(3, { multiplierMilli: 2500 });
      }
      const year = random() < 0.5 ? 2025 : 2026;
      const date = `${String(year)}-${pad(1 + Math.floor(random() * 12), 2)}-${pad(1 + Math.floor(random() * 28), 2)}`;
      // oxlint-disable-next-line no-await-in-loop
      await transactions.create({
        id: `T-${String(6 + i)}`,
        transactionDate: date,
        memberId: pick(memberIds),
        amount: sekText(1 + Math.floor(random() * 500_000)),
      });
      registered += 1;
    }
    expect(registered).toBe(200);

    await expectConsistent(db);
    const { memberTotal, monthTier, memberMonth } = await snapshot(db);
    expect(total(memberTotal)).toBe(205);
    expect(total(monthTier)).toBe(205);
    expect(total(memberMonth)).toBe(205);
    expect(new Set(monthTier.map((row) => row.tier_code))).toEqual(new Set(tierCodes));
    const bonus = memberTotal.reduce((acc, row) => acc + row.bonus_points, 0);
    expect(bonus).toBeGreaterThan(150);

    // And the rebuild path computes exactly the same rows as the incremental path.
    const incremental = await snapshot(db);
    await rebuildKpis(db);
    expect(await snapshot(db)).toEqual(incremental);
  });
});

describe('rejected requests', () => {
  it('leave the aggregates unchanged', async () => {
    const ctx = await createTestApp();
    try {
      const before = await snapshot(ctx.db);
      const attempts = [
        // The ID of an earlier transaction with other details (409), and a replay of one (200).
        { as: 'admin', payload: { id: 'TX-001', memberId: 'M-001', amount: '5.00' } },
        {
          as: 'admin',
          payload: {
            id: 'TX-005',
            memberId: 'M-001',
            amount: '100.00',
            transactionDate: '2026-03-10',
          },
        },
        // Unknown member, zero amount, malformed amount (400).
        { as: 'admin', payload: { id: 'TX-006', memberId: 'M-999', amount: '5.00' } },
        { as: 'admin', payload: { id: 'TX-006', memberId: 'M-001', amount: '0.00' } },
        { as: 'admin', payload: { id: 'TX-006', memberId: 'M-001', amount: '5.001' } },
        // Not allowed (403) and not signed in (401).
        { as: 'anna', payload: { id: 'TX-006', memberId: 'M-001', amount: '5.00' } },
        { as: null, payload: { id: 'TX-006', memberId: 'M-001', amount: '5.00' } },
      ] as const;
      const statuses = [];
      for (const attempt of attempts) {
        // oxlint-disable-next-line no-await-in-loop
        const response = await ctx.inject({
          method: 'POST',
          url: `${API}/transactions`,
          as: attempt.as,
          payload: { transactionDate: '2026-03-15', ...attempt.payload },
        });
        statuses.push(response.statusCode);
      }
      expect(statuses).toEqual([409, 200, 400, 400, 400, 403, 401]);
      expect(await snapshot(ctx.db)).toEqual(before);
      await expectConsistent(ctx.db);
    } finally {
      await ctx.close();
    }
  });

  it('roll back the row and the earlier upserts when the last upsert fails', async () => {
    const db = await seededDb();
    try {
      const before = await snapshot(db);
      // Make the third upsert (kpi_member_total) fail after the insert and two upserts ran.
      await sql`create trigger kpi_test_fail before update on kpi_member_total
        begin select raise(abort, 'simulated failure'); end`.execute(db);
      await expect(
        createTransactionsService(db, { now: fixedClock }).create({
          id: 'TX-006',
          transactionDate: '2026-03-15',
          memberId: 2,
          amount: '10.00',
        }),
      ).rejects.toThrow('simulated failure');
      expect(await snapshot(db)).toEqual(before);
      expect(
        await db.selectFrom('transactions').select('id').where('id', '=', 6).execute(),
      ).toEqual([]);
      await sql`drop trigger kpi_test_fail`.execute(db);
      await expectConsistent(db);
    } finally {
      await db.destroy();
    }
  });
});

describe('rebuild and consistency check', () => {
  let db: AppDb;

  beforeEach(async () => {
    db = await seededDb();
  });

  afterEach(async () => {
    await db.destroy();
  });

  it('detects corrupted rows and restores the same numbers', async () => {
    const good = await snapshot(db);
    await db
      .updateTable('kpi_member_total')
      .set({ points: 1 })
      .where('member_id', '=', 1)
      .execute();
    await db
      .deleteFrom('kpi_month_tier')
      .where('month', '=', '2026-03')
      .where('tier_code', '=', 'GOLD')
      .execute();
    await db
      .insertInto('kpi_member_month')
      .values({
        member_id: 1,
        month: '2020-01',
        tier_code: 'GOLD',
        transaction_count: 1,
        amount_minor: 1,
        points: 1,
        bonus_points: 0,
        campaign_transaction_count: 0,
      })
      .execute();

    const check = await checkKpiConsistency(db);
    expect(check.consistent).toBe(false);
    expect(check.differences).toEqual([
      'kpi_month_tier[2026-03|GOLD]: expected 1,9999,299,150,1, found no row',
      'kpi_member_month[1|2020-01|GOLD]: unexpected row 1,1,1,0,0',
      'kpi_member_total[1]: expected 2,20000,200,0,0, found 2,20000,1,0,0',
    ]);

    expect(await rebuildKpis(db)).toEqual({
      transactions: 5,
      monthTierRows: 4,
      memberMonthRows: 4,
      memberTotalRows: 2,
    });
    expect(await snapshot(db)).toEqual(good);
    await expectConsistent(db);
  });

  it('rebuilds an empty shop to empty tables', async () => {
    const empty = await createTestDb();
    try {
      expect(await rebuildKpis(empty)).toEqual({
        transactions: 0,
        monthTierRows: 0,
        memberMonthRows: 0,
        memberTotalRows: 0,
      });
      await expectConsistent(empty);
    } finally {
      await empty.destroy();
    }
  });

  it('the tables refuse negative totals and malformed months', async () => {
    await expect(
      db.updateTable('kpi_member_total').set({ points: -1 }).where('member_id', '=', 1).execute(),
    ).rejects.toThrow('CHECK constraint failed');
    await expect(
      db
        .updateTable('kpi_member_total')
        .set({ campaign_transaction_count: 99 })
        .where('member_id', '=', 1)
        .execute(),
    ).rejects.toThrow('CHECK constraint failed');
    await expect(
      db
        .insertInto('kpi_month_tier')
        .values({
          month: '2026-13',
          tier_code: 'GOLD',
          transaction_count: 0,
          amount_minor: 0,
          points: 0,
          bonus_points: 0,
          campaign_transaction_count: 0,
        })
        .execute(),
    ).rejects.toThrow('CHECK constraint failed');
    await expect(
      db
        .insertInto('kpi_member_total')
        .values({
          member_id: 99,
          transaction_count: 0,
          amount_minor: 0,
          points: 0,
          bonus_points: 0,
          campaign_transaction_count: 0,
        })
        .execute(),
    ).rejects.toThrow('FOREIGN KEY constraint failed');
  });
});

// ---------------------------------------------------------------------------------------------
// Query plans
// ---------------------------------------------------------------------------------------------

const planRowsSchema = Type.Array(Type.Object({ detail: Type.String() }));

async function planOf(db: AppDb, query: CompiledQuery): Promise<string[]> {
  const result = await db.executeQuery(
    CompiledQuery.raw(`explain query plan ${query.sql}`, [...query.parameters]),
  );
  return parse(planRowsSchema, result.rows).map((row) => row.detail);
}

/** True when a plan step reads the `transactions` table itself (not a `kpi_*` table). */
function readsTransactions(detail: string): boolean {
  return /\btransactions\b/.test(detail);
}

/**
 * Runs the dashboard on a second Kysely instance over the same SQLite connection that logs
 * every query, then explains each logged query. Proves the whole endpoint, not just the
 * functions listed above.
 */
async function dashboardPlans(scope: DataScope) {
  const sqlite = new SqliteDatabase(':memory:');
  sqlite.pragma('foreign_keys = ON');
  const plain: AppDb = new Kysely<Database>({ dialect: new SqliteDialect({ database: sqlite }) });
  const logged: CompiledQuery[] = [];
  const logging: AppDb = new Kysely<Database>({
    dialect: new SqliteDialect({ database: sqlite }),
    log(event) {
      if (event.level === 'query') {
        logged.push(event.query);
      }
    },
  });
  try {
    await migrateToLatest(plain);
    await seedDemoData(plain, { now: fixedClock, passwordParams: TEST_SCRYPT_PARAMS });
    const dto: DashboardDto = await createDashboardService(logging).get(scope);
    const plans = await Promise.all(
      logged.map(async (query) => ({ sql: query.sql, plan: await planOf(plain, query) })),
    );
    return { dto, plans };
  } finally {
    await logging.destroy();
    await plain.destroy();
  }
}

describe('query plans (EXPLAIN QUERY PLAN)', () => {
  let db: AppDb;

  beforeEach(async () => {
    db = await seededDb();
  });

  afterEach(async () => {
    await db.destroy();
  });

  it('no KPI read touches transactions', async () => {
    const queries = {
      shopTotals: readShopTotalsQuery(),
      shopMonths: readShopMonthsQuery(),
      shopTiers: readShopTiersQuery(),
      memberTotals: readMemberTotalsQuery(1),
      memberMonths: readMemberMonthsQuery(1),
      memberTiers: readMemberTiersQuery(1),
      topMembers: readTopMembersQuery(5),
    };
    const plans: Record<string, string[]> = {};
    for (const [name, query] of Object.entries(queries)) {
      // oxlint-disable-next-line no-await-in-loop
      plans[name] = await planOf(db, query.compile(db));
    }
    for (const [name, plan] of Object.entries(plans)) {
      expect({ name, transactionSteps: plan.filter(readsTransactions) }).toEqual({
        name,
        transactionSteps: [],
      });
    }
    // Member reads are primary-key lookups, the top list walks its index without sorting.
    expect(plans['memberTotals']).toEqual([
      'SEARCH kpi_member_total USING INTEGER PRIMARY KEY (rowid=?)',
    ]);
    expect(plans['memberMonths']?.[0]).toMatch(
      /^SEARCH kpi_member_month USING PRIMARY KEY \(member_id=\?\)$/,
    );
    expect(plans['topMembers']?.[0]).toBe('SCAN k USING INDEX kpi_member_total_points_idx');
    expect(plans['topMembers']?.some((step) => step.includes('TEMP B-TREE'))).toBe(false);
  });

  it('the ALL dashboard reads transactions only in the LIMIT 5 lookup, by the recent index', async () => {
    const { dto, plans } = await dashboardPlans(ALL_DATA);
    expect(dto.kpis.transactionCount).toBe(5);
    const touching = plans.filter(({ plan }) => plan.some(readsTransactions));
    expect(touching).toHaveLength(1);
    const [recent] = touching;
    expect(recent?.sql).toMatch(/limit \?$/);
    expect(recent?.plan.filter(readsTransactions)).toEqual([
      'SCAN transactions USING INDEX transactions_recent_idx',
    ]);
    expect(recent?.plan.some((step) => step.includes('TEMP B-TREE'))).toBe(false);
    for (const { plan } of plans) {
      expect(
        plan.some((step) => step.startsWith('SCAN transactions') && !step.includes('INDEX')),
      ).toBe(false);
    }
  });

  it('the MEMBER dashboard searches the member recent index, nothing else on transactions', async () => {
    const { dto, plans } = await dashboardPlans({ kind: 'MEMBER', memberId: 2 });
    expect(dto.kpis.totalPoints).toBe(597);
    const touching = plans.filter(({ plan }) => plan.some(readsTransactions));
    expect(touching).toHaveLength(1);
    expect(touching[0]?.sql).toMatch(/limit \?$/);
    expect(touching[0]?.plan.filter(readsTransactions)).toEqual([
      'SEARCH transactions USING INDEX transactions_member_recent_idx (member_id=?)',
    ]);
    expect(touching[0]?.plan.some((step) => step.includes('TEMP B-TREE'))).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------
// Scale
// ---------------------------------------------------------------------------------------------

const SCALE_ROWS = 50_000;
const SCALE_MEMBERS = 50;
/** 10 columns per row: 1000 rows stay well below SQLite's 32766 bound variables. */
const BULK_CHUNK = 1000;

function sum(values: readonly number[]): number {
  return values.reduce((a, b) => a + b, 0);
}

describe('scale: 50,000 transactions', () => {
  it(
    'rebuilds, stays consistent, and the dashboard keeps its shape',
    { timeout: 60_000 },
    async () => {
      const db = await seededDb();
      const members = createMembersService(db, { now: fixedClock });
      for (let i = 3; i <= SCALE_MEMBERS; i += 1) {
        // oxlint-disable-next-line no-await-in-loop
        await members.create({
          name: `Bulk member ${String(i)}`,
          tierCode: i % 3 === 0 ? 'GOLD' : 'SILVER',
        });
      }
      const tierOf = new Map(
        (await db.selectFrom('members').select(['id', 'tier_code']).execute()).map((m) => [
          m.id,
          m.tier_code,
        ]),
      );
      const rateOf: Record<string, number> = { SILVER: 1000, GOLD: 1500 };

      // Fast bulk path: multi-row INSERTs in one DB transaction, straight into `transactions`
      // (the aggregates are then rebuilt, which is what this test is about).
      const started = performance.now();
      await db.transaction().execute(async (trx) => {
        for (let start = 0; start < SCALE_ROWS; start += BULK_CHUNK) {
          const rows = [];
          for (let i = start; i < Math.min(start + BULK_CHUNK, SCALE_ROWS); i += 1) {
            const memberId = 1 + (i % SCALE_MEMBERS);
            const tierCode = tierOf.get(memberId) ?? 'SILVER';
            const earnRateMilli = rateOf[tierCode] ?? 1000;
            const month = 1 + ((i * 7) % 24);
            const date = `${String(2025 + Math.floor((month - 1) / 12))}-${pad(((month - 1) % 12) + 1, 2)}-${pad(1 + (i % 28), 2)}`;
            const inCampaign = tierCode === 'GOLD' && date.startsWith('2026-03');
            const multiplierMilli = inCampaign ? 2000 : 1000;
            const amountMinor = 100 + ((i * 7919) % 99_900);
            rows.push({
              transaction_id: `T-${String(6 + i)}`,
              transaction_date: date,
              member_id: memberId,
              tier_code: tierCode,
              amount_minor: amountMinor,
              earn_rate_milli: earnRateMilli,
              campaign_id: inCampaign ? 1 : null,
              multiplier_milli: multiplierMilli,
              points: calculatePoints({ amountMinor, earnRateMilli, multiplierMilli }),
              created_at: fixedClock().toISOString(),
            });
          }
          // oxlint-disable-next-line no-await-in-loop
          await trx.insertInto('transactions').values(rows).execute();
        }
      });
      const inserted = performance.now();
      expect((await checkKpiConsistency(db)).consistent).toBe(false);

      const result = await rebuildKpis(db);
      const rebuilt = performance.now();
      expect(result.transactions).toBe(SCALE_ROWS + 5);
      expect(result.memberTotalRows).toBe(SCALE_MEMBERS);
      await expectConsistent(db);

      // Incremental registrations on top of a rebuild keep it consistent.
      await createTransactionsService(db, { now: fixedClock }).create({
        id: `T-${String(SCALE_ROWS + 6)}`,
        transactionDate: '2027-01-02',
        memberId: 3,
        amount: '100.00',
      });
      await expectConsistent(db);

      const raw = await sql<{ count: number; amount: number; points: number }>`
      select count(*) as count, sum(amount_minor) as amount, sum(points) as points
      from transactions`.execute(db);
      const expected = raw.rows[0];

      const ctx = await createTestApp({ db, seed: false });
      try {
        const response = await ctx.inject({ method: 'GET', url: `${API}/dashboard` });
        expect(response.statusCode).toBe(200);
        const dto = parseBody(dashboardDtoSchema, response);
        expect(dto.kpis.transactionCount).toBe(expected?.count);
        expect(dto.kpis.totalAmountMinor).toBe(expected?.amount);
        expect(dto.kpis.totalPoints).toBe(expected?.points);
        expect(dto.kpis.memberCount).toBe(SCALE_MEMBERS);
        expect(sum(dto.pointsByMonth.map((m) => m.points))).toBe(dto.kpis.totalPoints);
        expect(sum(dto.pointsByMonth.map((m) => m.amountMinor))).toBe(dto.kpis.totalAmountMinor);
        expect(sum(dto.pointsByMonth.map((m) => m.bonusPoints))).toBe(dto.kpis.campaignBonusPoints);
        expect(sum(dto.pointsByTier.map((t) => t.transactionCount))).toBe(
          dto.kpis.transactionCount,
        );
        expect(dto.pointsByMonth.map((m) => m.month)).toEqual(
          dto.pointsByMonth.map((m) => m.month).toSorted(),
        );
        expect(dto.pointsByMonth).toHaveLength(25);
        expect(dto.topMembers).toHaveLength(5);
        const topPoints = dto.topMembers.map((m) => m.points);
        expect(topPoints).toEqual(topPoints.toSorted((a, b) => b - a));
        expect(dto.recentTransactions.map((t) => t.id)).toEqual([
          `T-${String(SCALE_ROWS + 6)}`,
          ...dto.recentTransactions.slice(1).map((t) => t.id),
        ]);
        expect(dto.recentTransactions).toHaveLength(5);
        expect(Object.keys(dto).toSorted()).toEqual([
          'campaigns',
          'kpis',
          'member',
          'pointsByMonth',
          'pointsByTier',
          'recentTransactions',
          'scope',
          'topMembers',
        ]);
      } finally {
        await ctx.close();
      }
      // Generous bound for slow CI machines; the measured times are in the backend report.
      expect(inserted - started + (rebuilt - inserted)).toBeLessThan(20_000);
    },
  );
});
