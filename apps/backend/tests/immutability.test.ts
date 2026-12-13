import {
  DEMO_SEED,
  parse,
  transactionDtoSchema,
  transactionListResponseSchema,
} from '@aitdemo/shared';
import { sql } from 'kysely';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { Type } from 'typebox';
import { constraintKind } from '../src/db/sqlite-errors.ts';
import { IMMUTABLE_TRANSACTION_MESSAGE } from '../src/errors.ts';
import { API, createTestApp, errorBody, parseBody, type TestContext } from './helpers.ts';

/** Transactions can never be changed or deleted (SPEC section 15). */

let ctx: TestContext;

beforeEach(async () => {
  ctx = await createTestApp();
});

afterEach(async () => {
  await ctx.close();
});

function allRows() {
  return ctx.db.selectFrom('transactions').selectAll().orderBy('id').execute();
}

async function listBody(): Promise<string> {
  const response = await ctx.inject({ method: 'GET', url: `${API}/transactions` });
  return response.body;
}

async function captureError(run: () => Promise<unknown>): Promise<unknown> {
  try {
    await run();
  } catch (error) {
    return error;
  }
  throw new Error('Expected the statement to fail');
}

describe('database layer: triggers', () => {
  it('has both immutability triggers on transactions', async () => {
    const result = await sql`select name, tbl_name from sqlite_master
      where type = 'trigger' order by name`.execute(ctx.db);
    const triggers = parse(
      Type.Array(Type.Object({ name: Type.String(), tbl_name: Type.String() })),
      result.rows,
    );
    expect(triggers).toEqual([
      { name: 'transactions_no_delete', tbl_name: 'transactions' },
      { name: 'transactions_no_update', tbl_name: 'transactions' },
    ]);
  });

  it('rejects a raw UPDATE and leaves the row unchanged', async () => {
    const before = await allRows();
    const error = await captureError(() =>
      ctx.db.updateTable('transactions').set({ points: 999_999 }).where('id', '=', 4).execute(),
    );
    expect(error).toBeInstanceOf(Error);
    expect(String(error)).toContain('transactions are immutable');
    expect(constraintKind(error)).toBe('immutable');
    await expect(
      sql`update transactions set amount_minor = 1, member_id = 2`.execute(ctx.db),
    ).rejects.toThrow('transactions are immutable');
    expect(await allRows()).toEqual(before);
  });

  it('rejects a raw DELETE and leaves the rows in place', async () => {
    const before = await allRows();
    await expect(ctx.db.deleteFrom('transactions').where('id', '=', 4).execute()).rejects.toThrow(
      'transactions are immutable',
    );
    await expect(sql`delete from transactions`.execute(ctx.db)).rejects.toThrow(
      'transactions are immutable',
    );
    expect(await allRows()).toEqual(before);
  });

  it('restricts deleting a member or campaign that transactions point at', async () => {
    const before = await allRows();
    await expect(ctx.db.deleteFrom('members').where('id', '=', 1).execute()).rejects.toThrow(
      'FOREIGN KEY constraint failed',
    );
    const usedCampaign = before.find((row) => row.campaign_id !== null)?.campaign_id;
    expect(usedCampaign).toBeTypeOf('number');
    await expect(
      ctx.db
        .deleteFrom('campaigns')
        .where('id', '=', usedCampaign ?? 0)
        .execute(),
    ).rejects.toThrow('FOREIGN KEY constraint failed');
    expect(await allRows()).toEqual(before);
  });
});

describe('API layer: 405 IMMUTABLE_TRANSACTION', () => {
  const cases = [
    { method: 'PUT', url: `${API}/transactions/TX-001`, allow: 'GET' },
    { method: 'PATCH', url: `${API}/transactions/TX-001`, allow: 'GET' },
    { method: 'DELETE', url: `${API}/transactions/TX-001`, allow: 'GET' },
    { method: 'PUT', url: `${API}/transactions`, allow: 'GET, POST' },
    { method: 'PATCH', url: `${API}/transactions`, allow: 'GET, POST' },
    { method: 'DELETE', url: `${API}/transactions`, allow: 'GET, POST' },
  ] as const;

  it('answers PUT, PATCH and DELETE with 405, the envelope and an Allow header', async () => {
    const responses = await Promise.all(
      cases.map(({ method, url }) =>
        ctx.inject({ method, url, payload: { points: 999_999, amount: '1' } }),
      ),
    );
    const results = responses.map((response) => ({
      status: response.statusCode,
      allow: response.headers.allow,
      body: errorBody(response),
    }));
    expect(results).toEqual(
      cases.map(({ allow }) => ({
        status: 405,
        allow,
        body: {
          error: { code: 'IMMUTABLE_TRANSACTION', message: IMMUTABLE_TRANSACTION_MESSAGE },
        },
      })),
    );
    expect(IMMUTABLE_TRANSACTION_MESSAGE).toBe(
      'Transactions cannot be changed or deleted. Register a new transaction to adjust an amount.',
    );
  });

  it('answers 405 even for a transaction that does not exist', async () => {
    const response = await ctx.inject({ method: 'DELETE', url: `${API}/transactions/TX-999` });
    expect(response.statusCode).toBe(405);
    expect(response.headers.allow).toBe('GET');
  });

  it('leaves the list exactly as it was after the attempts', async () => {
    const before = await listBody();
    const rowsBefore = await allRows();
    await Promise.all(cases.map(({ method, url }) => ctx.inject({ method, url })));
    expect(await listBody()).toBe(before);
    expect(await allRows()).toEqual(rowsBefore);
  });
});

describe('correction flow', () => {
  it('adjusts an amount with a new transaction and leaves the original untouched', async () => {
    const original = DEMO_SEED.transactions.find((tx) => tx.id === 'TX-004');
    expect(original).toBeDefined();
    const before = await ctx.inject({ method: 'GET', url: `${API}/transactions/TX-004` });
    const tx004 = parseBody(transactionDtoSchema, before);

    const correction = await ctx.inject({
      method: 'POST',
      url: `${API}/transactions`,
      payload: {
        id: 'TX-006',
        transactionDate: '2026-12-06',
        memberId: tx004.memberId,
        amount: '50.00',
      },
    });
    expect(correction.statusCode).toBe(201);
    expect(parseBody(transactionDtoSchema, correction)).toMatchObject({
      id: 'TX-006',
      memberId: tx004.memberId,
    });

    const after = await ctx.inject({ method: 'GET', url: `${API}/transactions/TX-004` });
    expect(parseBody(transactionDtoSchema, after)).toEqual(tx004);
    const list = parseBody(
      transactionListResponseSchema,
      await ctx.inject({ method: 'GET', url: `${API}/transactions` }),
    );
    expect(list.items.map((tx) => tx.id).toSorted()).toEqual([
      'TX-001',
      'TX-002',
      'TX-003',
      'TX-004',
      'TX-005',
      'TX-006',
    ]);
  });
});

describe('deleting referenced data', () => {
  it('keeps a member with transactions (409) and its transactions survive', async () => {
    const before = await listBody();
    const response = await ctx.inject({ method: 'DELETE', url: `${API}/members/M-001` });
    expect(response.statusCode).toBe(409);
    expect(errorBody(response).error.code).toBe('CONFLICT');
    expect(await listBody()).toBe(before);
    const member = await ctx.inject({ method: 'GET', url: `${API}/members/M-001` });
    expect(member.statusCode).toBe(200);
  });
});
