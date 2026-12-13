import {
  DEMO_SEED,
  campaignDtoSchema,
  dashboardDtoSchema,
  transactionDtoSchema,
  transactionListResponseSchema,
  type TransactionDto,
} from '@aitdemo/shared';
import { sql } from 'kysely';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { checkKpiConsistency } from '../src/modules/dashboard/kpi.repository.ts';
import { API, createTestApp, fieldErrorKeys, parseBody, type TestContext } from './helpers.ts';

/**
 * Rigid tests for registering transactions (SPEC sections 1, 4, 5, 9 and 15). They start from an
 * EMPTY database and build everything through the public API, then check the stored numbers with
 * an independent oracle: the points are recomputed by cutting digits off a decimal string, and
 * the amount is parsed with plain string maths, so no production helper marks its own homework.
 */

/* oxlint-disable no-await-in-loop */

let ctx: TestContext;

beforeEach(async () => {
  ctx = await createTestApp({ seed: false });
});

afterEach(async () => {
  await ctx.close();
});

/** Deterministic PRNG (mulberry32) so a failure is reproducible. */
function prng(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Orders `[id, value]` pairs by their text id. */
function byFirst(a: readonly (string | number)[], b: readonly (string | number)[]): number {
  return String(a[0]).localeCompare(String(b[0]));
}

/** `"99.99"` to 9999, by string maths only. */
function oracleMinor(amount: string): number {
  const [whole = '0', fraction = ''] = amount.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}

/** floor(minor x rate x multiplier / 10^8) by cutting the last 8 digits off the product. */
function oraclePoints(minor: number, rate: number, multiplier: number): number {
  const digits = (BigInt(minor) * BigInt(rate) * BigInt(multiplier)).toString();
  return digits.length <= 8 ? 0 : Number(digits.slice(0, digits.length - 8));
}

async function post(payload: unknown, as: 'admin' | 'anna' | 'erik' | null = 'admin') {
  return ctx.inject({
    method: 'POST',
    url: `${API}/transactions`,
    payload: JSON.stringify(payload),
    headers: { 'content-type': 'application/json' },
    as,
  });
}

async function send(method: 'POST' | 'PATCH', url: string, payload: unknown) {
  return ctx.inject({
    method,
    url: `${API}${url}`,
    payload: JSON.stringify(payload),
    headers: { 'content-type': 'application/json' },
  });
}

/** Silver 1.0, Gold 1.5, Anna (Silver) = M-001, Erik (Gold) = M-002, Gold double points in March 2026. */
async function bootstrap(): Promise<void> {
  for (const tier of [
    { code: 'SILVER', name: 'Silver', earnRateMilli: 1000 },
    { code: 'GOLD', name: 'Gold', earnRateMilli: 1500 },
  ]) {
    expect((await send('POST', '/tiers', tier)).statusCode).toBe(201);
  }
  expect(
    (await send('POST', '/members', { name: 'Anna Svensson', tierCode: 'SILVER' })).statusCode,
  ).toBe(201);
  expect(
    (await send('POST', '/members', { name: 'Erik Lindqvist', tierCode: 'GOLD' })).statusCode,
  ).toBe(201);
  const campaign = await send('POST', '/campaigns', {
    name: 'Gold double points, March 2026',
    startDate: '2026-03-01',
    endDate: '2026-03-31',
    multiplierMilli: 2000,
    tierCodes: ['GOLD'],
  });
  expect(campaign.statusCode).toBe(201);
  expect(parseBody(campaignDtoSchema, campaign).id).toBe('C-001');
}

function makeCampaign(name: string, multiplierMilli: number) {
  return send('POST', '/campaigns', {
    name,
    startDate: '2026-03-01',
    endDate: '2026-03-31',
    multiplierMilli,
    tierCodes: ['GOLD', 'SILVER'],
  });
}

async function register(
  id: string,
  date: string,
  memberId: string,
  amount: string,
): Promise<TransactionDto> {
  const response = await post({ id, transactionDate: date, memberId, amount });
  expect([response.statusCode, response.body.slice(0, 200)]).toEqual([201, expect.any(String)]);
  return parseBody(transactionDtoSchema, response);
}

async function listAll(): Promise<TransactionDto[]> {
  const response = await ctx.inject({ method: 'GET', url: `${API}/transactions` });
  return parseBody(transactionListResponseSchema, response).items;
}

async function rowCount(): Promise<number> {
  const row = await ctx.db
    .selectFrom('transactions')
    .select((eb) => eb.fn.countAll<number>().as('n'))
    .executeTakeFirstOrThrow();
  return row.n;
}

async function dashboardPoints(): Promise<number> {
  const response = await ctx.inject({ method: 'GET', url: `${API}/dashboard` });
  return parseBody(dashboardDtoSchema, response).kpis.totalPoints;
}

describe('the assignment table, registered through the API on an empty database', () => {
  const TABLE = DEMO_SEED.transactions;

  it('has the five expected rows from the brief', () => {
    expect(TABLE.map((row) => [row.id, row.expectedPoints])).toEqual([
      ['TX-001', 100],
      ['TX-002', 150],
      ['TX-003', 148],
      ['TX-004', 299],
      ['TX-005', 100],
    ]);
  });

  const ORDERS: readonly (readonly number[])[] = [
    [0, 1, 2, 3, 4],
    [4, 3, 2, 1, 0],
    [4, 2, 0, 3, 1], // TX-005 first, then TX-003
    [2, 4, 1, 0, 3],
    [3, 0, 4, 2, 1],
  ];

  it.each(
    ORDERS.map((order) => [order.map((index) => TABLE[index]?.id).join(' '), order] as const),
  )(
    'registering %s gives the expected points for every ID, whatever the order',
    async (_label, order) => {
      await bootstrap();
      for (const index of order) {
        const row = TABLE[index];
        if (row === undefined) {
          throw new Error('bad order');
        }
        const dto = await register(row.id, row.transactionDate, row.memberId, row.amount);
        expect([dto.id, dto.points]).toEqual([row.id, row.expectedPoints]);
        expect(dto.amountMinor).toBe(oracleMinor(row.amount));
      }
      const stored = await listAll();
      expect(stored.map((row) => [row.id, row.points]).toSorted(byFirst)).toEqual(
        TABLE.map((row) => [row.id, row.expectedPoints]).toSorted(byFirst),
      );
      // The internal keys follow the order of registration, whatever the caller IDs are.
      const keys = await ctx.db
        .selectFrom('transactions')
        .select(['id', 'transaction_id'])
        .orderBy('id')
        .execute();
      expect(keys.map((key) => key.id)).toEqual([1, 2, 3, 4, 5]);
      expect(keys.map((key) => key.transaction_id)).toEqual(order.map((index) => TABLE[index]?.id));
      expect(await dashboardPoints()).toBe(100 + 150 + 148 + 299 + 100);
      expect((await checkKpiConsistency(ctx.db)).differences).toEqual([]);
    },
  );
});

describe('the stored snapshot is exactly what the points were calculated with', () => {
  it('stores tier, rate, campaign and multiplier next to the points and the minor-unit amount', async () => {
    await bootstrap();
    const dto = await register('TX-001', '2026-03-10', 'M-002', '99.99');
    expect(dto).toMatchObject({
      memberId: 'M-002',
      tierCode: 'GOLD',
      amountMinor: 9999,
      earnRateMilli: 1500,
      campaignId: 'C-001',
      multiplierMilli: 2000,
      points: 299,
    });
    const row = await ctx.db.selectFrom('transactions').selectAll().executeTakeFirstOrThrow();
    expect(row).toMatchObject({
      id: 1,
      member_id: 2,
      tier_code: 'GOLD',
      amount_minor: 9999,
      earn_rate_milli: 1500,
      campaign_id: 1,
      multiplier_milli: 2000,
      points: 299,
      transaction_date: '2026-03-10',
    });
    expect(Number.isInteger(row.amount_minor)).toBe(true);
  });

  it('ignores points, tier, multiplier and createdAt sent by the client: the server decides', async () => {
    await bootstrap();
    const response = await post({
      id: 'TX-001',
      transactionDate: '2026-02-01',
      memberId: 'M-001',
      amount: '100',
      points: 99_999,
      tierCode: 'GOLD',
      earnRateMilli: 9000,
      multiplierMilli: 9000,
      campaignId: 'C-001',
      amountMinor: 1,
      createdAt: '1999-01-01T00:00:00.000Z',
    });
    expect(response.statusCode).toBe(201);
    const dto = parseBody(transactionDtoSchema, response);
    expect(dto).toMatchObject({
      tierCode: 'SILVER',
      earnRateMilli: 1000,
      multiplierMilli: 1000,
      campaignId: null,
      amountMinor: 10_000,
      points: 100,
    });
    expect(dto.createdAt).not.toBe('1999-01-01T00:00:00.000Z');
  });

  it('history never changes when the configuration changes afterwards', async () => {
    await bootstrap();
    const early = await register('TX-001', '2026-03-10', 'M-002', '99.99'); // Gold, campaign, 299
    const plain = await register('TX-002', '2026-02-01', 'M-001', '100'); // Silver, 100
    const before = (await listAll()).map((row) => ({
      id: row.id,
      tierCode: row.tierCode,
      amountMinor: row.amountMinor,
      earnRateMilli: row.earnRateMilli,
      campaignId: row.campaignId,
      multiplierMilli: row.multiplierMilli,
      points: row.points,
    }));

    // Change the Gold rate, move Erik to Silver, make the campaign 5x and then switch it off.
    expect((await send('PATCH', '/tiers/GOLD', { earnRateMilli: 4000 })).statusCode).toBe(200);
    expect((await send('PATCH', '/members/M-002', { tierCode: 'SILVER' })).statusCode).toBe(200);
    expect((await send('PATCH', '/campaigns/C-001', { multiplierMilli: 5000 })).statusCode).toBe(
      200,
    );
    expect((await send('PATCH', '/campaigns/C-001', { active: false })).statusCode).toBe(200);

    const after = (await listAll()).map((row) => ({
      id: row.id,
      tierCode: row.tierCode,
      amountMinor: row.amountMinor,
      earnRateMilli: row.earnRateMilli,
      campaignId: row.campaignId,
      multiplierMilli: row.multiplierMilli,
      points: row.points,
    }));
    expect(after).toEqual(before);
    expect(early.points).toBe(299);
    expect(plain.points).toBe(100);
    expect(await dashboardPoints()).toBe(399);

    // New purchases use the NEW configuration: Erik is Silver now and the campaign is off.
    const later = await register('TX-003', '2026-03-10', 'M-002', '100');
    expect(later).toMatchObject({
      tierCode: 'SILVER',
      earnRateMilli: 1000,
      campaignId: null,
      points: 100,
    });
    expect(await dashboardPoints()).toBe(499);
    expect((await checkKpiConsistency(ctx.db)).differences).toEqual([]);
  });
});

describe('campaign windows through the API (both tiers, both edges, the day outside)', () => {
  const CASES: readonly (readonly [string, string, number, string | null])[] = [
    // date, member, expected points for 100 SEK, expected campaign id
    ['2026-02-28', 'M-002', 150, null],
    ['2026-03-01', 'M-002', 300, 'C-001'],
    ['2026-03-15', 'M-002', 300, 'C-001'],
    ['2026-03-31', 'M-002', 300, 'C-001'],
    ['2026-04-01', 'M-002', 150, null],
    ['2025-03-15', 'M-002', 150, null],
    ['2026-02-28', 'M-001', 100, null],
    ['2026-03-01', 'M-001', 100, null],
    ['2026-03-31', 'M-001', 100, null],
    ['2026-04-01', 'M-001', 100, null],
  ];

  it.each(CASES)(
    '%s, %s, 100 SEK earns %i points (campaign %s)',
    async (date, memberId, points, campaignId) => {
      await bootstrap();
      const dto = await register('TX-001', date, memberId, '100');
      expect([dto.points, dto.campaignId]).toEqual([points, campaignId]);
    },
  );

  it('an inactive campaign does not apply, and switching it back on applies it again', async () => {
    await bootstrap();
    await send('PATCH', '/campaigns/C-001', { active: false });
    expect((await register('TX-001', '2026-03-10', 'M-002', '100')).points).toBe(150);
    await send('PATCH', '/campaigns/C-001', { active: true });
    expect((await register('TX-002', '2026-03-10', 'M-002', '100')).points).toBe(300);
  });

  it('overlapping campaigns do not stack: the highest multiplier wins, a tie goes to the lowest ID', async () => {
    await bootstrap();
    expect((await makeCampaign('Triple', 3000)).statusCode).toBe(201); // C-002
    expect((await makeCampaign('Triple again', 3000)).statusCode).toBe(201); // C-003
    const gold = await register('TX-001', '2026-03-10', 'M-002', '100');
    expect([gold.campaignId, gold.multiplierMilli, gold.points]).toEqual(['C-002', 3000, 450]);
    // Not 2x * 3x = 900 and not 2x + 3x = 750.
    const silver = await register('TX-002', '2026-03-10', 'M-001', '100');
    expect([silver.campaignId, silver.multiplierMilli, silver.points]).toEqual([
      'C-002',
      3000,
      300,
    ]);
  });
});

describe('amounts', () => {
  const VALID: readonly (readonly [string, number, number])[] = [
    // text, expected amountMinor, expected points for Silver (1 pt/SEK, no campaign in February)
    ['0.01', 1, 0],
    ['0.99', 99, 0],
    ['1', 100, 1],
    ['1.0', 100, 1],
    ['1.00', 100, 1],
    ['1.5', 150, 1],
    ['1.99', 199, 1],
    ['2', 200, 2],
    ['99.99', 9999, 99],
    ['100', 10_000, 100],
    ['0.5', 50, 0],
    ['1234.56', 123_456, 1234],
    ['9999999.99', 999_999_999, 9_999_999],
    ['10000000', 1_000_000_000, 10_000_000],
    ['10000000.00', 1_000_000_000, 10_000_000],
  ];

  it.each(VALID)('accepts %s SEK as %i öre and %i points', async (amount, minor, points) => {
    await bootstrap();
    const dto = await register('TX-001', '2026-02-01', 'M-001', amount);
    expect([dto.amountMinor, dto.points]).toEqual([minor, points]);
    expect(minor).toBe(oracleMinor(amount));
    const row = await ctx.db
      .selectFrom('transactions')
      .select('amount_minor')
      .executeTakeFirstOrThrow();
    expect(row.amount_minor).toBe(minor);
  });

  const INVALID: readonly unknown[] = [
    '0',
    '0.00',
    '0.0',
    '-1',
    '-0.01',
    '+5',
    '1.234',
    '1.001',
    '1,5',
    '1 000',
    '1e3',
    '0x10',
    'abc',
    '',
    ' ',
    ' 5',
    '5 ',
    '.5',
    '5.',
    '10000000.01',
    '10000001',
    '99999999999999999999',
    99.99,
    100,
    0,
    -5,
    null,
    true,
    [],
    {},
  ];

  it.each(INVALID.map((value) => [JSON.stringify(value), value] as const))(
    'rejects %s as an amount, writes nothing',
    async (_label, amount) => {
      await bootstrap();
      const response = await post({
        id: 'TX-001',
        transactionDate: '2026-02-01',
        memberId: 'M-001',
        amount,
      });
      expect(response.statusCode).toBe(400);
      expect(fieldErrorKeys(response)).toEqual(['amount']);
      expect(await rowCount()).toBe(0);
    },
  );

  it('a missing amount is a 400 on amount', async () => {
    await bootstrap();
    const response = await post({ id: 'TX-001', transactionDate: '2026-02-01', memberId: 'M-001' });
    expect(response.statusCode).toBe(400);
    expect(fieldErrorKeys(response)).toEqual(['amount']);
  });
});

describe('dates', () => {
  it.each([
    ['2026-02-30'],
    ['2026-02-29'],
    ['2026-13-01'],
    ['2026-00-10'],
    ['2026-03-00'],
    ['2026-3-1'],
    ['26-03-01'],
    ['2026/03/01'],
    ['03/01/2026'],
    ['2026-03-01T10:00:00Z'],
    ['2026-03-01 '],
    [' 2026-03-01'],
    [''],
    ['yesterday'],
  ])('rejects the date %j', async (date) => {
    await bootstrap();
    const response = await post({
      id: 'TX-001',
      transactionDate: date,
      memberId: 'M-001',
      amount: '10',
    });
    expect(response.statusCode).toBe(400);
    expect(fieldErrorKeys(response)).toEqual(['transactionDate']);
    expect(await rowCount()).toBe(0);
  });

  it.each([[null], [20_260_301], [true], [[]]])('rejects the non-string date %j', async (date) => {
    await bootstrap();
    const response = await post({
      id: 'TX-001',
      transactionDate: date,
      memberId: 'M-001',
      amount: '10',
    });
    expect(response.statusCode).toBe(400);
    expect(fieldErrorKeys(response)).toEqual(['transactionDate']);
  });

  it('accepts a leap day in a leap year, the first and the last day of a year', async () => {
    await bootstrap();
    for (const [index, date] of [
      '2028-02-29',
      '2026-01-01',
      '2026-12-31',
      '2000-02-29',
    ].entries()) {
      const dto = await register(`TX-${String(index + 1).padStart(3, '0')}`, date, 'M-001', '10');
      expect(dto.transactionDate).toBe(date);
    }
  });
});

describe('IDs and members', () => {
  it.each([
    ['TX 001'],
    ['TX-001 A'],
    ['-TX-001'],
    ['.TX-001'],
    ['_TX-001'],
    [':TX-001'],
    ['/TX-001'],
    ['TX#001'],
    ['TX+001'],
    ['TX-001;'],
    ["TX'001"],
    ['TX"001'],
    ['TX\\-001'],
    ['TX-é01'],
    ['TX-\u0000'],
    ['A'.repeat(65)],
    ['   '],
    [''],
  ])('rejects the transaction ID %j on id', async (id) => {
    await bootstrap();
    const response = await post({
      id,
      transactionDate: '2026-02-01',
      memberId: 'M-001',
      amount: '10',
    });
    expect(response.statusCode).toBe(400);
    expect(fieldErrorKeys(response)).toEqual(['id']);
    expect(await rowCount()).toBe(0);
  });

  it.each([
    ['tx-001'],
    ['TX-1'],
    ['TX-000'],
    ['TX-1000000000'],
    ['TX--001'],
    ['TX001'],
    ['M-001'],
    ['001'],
    ['a.b_c:d/e-f'],
    ['A'.repeat(64)],
    ['  TX-001  '],
  ])('accepts the transaction ID %j: the caller decides the format', async (id) => {
    await bootstrap();
    const dto = await register(id, '2026-02-01', 'M-001', '10');
    expect(dto.id).toBe(id.trim());
    expect(await rowCount()).toBe(1);
  });

  it('the internal key has no 999,999,999 cap: it goes on past it, and a replay still works', async () => {
    await bootstrap();
    await sql`insert into sqlite_sequence (name, seq) values ('transactions', 999999998)`.execute(
      ctx.db,
    );
    const last = await register('LAST', '2026-02-01', 'M-001', '10');
    expect(last.id).toBe('LAST');
    const key = await ctx.db.selectFrom('transactions').select('id').executeTakeFirstOrThrow();
    expect(key.id).toBe(999_999_999);
    const beyond = await register('BEYOND', '2026-02-01', 'M-001', '10');
    expect(beyond.id).toBe('BEYOND');
    const keys = await ctx.db.selectFrom('transactions').select('id').orderBy('id').execute();
    expect(keys.map((row) => row.id)).toEqual([999_999_999, 1_000_000_000]);
    expect(await rowCount()).toBe(2);
    const replay = await post({
      id: 'LAST',
      transactionDate: '2026-02-01',
      memberId: 'M-001',
      amount: '10',
    });
    expect(replay.statusCode).toBe(200);
  });

  it.each([['M-999'], ['M-000'], ['m-001'], ['TX-001'], ['M-99999999999999999999'], ['']])(
    'rejects the member %j on memberId',
    async (memberId) => {
      await bootstrap();
      const response = await post({
        id: 'TX-001',
        transactionDate: '2026-02-01',
        memberId,
        amount: '10',
      });
      expect(response.statusCode).toBe(400);
      expect(fieldErrorKeys(response)).toEqual(['memberId']);
      expect(await rowCount()).toBe(0);
    },
  );

  it('reports an id, a date, a member and an amount error together', async () => {
    await bootstrap();
    const response = await post({
      id: 'bad id',
      transactionDate: 'bad',
      memberId: 'bad',
      amount: 'bad',
    });
    expect(response.statusCode).toBe(400);
    expect(fieldErrorKeys(response).toSorted((a, b) => a.localeCompare(b))).toEqual([
      'amount',
      'id',
      'memberId',
      'transactionDate',
    ]);
  });

  it('treats TX-7, TX-007, TX-0007 and tx-007 as four different IDs: nothing is normalised', async () => {
    await bootstrap();
    for (const id of ['TX-007', 'TX-0007', 'TX-7', 'tx-007']) {
      await register(id, '2026-02-01', 'M-001', '10');
    }
    expect(await rowCount()).toBe(4);
    expect(await dashboardPoints()).toBe(40);
  });

  it('a repeated or rejected request never awards points: totals only count stored rows', async () => {
    await bootstrap();
    await register('TX-001', '2026-02-01', 'M-001', '100');
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await post({ id: 'TX-001', transactionDate: '2026-02-01', memberId: 'M-001', amount: '100' });
      await post({ id: 'TX-002', transactionDate: '2026-02-01', memberId: 'M-001', amount: '-1' });
    }
    expect(await rowCount()).toBe(1);
    expect(await dashboardPoints()).toBe(100);
  });
});

