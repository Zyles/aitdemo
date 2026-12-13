import {
  campaignDtoSchema,
  memberDtoSchema,
  transactionDtoSchema,
  transactionListResponseSchema,
} from '@aitdemo/shared';
import { sql } from 'kysely';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { createTransactionsService } from '../src/modules/transactions/transactions.service.ts';
import { countTransactions } from '../src/modules/transactions/transactions.repository.ts';
import {
  API,
  createTestApp,
  errorBody,
  FIXED_NOW,
  fieldErrorKeys,
  parseBody,
  type TestContext,
} from './helpers.ts';

// The tests below register several transactions one after another, in order.
/* oxlint-disable no-await-in-loop */

let ctx: TestContext;

beforeEach(async () => {
  ctx = await createTestApp();
});

afterEach(async () => {
  await ctx.close();
});

const fresh = {
  id: 'TX-006',
  transactionDate: '2026-03-10',
  memberId: 'M-002',
  amount: '10',
};

function postTransaction(payload: unknown) {
  return ctx.inject({
    method: 'POST',
    url: `${API}/transactions`,
    payload: JSON.stringify(payload),
    headers: { 'content-type': 'application/json' },
  });
}

/** Every KPI aggregate row, so a test can prove that a request did not move any total. */
async function kpiSnapshot() {
  const tables = ['kpi_month_tier', 'kpi_member_month', 'kpi_member_total'] as const;
  const rows = await Promise.all(
    tables.map((table) => sql`select * from ${sql.table(table)} order by 1, 2, 3`.execute(ctx.db)),
  );
  return rows.map((result) => result.rows);
}

async function totalPoints(): Promise<number> {
  const row = await ctx.db
    .selectFrom('transactions')
    .select((eb) => eb.fn.sum<number>('points').as('total'))
    .executeTakeFirstOrThrow();
  return row.total;
}

describe('POST /transactions: happy paths and the stored snapshot', () => {
  it('registers a Silver transaction at the base rate', async () => {
    const response = await postTransaction({
      id: 'TX-006',
      transactionDate: '2026-01-20',
      memberId: 'M-001',
      amount: '250.50',
    });
    expect(response.statusCode).toBe(201);
    const dto = parseBody(transactionDtoSchema, response);
    expect(dto).toEqual({
      id: 'TX-006',
      transactionDate: '2026-01-20',
      memberId: 'M-001',
      memberName: 'Anna Svensson',
      tierCode: 'SILVER',
      tierName: 'Silver',
      amountMinor: 25050,
      earnRateMilli: 1000,
      campaignId: null,
      campaignName: null,
      multiplierMilli: 1000,
      points: 250,
      createdAt: FIXED_NOW.toISOString(),
    });
    const row = await ctx.db
      .selectFrom('transactions')
      .selectAll()
      .where('transaction_id', '=', 'TX-006')
      .executeTakeFirstOrThrow();
    // The stored row holds plain integers (the internal key 6 is the sixth row, and it is never
    // in the JSON); the public ID is the text the caller sent.
    expect(row).toEqual({
      id: 6,
      transaction_id: 'TX-006',
      transaction_date: '2026-01-20',
      member_id: 1,
      tier_code: 'SILVER',
      amount_minor: 25050,
      earn_rate_milli: 1000,
      campaign_id: null,
      multiplier_milli: 1000,
      points: 250,
      created_at: FIXED_NOW.toISOString(),
    });
    const fetched = await ctx.inject({ method: 'GET', url: `${API}/transactions/TX-006` });
    expect(parseBody(transactionDtoSchema, fetched)).toEqual(dto);
  });

  it.each([
    {
      date: '2026-02-28',
      campaignId: null,
      storedCampaign: null,
      multiplierMilli: 1000,
      points: 150,
    },
    {
      date: '2026-03-01',
      campaignId: 'C-001',
      storedCampaign: 1,
      multiplierMilli: 2000,
      points: 300,
    },
    {
      date: '2026-03-31',
      campaignId: 'C-001',
      storedCampaign: 1,
      multiplierMilli: 2000,
      points: 300,
    },
    {
      date: '2026-04-01',
      campaignId: null,
      storedCampaign: null,
      multiplierMilli: 1000,
      points: 150,
    },
  ])('Gold on $date: campaign $campaignId, $points points', async (row) => {
    const response = await postTransaction({
      id: 'TX-100',
      transactionDate: row.date,
      memberId: 'M-002',
      amount: '100',
    });
    expect(response.statusCode).toBe(201);
    const dto = parseBody(transactionDtoSchema, response);
    expect(dto.campaignId).toBe(row.campaignId);
    expect(dto.multiplierMilli).toBe(row.multiplierMilli);
    expect(dto.points).toBe(row.points);
    const stored = await ctx.db
      .selectFrom('transactions')
      .select(['campaign_id', 'multiplier_milli', 'earn_rate_milli', 'tier_code', 'points'])
      .where('transaction_id', '=', 'TX-100')
      .executeTakeFirstOrThrow();
    expect(stored).toEqual({
      campaign_id: row.storedCampaign,
      multiplier_milli: row.multiplierMilli,
      earn_rate_milli: 1500,
      tier_code: 'GOLD',
      points: row.points,
    });
  });
});

