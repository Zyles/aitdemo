import {
  campaignDtoSchema,
  memberDtoSchema,
  transactionDtoSchema,
  transactionListResponseSchema,
} from '@aitdemo/shared';
import { sql } from 'kysely';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { TEST_SCRYPT_PARAMS } from '../src/auth/password.ts';
import type { AppDb } from '../src/db/types.ts';
import { createAuthService } from '../src/modules/auth/auth.service.ts';
import { createCampaignsService } from '../src/modules/campaigns/campaigns.service.ts';
import { createMembersService } from '../src/modules/members/members.service.ts';
import { insertTiers } from '../src/modules/tiers/tiers.repository.ts';
import { createTransactionsService } from '../src/modules/transactions/transactions.service.ts';
import {
  API,
  createTestApp,
  createTestDb,
  errorBody,
  fixedClock,
  parseBody,
  readHighWaterMark,
  type TestContext,
} from './helpers.ts';

/**
 * SPEC sections 5 and 22: AUTOINCREMENT keys. A transaction has an internal key too, but its
 * public ID is the one the caller sends.
 */

/** Sets SQLite's high-water mark for a table (only tests do this). */
async function setHighWaterMark(db: AppDb, table: string, seq: number): Promise<void> {
  const updated = await sql`update sqlite_sequence set seq = ${seq} where name = ${table}`.execute(
    db,
  );
  if (updated.numAffectedRows === 0n) {
    await sql`insert into sqlite_sequence (name, seq) values (${table}, ${seq})`.execute(db);
  }
}

describe('a fresh database', () => {
  let db: AppDb;

  beforeEach(async () => {
    db = await createTestDb();
  });

  afterEach(async () => {
    await db.destroy();
  });

  it('starts every sequence at 1 and reading the high-water mark writes nothing', async () => {
    const marks = await Promise.all(
      (['transaction', 'member', 'campaign', 'user'] as const).map((entity) =>
        readHighWaterMark(db, entity),
      ),
    );
    expect(marks).toEqual([0, 0, 0, 0]);
    expect((await sql`select * from sqlite_sequence`.execute(db)).rows).toEqual([]);
  });

  it('lets SQLite number members, campaigns and users: 1, 2, 3', async () => {
    await db
      .insertInto('tiers')
      .values({ code: 'GOLD', name: 'Gold', earn_rate_milli: 1500, sort_order: 1 })
      .execute();
    const members = createMembersService(db, { now: fixedClock });
    expect((await members.create({ name: 'A', tierCode: 'GOLD' })).id).toBe('M-001');
    expect((await members.create({ name: 'B', tierCode: 'GOLD' })).id).toBe('M-002');
    const campaigns = createCampaignsService(db);
    const campaign = await campaigns.create({
      name: 'X',
      startDate: '2026-01-01',
      endDate: '2026-01-31',
      multiplierMilli: 2000,
      tierCodes: ['GOLD'],
    });
    expect(campaign.id).toBe('C-001');
    const auth = createAuthService(db, { passwordParams: TEST_SCRYPT_PARAMS });
    const user = await auth.createUser({
      username: 'u',
      displayName: 'U',
      password: 'pw',
      role: 'MEMBER',
      memberId: 2,
    });
    expect(user.id).toBe('U-001');
    expect(await readHighWaterMark(db, 'member')).toBe(2);
  });
});