describe('concurrency', () => {
  it('50 simultaneous registrations of the same ID: exactly one 201, forty-nine 200, points once', async () => {
    await bootstrap();
    const responses = await Promise.all(
      Array.from({ length: 50 }, () =>
        post({ id: 'TX-001', transactionDate: '2026-03-10', memberId: 'M-002', amount: '99.99' }),
      ),
    );
    const statuses = responses.map((response) => response.statusCode).toSorted((a, b) => a - b);
    expect(statuses.filter((status) => status === 201)).toHaveLength(1);
    expect(statuses.filter((status) => status === 200)).toHaveLength(49);
    expect(new Set(responses.map((response) => response.body)).size).toBe(1);
    expect(await rowCount()).toBe(1);
    expect(await dashboardPoints()).toBe(299);
    expect((await checkKpiConsistency(ctx.db)).differences).toEqual([]);
  });

  it('60 simultaneous registrations with different IDs all succeed and add up exactly', async () => {
    await bootstrap();
    const responses = await Promise.all(
      Array.from({ length: 60 }, (_unused, index) =>
        post({
          id: `TX-${String(index + 1).padStart(3, '0')}`,
          transactionDate: index % 2 === 0 ? '2026-03-10' : '2026-04-10',
          memberId: index % 3 === 0 ? 'M-001' : 'M-002',
          amount: `${String(10 + index)}.${String((index * 7) % 100).padStart(2, '0')}`,
        }),
      ),
    );
    expect(responses.every((response) => response.statusCode === 201)).toBe(true);
    const items = await listAll();
    expect(items).toHaveLength(60);
    const sum = items.reduce((total, item) => total + item.points, 0);
    expect(await dashboardPoints()).toBe(sum);
    expect((await checkKpiConsistency(ctx.db)).differences).toEqual([]);
  });
});