describe('POST /transactions: validation', () => {
  const valid = { id: 'TX-006', transactionDate: '2026-02-15', memberId: 'M-001', amount: '100' };

  it.each([
    { name: 'missing ID', payload: { ...valid, id: undefined }, field: 'id' },
    { name: 'blank ID', payload: { ...valid, id: '' }, field: 'id' },
    { name: 'ID with a space', payload: { ...valid, id: 'TX 006' }, field: 'id' },
    { name: 'ID starting with a dash', payload: { ...valid, id: '-006' }, field: 'id' },
    { name: 'ID of 65 characters', payload: { ...valid, id: 'A'.repeat(65) }, field: 'id' },
    { name: 'numeric ID', payload: { ...valid, id: 6 }, field: 'id' },
    {
      name: 'missing date',
      payload: { ...valid, transactionDate: undefined },
      field: 'transactionDate',
    },
    {
      name: 'bad date format',
      payload: { ...valid, transactionDate: '2026-3-1' },
      field: 'transactionDate',
    },
    {
      name: 'impossible date',
      payload: { ...valid, transactionDate: '2026-02-30' },
      field: 'transactionDate',
    },
    { name: 'missing member', payload: { ...valid, memberId: undefined }, field: 'memberId' },
    { name: 'unknown member', payload: { ...valid, memberId: 'M-999' }, field: 'memberId' },
    { name: 'missing amount', payload: { ...valid, amount: undefined }, field: 'amount' },
    { name: 'zero amount', payload: { ...valid, amount: '0' }, field: 'amount' },
    { name: 'negative amount', payload: { ...valid, amount: '-1' }, field: 'amount' },
    { name: '3 decimals', payload: { ...valid, amount: '1.234' }, field: 'amount' },
    { name: 'non-numeric amount', payload: { ...valid, amount: 'abc' }, field: 'amount' },
    { name: 'decimal comma', payload: { ...valid, amount: '1,5' }, field: 'amount' },
    { name: 'numeric (non-string) amount', payload: { ...valid, amount: 100 }, field: 'amount' },
    { name: 'amount too large', payload: { ...valid, amount: '10000000.01' }, field: 'amount' },
  ])('$name: 400 with fieldErrors.$field, nothing written', async ({ payload, field }) => {
    const before = await countTransactions(ctx.db);
    const response = await postTransaction(payload);
    expect(response.statusCode).toBe(400);
    const body = errorBody(response);
    expect(body.error.code).toBe('VALIDATION_ERROR');
    expect(fieldErrorKeys(response)).toEqual([field]);
    expect(body.error.fieldErrors?.[field]?.length).toBeGreaterThan(0);
    expect(await countTransactions(ctx.db)).toBe(before);
  });

  it('explains a numeric amount and an unknown member', async () => {
    const numeric = errorBody(await postTransaction({ ...valid, amount: 99.99 }));
    expect(numeric.error.fieldErrors).toEqual({ amount: ['Amount must be a string'] });
    const unknown = errorBody(await postTransaction({ ...valid, memberId: 'M-999' }));
    expect(unknown.error.fieldErrors).toEqual({ memberId: ['Member M-999 does not exist'] });
  });

  it('rejects a missing body', async () => {
    const response = await ctx.inject({ method: 'POST', url: `${API}/transactions` });
    expect(response.statusCode).toBe(400);
    expect(errorBody(response).error.code).toBe('VALIDATION_ERROR');
  });
});