describe('sequences over HTTP (seeded shop)', () => {
  let ctx: TestContext;

  beforeEach(async () => {
    ctx = await createTestApp();
  });

  afterEach(async () => {
    await ctx.close();
  });

  async function internalKey(transactionId: string): Promise<number> {
    const row = await ctx.db
      .selectFrom('transactions')
      .select('id')
      .where('transaction_id', '=', transactionId)
      .executeTakeFirstOrThrow();
    return row.id;
  }

  async function createMember(name: string): Promise<string> {
    const response = await ctx.inject({
      method: 'POST',
      url: `${API}/members`,
      payload: { name, tierCode: 'SILVER' },
    });
    expect(response.statusCode).toBe(201);
    return parseBody(memberDtoSchema, response).id;
  }

  it('never reuses the number of a deleted member, not even the newest one', async () => {
    expect(await createMember('Third')).toBe('M-003');
    const deleted = await ctx.inject({ method: 'DELETE', url: `${API}/members/M-003` });
    expect(deleted.statusCode).toBe(204);
    expect(await createMember('Fourth')).toBe('M-004');
    const gone = await ctx.inject({ method: 'GET', url: `${API}/members/M-003` });
    expect(gone.statusCode).toBe(404);
  });

  it('does not consume a number when the insert itself is rolled back', async () => {
    // A failure after the row was inserted (the KPI upsert): the whole DB transaction rolls back,
    // including SQLite's update of the high-water mark.
    await sql`create trigger test_fail before update on kpi_member_total
      begin select raise(abort, 'simulated failure'); end`.execute(ctx.db);
    await expect(
      createTransactionsService(ctx.db, { now: fixedClock }).create({
        id: 'TX-050',
        transactionDate: '2026-03-15',
        memberId: 2,
        amount: '10.00',
      }),
    ).rejects.toThrow('simulated failure');
    await sql`drop trigger test_fail`.execute(ctx.db);
    expect(await readHighWaterMark(ctx.db, 'transaction')).toBe(5);
    const retry = await ctx.inject({
      method: 'POST',
      url: `${API}/transactions`,
      payload: { id: 'TX-050', transactionDate: '2026-03-15', memberId: 'M-002', amount: '10.00' },
    });
    expect(retry.statusCode).toBe(201);
    expect(await internalKey('TX-050')).toBe(6);
  });

  it('a replay adds no row and leaves the original key; its refused insert may skip a number', async () => {
    const payload = {
      id: 'TX-005',
      transactionDate: '2026-03-10',
      memberId: 'M-001',
      amount: '100',
    };
    const before = await ctx.db.selectFrom('transactions').select('id').execute();
    const replay = await ctx.inject({ method: 'POST', url: `${API}/transactions`, payload });
    expect(replay.statusCode).toBe(200);
    expect(await ctx.db.selectFrom('transactions').select('id').execute()).toEqual(before);
    expect(await internalKey('TX-005')).toBe(5);
    // INSERT ... ON CONFLICT DO NOTHING uses up one key even when it writes nothing: a gap in
    // an internal number nobody sees (SPEC section 22). The next new transaction is above it.
    const next = await ctx.inject({
      method: 'POST',
      url: `${API}/transactions`,
      payload: { ...payload, id: 'TX-006' },
    });
    expect(next.statusCode).toBe(201);
    expect(await internalKey('TX-006')).toBeGreaterThan(5);
  });

  it('a refused request (409) still rolls its key back', async () => {
    const conflicting = await ctx.inject({
      method: 'POST',
      url: `${API}/transactions`,
      payload: { id: 'TX-005', transactionDate: '2026-03-10', memberId: 'M-001', amount: '1' },
    });
    expect(conflicting.statusCode).toBe(409);
    expect(await readHighWaterMark(ctx.db, 'transaction')).toBe(5);
  });

  it('has no 999,999,999 cap on the internal transaction key: it runs on as a 64-bit number', async () => {
    // Far past the display range of members and campaigns, and past 32 bits.
    await setHighWaterMark(ctx.db, 'transactions', 5_000_000_000);
    const payload = { transactionDate: '2026-03-10', memberId: 'M-002', amount: '1' };
    const first = await ctx.inject({
      method: 'POST',
      url: `${API}/transactions`,
      payload: { ...payload, id: 'BIG-1' },
    });
    expect(first.statusCode).toBe(201);
    expect(await internalKey('BIG-1')).toBe(5_000_000_001);
    // The numbers are internal: the response carries the caller's ID only.
    expect(JSON.stringify(first.json())).not.toContain('5000000001');
    const replay = await ctx.inject({
      method: 'POST',
      url: `${API}/transactions`,
      payload: { ...payload, id: 'BIG-1' },
    });
    expect(replay.statusCode).toBe(200);
  });

  it('has no cap on members, campaigns and users: the ID just gets longer', async () => {
    await setHighWaterMark(ctx.db, 'members', 999_999_999);
    const member = await ctx.inject({
      method: 'POST',
      url: `${API}/members`,
      payload: { name: 'Past a billion', tierCode: 'SILVER' },
    });
    expect(member.statusCode).toBe(201);
    expect(parseBody(memberDtoSchema, member).id).toBe('M-1000000000');
    const fetched = await ctx.inject({ method: 'GET', url: `${API}/members/M-1000000000` });
    expect(fetched.statusCode).toBe(200);

    await setHighWaterMark(ctx.db, 'campaigns', 5_000_000_000);
    const campaign = await ctx.inject({
      method: 'POST',
      url: `${API}/campaigns`,
      payload: {
        name: 'Far out',
        startDate: '2026-06-01',
        endDate: '2026-06-30',
        multiplierMilli: 1500,
        tierCodes: ['GOLD'],
      },
    });
    expect(parseBody(campaignDtoSchema, campaign).id).toBe('C-5000000001');

    await setHighWaterMark(ctx.db, 'users', 999_999_999);
    await createAuthService(ctx.db, { passwordParams: TEST_SCRYPT_PARAMS }).createUser({
      username: 'past-a-billion',
      displayName: 'Past a billion',
      password: 'pw',
      role: 'ADMIN',
      memberId: null,
    });
    const user = await ctx.db
      .selectFrom('users')
      .select('id')
      .where('username', '=', 'past-a-billion')
      .executeTakeFirstOrThrow();
    expect(user.id).toBe(1_000_000_000);
  });
});