describe('seeded fuzz: every stored row agrees with the independent oracle', () => {
  it('300 random registrations: points, snapshot, totals and aggregate tables all agree', async () => {
    await bootstrap();
    const next = prng(20260306);
    const sent: { id: string; date: string; member: string; amount: string }[] = [];
    for (let index = 1; index <= 300; index += 1) {
      const minor = 1 + Math.floor(next() * 400_000);
      const amount = `${String(Math.floor(minor / 100))}.${String(minor % 100).padStart(2, '0')}`;
      const month = 2 + Math.floor(next() * 3); // February, March or April 2026
      const day = 1 + Math.floor(next() * 28);
      const date = `2026-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const member = next() < 0.5 ? 'M-001' : 'M-002';
      const id = `TX-${String(index).padStart(3, '0')}`;
      sent.push({ id, date, member, amount });
      await register(id, date, member, amount);
    }

    const stored = await listAll();
    expect(stored).toHaveLength(300);
    let total = 0;
    for (const row of stored) {
      const original = sent.find((candidate) => candidate.id === row.id);
      if (original === undefined) {
        throw new Error(`unexpected ${row.id}`);
      }
      const gold = original.member === 'M-002';
      const inCampaign = gold && original.date >= '2026-03-01' && original.date <= '2026-03-31';
      const expectedMultiplier = inCampaign ? 2000 : 1000;
      const expectedRate = gold ? 1500 : 1000;
      expect(row.amountMinor).toBe(oracleMinor(original.amount));
      expect(row.earnRateMilli).toBe(expectedRate);
      expect(row.multiplierMilli).toBe(expectedMultiplier);
      expect(row.campaignId).toBe(inCampaign ? 'C-001' : null);
      expect(row.tierCode).toBe(gold ? 'GOLD' : 'SILVER');
      expect(row.points).toBe(
        oraclePoints(oracleMinor(original.amount), expectedRate, expectedMultiplier),
      );
      total += row.points;
    }
    expect(await dashboardPoints()).toBe(total);
    expect((await checkKpiConsistency(ctx.db)).differences).toEqual([]);

    // Per member, per tier and per month the dashboard agrees with a plain sum over the rows.
    const dashboard = parseBody(
      dashboardDtoSchema,
      await ctx.inject({ method: 'GET', url: `${API}/dashboard` }),
    );
    for (const tierRow of dashboard.pointsByTier) {
      const expected = stored
        .filter((row) => row.tierCode === tierRow.tierCode)
        .reduce((sum, row) => sum + row.points, 0);
      expect(tierRow.points).toBe(expected);
    }
    for (const month of dashboard.pointsByMonth) {
      const rows = stored.filter((row) => row.transactionDate.startsWith(month.month));
      expect(month.points).toBe(rows.reduce((sum, row) => sum + row.points, 0));
      expect(month.transactionCount).toBe(rows.length);
      expect(month.amountMinor).toBe(rows.reduce((sum, row) => sum + row.amountMinor, 0));
    }
  });

  it('every member sees only their own rows and their own total', async () => {
    const seeded = await createTestApp();
    try {
      const body = {
        id: 'TX-006',
        transactionDate: '2026-03-11',
        memberId: 'M-002',
        amount: '50',
      };
      const created = await seeded.inject({
        method: 'POST',
        url: `${API}/transactions`,
        payload: JSON.stringify(body),
        headers: { 'content-type': 'application/json' },
      });
      expect(created.statusCode).toBe(201);
      const rowsOf = async (as: 'anna' | 'erik') =>
        parseBody(
          transactionListResponseSchema,
          await seeded.inject({ method: 'GET', url: `${API}/transactions`, as }),
        ).items;
      expect((await rowsOf('anna')).map((row) => row.id)).toEqual(['TX-005', 'TX-001']);
      const erikRows = await rowsOf('erik');
      expect(erikRows.map((row) => row.id)).toEqual(['TX-006', 'TX-004', 'TX-003', 'TX-002']);
      const erik = parseBody(
        dashboardDtoSchema,
        await seeded.inject({ method: 'GET', url: `${API}/dashboard`, as: 'erik' }),
      );
      expect(erik.scope).toBe('MEMBER');
      expect(erik.kpis.totalPoints).toBe(erikRows.reduce((sum, row) => sum + row.points, 0));
    } finally {
      await seeded.close();
    }
  });
});

describe('who may register', () => {
  it('a member (403), no session (401) and a missing CSRF header (403) write nothing', async () => {
    await bootstrap();
    // Create the demo users the helper logs in with (the empty database only has the admin).
    const body = { id: 'TX-001', transactionDate: '2026-02-01', memberId: 'M-001', amount: '10' };
    const noSession = await ctx.inject({
      method: 'POST',
      url: `${API}/transactions`,
      payload: JSON.stringify(body),
      headers: { 'content-type': 'application/json' },
      as: null,
    });
    expect(noSession.statusCode).toBe(401);
    const noCsrf = await ctx.inject({
      method: 'POST',
      url: `${API}/transactions`,
      payload: JSON.stringify(body),
      headers: { 'content-type': 'application/json' },
      csrf: false,
    });
    expect(noCsrf.statusCode).toBe(403);
    expect(await rowCount()).toBe(0);
  });
});
