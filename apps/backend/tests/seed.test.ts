import {
  DEMO_SEED,
  campaignListResponseSchema,
  formatSek,
  memberListResponseSchema,
  tierListResponseSchema,
  transactionListResponseSchema,
} from '@aitdemo/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { seedDemoData, toTransactionTable } from '../src/demo-seed.ts';
import {
  API,
  createTestApp,
  createTestDb,
  FIXED_NOW,
  parseBody,
  type TestContext,
} from './helpers.ts';

/** The SPEC section 1 table, with amounts in the SPEC section 13 format (`100 SEK`). */
const EXPECTED_TABLE = [
  {
    tx: 'TX-001',
    date: '2026-02-15',
    member: 'M-001',
    level: 'Silver',
    amount: '100\u00A0SEK',
    points: 100,
  },
  {
    tx: 'TX-002',
    date: '2026-02-15',
    member: 'M-002',
    level: 'Gold',
    amount: '100\u00A0SEK',
    points: 150,
  },
  {
    tx: 'TX-003',
    date: '2026-02-15',
    member: 'M-002',
    level: 'Gold',
    amount: '99\u00A0SEK',
    points: 148,
  },
  {
    tx: 'TX-004',
    date: '2026-03-10',
    member: 'M-002',
    level: 'Gold',
    amount: '99.99\u00A0SEK',
    points: 299,
  },
  {
    tx: 'TX-005',
    date: '2026-03-10',
    member: 'M-001',
    level: 'Silver',
    amount: '100\u00A0SEK',
    points: 100,
  },
];

describe('seed', () => {
  let ctx: TestContext;

  beforeEach(async () => {
    ctx = await createTestApp();
  });

  afterEach(async () => {
    await ctx.close();
  });

  it('produces exactly the SPEC section 1 table', async () => {
    const response = await ctx.inject({ method: 'GET', url: `${API}/transactions` });
    expect(response.statusCode).toBe(200);
    const { items } = parseBody(transactionListResponseSchema, response);
    const table = items
      .map((tx) => ({
        tx: tx.id,
        date: tx.transactionDate,
        member: tx.memberId,
        level: tx.tierName,
        amount: formatSek(tx.amountMinor),
        points: tx.points,
      }))
      .toSorted((a, b) => a.tx.localeCompare(b.tx));
    expect(table).toEqual(EXPECTED_TABLE);
    for (const seedTx of DEMO_SEED.transactions) {
      expect(items.find((tx) => tx.id === seedTx.id)?.points).toBe(seedTx.expectedPoints);
    }
  });

  it('stores the snapshot of each calculation', async () => {
    const response = await ctx.inject({ method: 'GET', url: `${API}/transactions` });
    const { items } = parseBody(transactionListResponseSchema, response);
    const tx004 = items.find((tx) => tx.id === 'TX-004');
    expect(tx004).toEqual({
      id: 'TX-004',
      transactionDate: '2026-03-10',
      memberId: 'M-002',
      memberName: 'Erik Lindqvist',
      tierCode: 'GOLD',
      tierName: 'Gold',
      amountMinor: 9999,
      earnRateMilli: 1500,
      campaignId: 'C-001',
      campaignName: 'Gold double points, March 2026',
      multiplierMilli: 2000,
      points: 299,
      createdAt: FIXED_NOW.toISOString(),
    });
    const tx005 = items.find((tx) => tx.id === 'TX-005');
    expect(tx005?.campaignId).toBeNull();
    expect(tx005?.multiplierMilli).toBe(1000);
  });

  it('lists transactions by date desc, then ID desc', async () => {
    const response = await ctx.inject({ method: 'GET', url: `${API}/transactions` });
    const { items } = parseBody(transactionListResponseSchema, response);
    expect(items.map((tx) => tx.id)).toEqual(['TX-005', 'TX-004', 'TX-003', 'TX-002', 'TX-001']);
  });

  it('creates the tiers, members and campaign', async () => {
    const tiers = parseBody(
      tierListResponseSchema,
      await ctx.inject({ method: 'GET', url: `${API}/tiers` }),
    );
    expect(tiers.items).toEqual([
      { code: 'SILVER', name: 'Silver', earnRateMilli: 1000, sortOrder: 1 },
      { code: 'GOLD', name: 'Gold', earnRateMilli: 1500, sortOrder: 2 },
    ]);
    const members = parseBody(
      memberListResponseSchema,
      await ctx.inject({ method: 'GET', url: `${API}/members` }),
    );
    expect(members.items.map((m) => [m.id, m.tierCode, m.tierName])).toEqual([
      ['M-001', 'SILVER', 'Silver'],
      ['M-002', 'GOLD', 'Gold'],
    ]);
    const campaigns = parseBody(
      campaignListResponseSchema,
      await ctx.inject({ method: 'GET', url: `${API}/campaigns` }),
    );
    expect(campaigns.items).toEqual([
      {
        id: 'C-001',
        name: 'Gold double points, March 2026',
        startDate: '2026-03-01',
        endDate: '2026-03-31',
        multiplierMilli: 2000,
        tierCodes: ['GOLD'],
        active: true,
      },
    ]);
  });
});

describe('seedDemoData', () => {
  it('refuses to seed when the generated IDs do not match the seed data', async () => {
    const db = await createTestDb();
    try {
      const member = DEMO_SEED.members[1];
      expect(member).toBeDefined();
      const seed = { ...DEMO_SEED, members: member === undefined ? [] : [member] };
      await expect(seedDemoData(db, { seed })).rejects.toThrow(/expected member M-002/);
    } finally {
      await db.destroy();
    }
  });

  it('works with the default clock and seed', async () => {
    const db = await createTestDb();
    try {
      const items = await seedDemoData(db);
      expect(items).toHaveLength(5);
      expect(Number.isNaN(Date.parse(items[0]?.createdAt ?? ''))).toBe(false);
    } finally {
      await db.destroy();
    }
  });
});

describe('toTransactionTable', () => {
  it('formats rows in numeric ID order for the console', async () => {
    const db = await createTestDb();
    try {
      const table = toTransactionTable(await seedDemoData(db, { now: () => FIXED_NOW }));
      expect(table.map((row) => [row.Tx, row.Level, row.Amount, row.Points, row.Campaign])).toEqual(
        [
          ['TX-001', 'Silver', '100\u00A0SEK', 100, ''],
          ['TX-002', 'Gold', '100\u00A0SEK', 150, ''],
          ['TX-003', 'Gold', '99\u00A0SEK', 148, ''],
          ['TX-004', 'Gold', '99.99\u00A0SEK', 299, 'C-001'],
          ['TX-005', 'Silver', '100\u00A0SEK', 100, ''],
        ],
      );
    } finally {
      await db.destroy();
    }
  });
});