describe('POST /transactions: idempotency by transaction ID (SPEC section 22)', () => {
  const tx004 = {
    id: 'TX-004',
    transactionDate: '2026-03-10',
    memberId: 'M-002',
    amount: '99.99',
  };

  it('a new ID is a 201 without the replay header', async () => {
    const response = await postTransaction(fresh);
    expect(response.statusCode).toBe(201);
    expect(response.headers['idempotent-replayed']).toBeUndefined();
  });

  it('the same request again is a 200 with Idempotent-Replayed and the identical body', async () => {
    const first = await postTransaction(fresh);
    const kpiAfterFirst = await kpiSnapshot();
    const countAfterFirst = await countTransactions(ctx.db);
    const pointsAfterFirst = await totalPoints();
    const second = await postTransaction(fresh);
    expect(second.statusCode).toBe(200);
    expect(second.headers['idempotent-replayed']).toBe('true');
    expect(second.body).toBe(first.body);
    expect(await countTransactions(ctx.db)).toBe(countAfterFirst);
    expect(await totalPoints()).toBe(pointsAfterFirst);
    expect(await kpiSnapshot()).toEqual(kpiAfterFirst);
    // And again, and again: every repeat is the same answer.
    const third = await postTransaction(fresh);
    expect([third.statusCode, third.body]).toEqual([200, first.body]);
  });

  it('a replay of a seeded transaction returns it untouched and writes nothing', async () => {
    const before = await countTransactions(ctx.db);
    const kpiBefore = await kpiSnapshot();
    const replay = await postTransaction(tx004);
    expect(replay.statusCode).toBe(200);
    expect(replay.headers['idempotent-replayed']).toBe('true');
    expect(parseBody(transactionDtoSchema, replay)).toMatchObject({
      id: 'TX-004',
      points: 299,
      campaignId: 'C-001',
      multiplierMilli: 2000,
    });
    expect(await countTransactions(ctx.db)).toBe(before);
    expect(await kpiSnapshot()).toEqual(kpiBefore);
    const read = await ctx.inject({ method: 'GET', url: `${API}/transactions/TX-004` });
    expect(replay.body).toBe(read.body);
  });

  it.each([
    ['100', '100.00'],
    ['100', '100.0'],
    ['100.5', '100.50'],
    ['99.99', '99.99'],
  ])('the amount %s and %s are the same purchase (compared in öre)', async (first, again) => {
    const payload = { ...fresh, amount: first };
    expect((await postTransaction(payload)).statusCode).toBe(201);
    const replay = await postTransaction({ ...payload, amount: again });
    expect(replay.statusCode).toBe(200);
  });

  it('a replay never recalculates: after a tier change it returns the original points', async () => {
    const payload = {
      id: 'TX-700',
      transactionDate: '2026-02-20',
      memberId: 'M-001',
      amount: '100',
    };
    const first = await postTransaction(payload);
    expect(parseBody(transactionDtoSchema, first)).toMatchObject({
      tierCode: 'SILVER',
      earnRateMilli: 1000,
      points: 100,
    });
    const promoted = await ctx.inject({
      method: 'PATCH',
      url: `${API}/members/M-001`,
      payload: { tierCode: 'GOLD' },
    });
    expect(promoted.statusCode).toBe(200);
    // A new transaction now earns Gold points, the replay still answers with the Silver snapshot.
    const replay = await postTransaction(payload);
    expect(replay.statusCode).toBe(200);
    expect(replay.body).toBe(first.body);
    expect(parseBody(transactionDtoSchema, replay)).toMatchObject({
      tierCode: 'SILVER',
      points: 100,
    });
    const other = await postTransaction({ ...payload, id: 'TX-701' });
    expect(parseBody(transactionDtoSchema, other)).toMatchObject({ tierCode: 'GOLD', points: 150 });
  });

  it('a replay after the campaign was switched off still returns the campaign points', async () => {
    const off = await ctx.inject({
      method: 'PATCH',
      url: `${API}/campaigns/C-001`,
      payload: { active: false },
    });
    expect(off.statusCode).toBe(200);
    const replay = await postTransaction(tx004);
    expect(replay.statusCode).toBe(200);
    expect(parseBody(transactionDtoSchema, replay)).toMatchObject({
      campaignId: 'C-001',
      points: 299,
    });
    // A new registration on the same day no longer earns the bonus.
    const fresh2 = await postTransaction({ ...tx004, id: 'TX-702' });
    expect(parseBody(transactionDtoSchema, fresh2)).toMatchObject({
      campaignId: null,
      points: 149,
    });
  });

  it('a replay keeps the original createdAt', async () => {
    let tick = 0;
    // The clock keeps ticking (it is read before the insert), but a replay returns the stored row.
    const service = createTransactionsService(ctx.db, {
      now: () => new Date(Date.UTC(2027, 0, 1, 0, 0, tick++)),
    });
    const input = { id: 'TX-800', transactionDate: '2026-03-10', memberId: 2, amount: '10' };
    const first = await service.create(input);
    const again = await service.create(input);
    expect([first.replayed, again.replayed]).toEqual([false, true]);
    expect(again.transaction).toEqual(first.transaction);
    expect(first.transaction.createdAt).toBe('2027-01-01T00:00:00.000Z');
    expect(again.transaction.createdAt).toBe('2027-01-01T00:00:00.000Z');
    expect(tick).toBeGreaterThan(0);
  });

  it.each([
    { what: 'member', patch: { memberId: 'M-001' } },
    { what: 'date', patch: { transactionDate: '2026-03-11' } },
    { what: 'date (other month)', patch: { transactionDate: '2026-02-10' } },
    { what: 'amount', patch: { amount: '99.98' } },
    { what: 'amount (more)', patch: { amount: '100' } },
    {
      what: 'everything',
      patch: { memberId: 'M-001', transactionDate: '2026-02-01', amount: '1' },
    },
  ])(
    'the same ID with another $what is a 409 TRANSACTION_ID_REUSED and writes nothing',
    async ({ patch }) => {
      const before = await countTransactions(ctx.db);
      const pointsBefore = await totalPoints();
      const kpiBefore = await kpiSnapshot();
      const response = await postTransaction({ ...tx004, ...patch });
      expect(response.statusCode).toBe(409);
      expect(response.headers['idempotent-replayed']).toBeUndefined();
      expect(errorBody(response)).toEqual({
        error: {
          code: 'TRANSACTION_ID_REUSED',
          message: 'Transaction ID TX-004 was already used for a different transaction',
          fieldErrors: {
            id: ['Transaction ID TX-004 was already used for a different transaction'],
          },
        },
      });
      expect(await countTransactions(ctx.db)).toBe(before);
      expect(await totalPoints()).toBe(pointsBefore);
      expect(await kpiSnapshot()).toEqual(kpiBefore);
      const original = parseBody(
        transactionDtoSchema,
        await ctx.inject({ method: 'GET', url: `${API}/transactions/TX-004` }),
      );
      expect([original.amountMinor, original.points, original.memberId]).toEqual([
        9999,
        299,
        'M-002',
      ]);
    },
  );

  it('validates first: a replay that is now invalid is a 400, not a 200 or 409', async () => {
    const before = await countTransactions(ctx.db);
    const badAmount = await postTransaction({ ...tx004, amount: '1.234' });
    expect([badAmount.statusCode, fieldErrorKeys(badAmount)]).toEqual([400, ['amount']]);
    const unknownMember = await postTransaction({ ...tx004, memberId: 'M-999' });
    expect([unknownMember.statusCode, fieldErrorKeys(unknownMember)]).toEqual([400, ['memberId']]);
    const badDate = await postTransaction({ ...tx004, transactionDate: '2026-02-30' });
    expect([badDate.statusCode, fieldErrorKeys(badDate)]).toEqual([400, ['transactionDate']]);
    expect(await countTransactions(ctx.db)).toBe(before);
  });

  it('the rejected 409 does not use up the ID: a different ID still registers', async () => {
    expect((await postTransaction({ ...tx004, amount: '1' })).statusCode).toBe(409);
    const next = await postTransaction({ ...tx004, id: 'TX-004-B', amount: '1' });
    expect(next.statusCode).toBe(201);
    expect(await countTransactions(ctx.db)).toBe(6);
  });

  it('concurrent POSTs with one ID and two different amounts: one row, the rest 200 or 409', async () => {
    const amounts = ['1', '2', '1', '2', '1', '2'];
    const responses = await Promise.all(
      amounts.map((amount) => postTransaction({ ...fresh, id: 'RACE-1', amount })),
    );
    const created = responses.filter((r) => r.statusCode === 201);
    expect(created).toHaveLength(1);
    const [first] = created;
    if (first === undefined) {
      throw new Error('Expected one created transaction');
    }
    const winner = parseBody(transactionDtoSchema, first);
    const accepted = responses.filter((r) => r.statusCode === 200 || r.statusCode === 201);
    const rejected = responses.filter((r) => r.statusCode === 409);
    expect([accepted.length, rejected.length]).toEqual([3, 3]);
    // Everyone who got an answer got the winner's transaction.
    expect(accepted.map((r) => parseBody(transactionDtoSchema, r))).toEqual(
      accepted.map(() => winner),
    );
    expect(rejected.map((r) => errorBody(r).error.code)).toEqual(
      rejected.map(() => 'TRANSACTION_ID_REUSED'),
    );
    // The rejected ones are exactly the requests with the other amount.
    const winningAmount = winner.amountMinor === 100 ? '1' : '2';
    const rejectedAmounts = responses.flatMap((r, index) =>
      r.statusCode === 409 ? [amounts[index]] : [],
    );
    expect(rejectedAmounts).toEqual(rejectedAmounts.map(() => (winningAmount === '1' ? '2' : '1')));
    expect(await countTransactions(ctx.db)).toBe(6);
  });

  it('only an admin can register or replay: a member user gets 403 and nothing happens', async () => {
    const before = await countTransactions(ctx.db);
    const response = await ctx.inject({
      method: 'POST',
      url: `${API}/transactions`,
      as: 'anna',
      payload: { ...fresh, memberId: 'M-001' },
    });
    expect(response.statusCode).toBe(403);
    const replay = await ctx.inject({
      method: 'POST',
      url: `${API}/transactions`,
      as: 'erik',
      payload: tx004,
    });
    expect(replay.statusCode).toBe(403);
    expect(await countTransactions(ctx.db)).toBe(before);
  });
});

