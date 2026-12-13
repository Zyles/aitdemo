import { parse, transactionDtoSchema, transactionListResponseSchema } from '@aitdemo/shared';
import { sql } from 'kysely';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { type Static, Type } from 'typebox';
import type { AppDb } from '../src/db/types.ts';
import {
  API,
  createTestApp,
  errorBody,
  fieldErrorKeys,
  parseBody,
  type TestContext,
} from './helpers.ts';

/**
 * Guards the ID design (SPEC sections 5 and 22): the database stores plain integer keys, the API
 * speaks display IDs for members and campaigns, and a transaction's public ID is the text the
 * caller sent (UNIQUE), never its integer key.
 */

/** Every ID and foreign-key-to-ID column, per table. */
const ID_COLUMNS: Record<string, readonly string[]> = {
  members: ['id'],
  campaigns: ['id'],
  transactions: ['id', 'member_id', 'campaign_id'],
  users: ['id', 'member_id'],
  sessions: ['user_id'],
  kpi_member_month: ['member_id'],
  kpi_member_total: ['member_id'],
};

const tableInfoSchema = Type.Array(Type.Object({ name: Type.String(), type: Type.String() }));

async function columnTypes(db: AppDb, table: string): Promise<Record<string, string>> {
  const result = await sql`pragma table_info(${sql.raw(table)})`.execute(db);
  const columns = parse(tableInfoSchema, result.rows);
  return Object.fromEntries(columns.map((column) => [column.name, column.type.toUpperCase()]));
}

const storedValueSchema = Type.Array(
  Type.Object({
    kind: Type.String(),
    value: Type.Union([Type.Number(), Type.String(), Type.Null()]),
  }),
);

/** `typeof(...)` and the raw value of one column, for every row. */
async function storedValues(
  db: AppDb,
  table: string,
  column: string,
): Promise<Static<typeof storedValueSchema>> {
  const result = await sql`select typeof(${sql.ref(column)}) as kind, ${sql.ref(column)} as value
    from ${sql.table(table)} where ${sql.ref(column)} is not null order by 2`.execute(db);
  return parse(storedValueSchema, result.rows);
}

let ctx: TestContext;

beforeEach(async () => {
  ctx = await createTestApp();
});

afterEach(async () => {
  await ctx.close();
});

describe('schema guard: IDs are stored as integers', () => {
  it('declares every ID and foreign key column as INTEGER', async () => {
    const tables = await sql`select name from sqlite_master where type = 'table'`.execute(ctx.db);
    const names = parse(Type.Array(Type.Object({ name: Type.String() })), tables.rows).map(
      (row) => row.name,
    );
    expect(names).toEqual(expect.arrayContaining(Object.keys(ID_COLUMNS)));

    const declared = await Promise.all(
      Object.entries(ID_COLUMNS).map(async ([table, columns]) => {
        const types = await columnTypes(ctx.db, table);
        return columns.map((column) => ({ table, column, type: types[column] }));
      }),
    );
    for (const entry of declared.flat()) {
      expect(entry).toEqual({ table: entry.table, column: entry.column, type: 'INTEGER' });
    }
  });

  it('uses AUTOINCREMENT integer IDs and has no counter table of its own', async () => {
    const result = await sql`select name, sql from sqlite_master where type = 'table'`.execute(
      ctx.db,
    );
    const tables = parse(
      Type.Array(Type.Object({ name: Type.String(), sql: Type.String() })),
      result.rows,
    );
    const names = tables.map((table) => table.name);
    expect(names).not.toContain('id_counters');
    expect(names).toContain('sqlite_sequence');
    for (const name of ['members', 'campaigns', 'transactions', 'users']) {
      const ddl = tables.find((table) => table.name === name)?.sql ?? '';
      expect({
        name,
        autoincrement: /"id" integer not null primary key autoincrement/i.test(ddl),
      }).toEqual({ name, autoincrement: true });
    }
    // SQLite's own high-water marks: keyed by table name, plain integers, no display prefixes.
    const sequences = await sql`select name, typeof(seq) as kind, seq from sqlite_sequence
      order by name`.execute(ctx.db);
    expect(sequences.rows).toEqual([
      { name: 'campaigns', kind: 'integer', seq: 1 },
      { name: 'members', kind: 'integer', seq: 2 },
      { name: 'transactions', kind: 'integer', seq: 5 },
      { name: 'users', kind: 'integer', seq: 3 },
    ]);
  });

  it('stores no letters or dashes in any ID value (seeded data)', async () => {
    const checks = await Promise.all(
      Object.entries(ID_COLUMNS).flatMap(([table, columns]) =>
        columns.map(async (column) => ({
          table,
          column,
          values: await storedValues(ctx.db, table, column),
        })),
      ),
    );
    for (const { values } of checks) {
      for (const { kind, value } of values) {
        expect(kind).toBe('integer');
        expect(String(value)).toMatch(/^\d+$/);
      }
    }
    expect(checks.find((c) => c.table === 'transactions' && c.column === 'id')?.values).toEqual(
      [1, 2, 3, 4, 5].map((value) => ({ kind: 'integer', value })),
    );
  });

  it('rejects a display ID written straight into an ID column', async () => {
    await expect(
      sql`insert into members (id, name, tier_code, created_at)
        values ('M-009', 'Text ID', 'SILVER', '2026-01-01')`.execute(ctx.db),
    ).rejects.toThrow(/datatype mismatch|CHECK constraint failed/);
  });
});