// Each step depends on the previous one: requests in these tests run one at a time, in order.
/* oxlint-disable no-await-in-loop */

describe('caller-supplied transaction IDs in any order', () => {
  let ctx: TestContext;

  afterEach(async () => {
    await ctx.close();
  });

  function post(id: string, amount: string, date = '2026-02-10') {
    return ctx.inject({
      method: 'POST',
      url: `${API}/transactions`,
      payload: { id, transactionDate: date, memberId: 'M-001', amount },
    });
  }

  async function listed() {
    const response = await ctx.inject({ method: 'GET', url: `${API}/transactions` });
    return parseBody(transactionListResponseSchema, response).items.map((tx) => [
      tx.id,
      tx.amountMinor,
      tx.points,
    ]);
  }

  async function keys() {
    return (
      await ctx.db
        .selectFrom('transactions')
        .select(['id', 'transaction_id'])
        .orderBy('id')
        .execute()
    ).map((row) => [row.id, row.transaction_id]);
  }

  it('fresh database: any IDs are accepted, the internal keys follow registration order', async () => {
    // Migrations only (plus the admin user, a tier and one member to register against).
    ctx = await createTestApp({ seed: false });
    await insertTiers(ctx.db, [
      { code: 'SILVER', name: 'Silver', earnRateMilli: 1000, sortOrder: 1 },
    ]);
    const member = await ctx.inject({
      method: 'POST',
      url: `${API}/members`,
      payload: { name: 'Anna Svensson', tierCode: 'SILVER' },
    });
    expect(parseBody(memberDtoSchema, member).id).toBe('M-001');

    expect((await post('TX-005', '100.00')).statusCode).toBe(201);
    const second = await post('TX-003', '50.00');
    expect(second.statusCode).toBe(201);
    expect(parseBody(transactionDtoSchema, second)).toMatchObject({ id: 'TX-003', points: 50 });
    expect((await post('POS-17-88231', '20.00')).statusCode).toBe(201);

    // The same day: the one registered last is listed first. The keys are 1, 2, 3 in that order.
    expect(await listed()).toEqual([
      ['POS-17-88231', 2000, 20],
      ['TX-003', 5000, 50],
      ['TX-005', 10000, 100],
    ]);
    expect(await keys()).toEqual([
      [1, 'TX-005'],
      [2, 'TX-003'],
      [3, 'POS-17-88231'],
    ]);
    for (const [id, points] of [
      ['TX-005', 100],
      ['TX-003', 50],
      ['POS-17-88231', 20],
    ] as const) {
      const response = await ctx.inject({ method: 'GET', url: `${API}/transactions/${id}` });
      expect(parseBody(transactionDtoSchema, response)).toMatchObject({ id, points });
    }

    // Repeats: the same details answer 200 and change nothing, other details are a 409.
    for (const [id, amount] of [
      ['TX-005', '100.00'],
      ['TX-003', '50'],
    ] as const) {
      expect((await post(id, amount)).statusCode).toBe(200);
      const other = await post(id, '1.00');
      expect(other.statusCode).toBe(409);
      expect(errorBody(other).error.code).toBe('TRANSACTION_ID_REUSED');
    }
    expect(await listed()).toHaveLength(3);
    // No row was added and none changed its key.
    expect(await keys()).toEqual([
      [1, 'TX-005'],
      [2, 'TX-003'],
      [3, 'POS-17-88231'],
    ]);
  });

  it('seeded database: TX-005 and TX-003 repeat as 200, with other details they are 409', async () => {
    ctx = await createTestApp();
    const before = await listed();
    const keysBefore = await keys();
    for (const [id, date, member, amount] of [
      ['TX-005', '2026-03-10', 'M-001', '100.00'],
      ['TX-003', '2026-02-15', 'M-002', '99'],
    ] as const) {
      const same = await ctx.inject({
        method: 'POST',
        url: `${API}/transactions`,
        payload: { id, transactionDate: date, memberId: member, amount },
      });
      expect(same.statusCode).toBe(200);
      const different = await post(id, '100.00');
      expect(different.statusCode).toBe(409);
      expect(errorBody(different).error).toMatchObject({
        code: 'TRANSACTION_ID_REUSED',
        message: `Transaction ID ${id} was already used for a different transaction`,
      });
    }
    expect(await listed()).toEqual(before);
    expect(await keys()).toEqual(keysBefore);
  });
});