describe('sequential IDs of members and campaigns', () => {
  it('generates M-003 and C-002 for new members and campaigns', async () => {
    const member = await ctx.inject({
      method: 'POST',
      url: `${API}/members`,
      payload: { name: 'Karin Holm', tierCode: 'GOLD' },
    });
    expect(member.statusCode).toBe(201);
    expect(parseBody(memberDtoSchema, member).id).toBe('M-003');
    const campaign = await ctx.inject({
      method: 'POST',
      url: `${API}/campaigns`,
      payload: {
        name: 'Summer',
        startDate: '2026-06-01',
        endDate: '2026-08-31',
        multiplierMilli: 1500,
        tierCodes: ['SILVER', 'GOLD'],
      },
    });
    expect(campaign.statusCode).toBe(201);
    expect(parseBody(campaignDtoSchema, campaign).id).toBe('C-002');
  });

  it('keeps the internal key in registration order whatever the caller IDs are', async () => {
    for (const id of ['Z-9', 'A-1', 'TX-001-again']) {
      const response = await postTransaction({ ...fresh, id });
      expect(response.statusCode).toBe(201);
    }
    const rows = await ctx.db
      .selectFrom('transactions')
      .select(['id', 'transaction_id'])
      .where('id', '>', 5)
      .orderBy('id')
      .execute();
    expect(rows).toEqual([
      { id: 6, transaction_id: 'Z-9' },
      { id: 7, transaction_id: 'A-1' },
      { id: 8, transaction_id: 'TX-001-again' },
    ]);
  });

  it('a 409 or a rejected request writes nothing; a replay adds no row (it may skip a number)', async () => {
    expect((await postTransaction({ ...fresh, id: 'TX-003' })).statusCode).toBe(409);
    expect((await postTransaction({ ...fresh, memberId: 'M-999' })).statusCode).toBe(400);
    expect(
      (
        await postTransaction({
          ...fresh,
          id: 'TX-003',
          transactionDate: '2026-02-15',
          memberId: 'M-002',
          amount: '99',
        })
      ).statusCode,
    ).toBe(200);
    const created = await postTransaction({ ...fresh, id: 'AFTER' });
    expect(created.statusCode).toBe(201);
    const row = await ctx.db
      .selectFrom('transactions')
      .select('id')
      .where('transaction_id', '=', 'AFTER')
      .executeTakeFirstOrThrow();
    // The refused insert of the replay used up key 6 (SPEC section 22); it is a harmless gap.
    expect(row.id).toBeGreaterThan(5);
    expect(await ctx.db.selectFrom('transactions').select('id').execute()).toHaveLength(6);
  });

  it('stores long and unusual caller IDs as given', async () => {
    for (const id of ['TX-1000', 'receipt/2026/0001', 'a.b_c:d-e', 'A'.repeat(64), '7']) {
      const response = await postTransaction({ ...fresh, id });
      expect(response.statusCode).toBe(201);
      expect(parseBody(transactionDtoSchema, response).id).toBe(id);
      const read = await ctx.inject({
        method: 'GET',
        url: `${API}/transactions/${encodeURIComponent(id)}`,
      });
      expect(parseBody(transactionDtoSchema, read).id).toBe(id);
    }
  });
});