async function insertRaw(transactionId: unknown) {
  return sql`insert into transactions
    (transaction_id, transaction_date, member_id, tier_code, amount_minor, earn_rate_milli,
     multiplier_milli, points, created_at)
    values (${transactionId}, '2026-03-01', 1, 'SILVER', 100, 1000, 1000, 1, '2026-03-01')`.execute(
    ctx.db,
  );
}

describe('schema guard: the transaction ID column (SPEC section 22)', () => {
  it('is NOT NULL TEXT with a UNIQUE index, next to the internal integer key', async () => {
    const types = await columnTypes(ctx.db, 'transactions');
    expect(types.transaction_id).toBe('TEXT');
    expect(types.id).toBe('INTEGER');
    const result = await sql`select sql from sqlite_master where name = 'transactions'`.execute(
      ctx.db,
    );
    const ddl = parse(Type.Array(Type.Object({ sql: Type.String() })), result.rows)[0]?.sql ?? '';
    expect(ddl).toMatch(/"transaction_id" text not null unique/i);
    expect(ddl).toContain('transactions_transaction_id_format');
    const columns = await sql`pragma table_info(transactions)`.execute(ctx.db);
    const notNull = parse(
      Type.Array(Type.Object({ name: Type.String(), notnull: Type.Number() })),
      columns.rows,
    ).find((column) => column.name === 'transaction_id');
    expect(notNull?.notnull).toBe(1);
  });

  it.each([
    ['a duplicate', 'TX-001', /UNIQUE constraint failed: transactions.transaction_id/],
    ['an empty ID', '', /transactions_transaction_id_format/],
    ['65 characters', 'A'.repeat(65), /transactions_transaction_id_format/],
    ['a space', 'TX 009', /transactions_transaction_id_format/],
    ['a leading dash', '-TX9', /transactions_transaction_id_format/],
    ['a leading dot', '.TX9', /transactions_transaction_id_format/],
    ['a quote', "TX'9", /transactions_transaction_id_format/],
    ['a non-ASCII letter', 'TXé9', /transactions_transaction_id_format/],
    ['a newline', 'TX9\n', /transactions_transaction_id_format/],
    ['NULL', null, /NOT NULL constraint failed: transactions.transaction_id/],
  ])('the database refuses %s in transaction_id', async (_name, value, message) => {
    await expect(insertRaw(value)).rejects.toThrow(message);
  });

  it.each(['TX-009', 'a', 'A'.repeat(64), '7', 'x.y_z:w/v-u', 'tx-001'])(
    'the database accepts %j',
    async (value) => {
      await insertRaw(value);
      const row = await ctx.db
        .selectFrom('transactions')
        .select('transaction_id')
        .where('transaction_id', '=', value)
        .executeTakeFirst();
      expect(row).toEqual({ transaction_id: value });
    },
  );
});

const TRANSACTION_DTO_KEYS = [
  'id',
  'transactionDate',
  'memberId',
  'memberName',
  'tierCode',
  'tierName',
  'amountMinor',
  'earnRateMilli',
  'campaignId',
  'campaignName',
  'multiplierMilli',
  'points',
  'createdAt',
];

describe('schema guard: what the API shows', () => {
  it('returns the caller IDs for transactions and display IDs for members and campaigns', async () => {
    const response = await ctx.inject({ method: 'GET', url: `${API}/transactions` });
    const { items } = parseBody(transactionListResponseSchema, response);
    expect(items.map((tx) => tx.id).toSorted()).toEqual([
      'TX-001',
      'TX-002',
      'TX-003',
      'TX-004',
      'TX-005',
    ]);
    for (const tx of items) {
      expect(tx.memberId).toMatch(/^M-\d{3}$/);
      expect(tx.campaignId ?? 'C-000').toMatch(/^C-\d{3}$/);
    }
  });

  it('never shows the internal integer key, in a list, a read or a registration', async () => {
    const payload = {
      id: 'SHOP-1',
      transactionDate: '2026-03-01',
      memberId: 'M-001',
      amount: '10',
    };
    const created = await ctx.inject({ method: 'POST', url: `${API}/transactions`, payload });
    const read = await ctx.inject({ method: 'GET', url: `${API}/transactions/SHOP-1` });
    const list = await ctx.inject({ method: 'GET', url: `${API}/transactions` });
    const bodies = [
      parseBody(transactionDtoSchema, created),
      parseBody(transactionDtoSchema, read),
      ...parseBody(transactionListResponseSchema, list).items,
    ];
    for (const body of bodies) {
      expect(typeof body.id).toBe('string');
      expect(Object.keys(body).toSorted()).toEqual(TRANSACTION_DTO_KEYS.toSorted());
    }
    // No bare integer 6 anywhere in the JSON of the registration: the key it got is internal.
    expect(created.body).not.toMatch(/"(?:id|transactionId|key)":\s*6\b/);
  });

  it('trims the transaction ID: the stored and returned ID has no spaces', async () => {
    const response = await ctx.inject({
      method: 'POST',
      url: `${API}/transactions`,
      payload: {
        id: '  TX-0042  ',
        transactionDate: '2026-03-01',
        memberId: 'M-001',
        amount: '10',
      },
    });
    expect(parseBody(transactionDtoSchema, response).id).toBe('TX-0042');
    const row = await ctx.db
      .selectFrom('transactions')
      .select(['id', 'transaction_id', 'member_id'])
      .where('transaction_id', '=', 'TX-0042')
      .executeTakeFirst();
    expect(row).toEqual({ id: 6, transaction_id: 'TX-0042', member_id: 1 });
  });

  it('answers a malformed transaction ID or member ID with a 400 on that field', async () => {
    const cases = [
      { id: '', memberId: 'M-001', field: 'id' },
      { id: 'TX 008', memberId: 'M-001', field: 'id' },
      { id: '-008', memberId: 'M-001', field: 'id' },
      { id: 'A'.repeat(65), memberId: 'M-001', field: 'id' },
      { id: 'TX-008', memberId: 'M-000', field: 'memberId' },
      { id: 'TX-008', memberId: 'TX-001', field: 'memberId' },
      { id: 'TX-008', memberId: 'M-1000000000', field: 'memberId' },
    ];
    const responses = await Promise.all(
      cases.map(({ id, memberId }) =>
        ctx.inject({
          method: 'POST',
          url: `${API}/transactions`,
          payload: { id, transactionDate: '2026-03-01', memberId, amount: '10' },
        }),
      ),
    );
    const results = responses.map((response) => ({
      status: response.statusCode,
      fields: fieldErrorKeys(response),
    }));
    expect(results).toEqual(cases.map(({ field }) => ({ status: 400, fields: [field] })));
  });

  it('reports a bad transaction ID and a bad member ID together', async () => {
    const response = await ctx.inject({
      method: 'POST',
      url: `${API}/transactions`,
      payload: { id: 'TX 000', transactionDate: '2026-03-01', memberId: 'M-000', amount: '10' },
    });
    expect(response.statusCode).toBe(400);
    expect(fieldErrorKeys(response)).toEqual(['id', 'memberId']);
    expect(errorBody(response).error.fieldErrors?.id).toEqual([
      'Transaction ID may only use letters, digits and the characters . _ : / - (no spaces), and must start with a letter or digit',
    ]);
  });

  it('answers a malformed memberId filter with a 400 on memberId', async () => {
    const response = await ctx.inject({
      method: 'GET',
      url: `${API}/transactions?memberId=M-000`,
    });
    expect(response.statusCode).toBe(400);
    expect(fieldErrorKeys(response)).toEqual(['memberId']);

    const padded = await ctx.inject({
      method: 'GET',
      url: `${API}/transactions?memberId=M-0001`,
    });
    const { items } = parseBody(transactionListResponseSchema, padded);
    expect(items.length).toBeGreaterThan(0);
    expect(new Set(items.map((tx) => tx.memberId))).toEqual(new Set(['M-001']));
  });

  it('answers an unknown or unparseable path ID with 404', async () => {
    const urls = [
      `${API}/transactions/TX-000`,
      `${API}/transactions/with%20space`,
      `${API}/members/X-1`,
      `${API}/campaigns/C-0`,
    ];
    const responses = await Promise.all(urls.map((url) => ctx.inject({ method: 'GET', url })));
    expect(responses.map((r) => [r.statusCode, errorBody(r).error.code])).toEqual(
      urls.map(() => [404, 'NOT_FOUND']),
    );
  });
});