describe('GET /transactions', () => {
  it('lists the same date in registration order, newest first, whatever the IDs say', async () => {
    for (const id of ['Z-1', 'A-1', 'M-1']) {
      const created = await postTransaction({
        id,
        transactionDate: '2026-12-01',
        memberId: 'M-001',
        amount: '1',
      });
      expect(created.statusCode).toBe(201);
    }
    const { items } = parseBody(
      transactionListResponseSchema,
      await ctx.inject({ method: 'GET', url: `${API}/transactions` }),
    );
    expect(items.slice(0, 3).map((tx) => tx.id)).toEqual(['M-1', 'A-1', 'Z-1']);
    // A replay of the oldest does not move it: nothing was written.
    await postTransaction({
      id: 'Z-1',
      transactionDate: '2026-12-01',
      memberId: 'M-001',
      amount: '1',
    });
    const again = parseBody(
      transactionListResponseSchema,
      await ctx.inject({ method: 'GET', url: `${API}/transactions` }),
    );
    expect(again.items.slice(0, 3).map((tx) => tx.id)).toEqual(['M-1', 'A-1', 'Z-1']);
  });

  it('filters by member and by an inclusive date range', async () => {
    const byMember = parseBody(
      transactionListResponseSchema,
      await ctx.inject({ method: 'GET', url: `${API}/transactions?memberId=M-001` }),
    );
    expect(byMember.items.map((tx) => tx.id)).toEqual(['TX-005', 'TX-001']);
    const byDate = parseBody(
      transactionListResponseSchema,
      await ctx.inject({
        method: 'GET',
        url: `${API}/transactions?dateFrom=2026-03-10&dateTo=2026-03-10`,
      }),
    );
    expect(byDate.items.map((tx) => tx.id)).toEqual(['TX-005', 'TX-004']);
    const before = parseBody(
      transactionListResponseSchema,
      await ctx.inject({ method: 'GET', url: `${API}/transactions?dateTo=2026-02-28` }),
    );
    expect(before.items).toHaveLength(3);
    const unknownMember = parseBody(
      transactionListResponseSchema,
      await ctx.inject({ method: 'GET', url: `${API}/transactions?memberId=M-404` }),
    );
    expect(unknownMember.items).toEqual([]);
  });

  it('rejects invalid query parameters with fieldErrors', async () => {
    const inverted = await ctx.inject({
      method: 'GET',
      url: `${API}/transactions?dateFrom=2026-04-01&dateTo=2026-03-01`,
    });
    expect(inverted.statusCode).toBe(400);
    expect(fieldErrorKeys(inverted)).toEqual(['dateTo']);
    const badDate = await ctx.inject({
      method: 'GET',
      url: `${API}/transactions?dateFrom=2026-02-30`,
    });
    expect(fieldErrorKeys(badDate)).toEqual(['dateFrom']);
  });

  it('returns 404 NOT_FOUND for an unknown transaction', async () => {
    const response = await ctx.inject({ method: 'GET', url: `${API}/transactions/TX-404` });
    expect(response.statusCode).toBe(404);
    expect(errorBody(response)).toEqual({
      error: { code: 'NOT_FOUND', message: 'Transaction TX-404 was not found' },
    });
  });
});
