import { pointsBreakdownDtoSchema } from '@aitdemo/shared';
import { sql } from 'kysely';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { AppError } from '../src/errors.ts';
import { calculateBreakdown } from '../src/modules/points/points.service.ts';
import {
  API,
  createTestApp,
  errorBody,
  fieldErrorKeys,
  parseBody,
  type TestContext,
} from './helpers.ts';

let ctx: TestContext;

beforeEach(async () => {
  ctx = await createTestApp();
});

afterEach(async () => {
  await ctx.close();
});

function preview(payload: unknown) {
  return ctx.inject({
    method: 'POST',
    url: `${API}/points/preview`,
    payload: JSON.stringify(payload),
    headers: { 'content-type': 'application/json' },
  });
}

async function snapshotOfWrites() {
  const transactions = await ctx.db.selectFrom('transactions').selectAll().execute();
  // The AUTOINCREMENT high-water marks (the internal keys) must not move either.
  const sequences = (await sql`select name, seq from sqlite_sequence order by name`.execute(ctx.db))
    .rows;
  return { transactions, sequences };
}

describe('POST /points/preview', () => {
  it('returns the breakdown with the campaign for Gold in March', async () => {
    const response = await preview({
      transactionDate: '2026-03-10',
      memberId: 'M-002',
      amount: '99.99',
    });
    expect(response.statusCode).toBe(200);
    expect(parseBody(pointsBreakdownDtoSchema, response)).toEqual({
      amountMinor: 9999,
      earnRateMilli: 1500,
      campaignId: 'C-001',
      campaignName: 'Gold double points, March 2026',
      multiplierMilli: 2000,
      points: 299,
    });
  });

  it('returns the base rate for Silver', async () => {
    const response = await preview({
      transactionDate: '2026-03-10',
      memberId: 'M-001',
      amount: '100',
    });
    expect(parseBody(pointsBreakdownDtoSchema, response)).toEqual({
      amountMinor: 10000,
      earnRateMilli: 1000,
      campaignId: null,
      campaignName: null,
      multiplierMilli: 1000,
      points: 100,
    });
  });

  it('writes nothing', async () => {
    const before = await snapshotOfWrites();
    const body = { transactionDate: '2026-03-10', memberId: 'M-002', amount: '50' };
    const responses = await Promise.all([preview(body), preview(body), preview(body)]);
    expect(responses.map((response) => response.statusCode)).toEqual([200, 200, 200]);
    expect(await snapshotOfWrites()).toEqual(before);
  });

  it('validates like POST /transactions (without id)', async () => {
    const unknownMember = await preview({
      transactionDate: '2026-03-10',
      memberId: 'M-999',
      amount: '1',
    });
    expect(unknownMember.statusCode).toBe(400);
    expect(fieldErrorKeys(unknownMember)).toEqual(['memberId']);
    const numeric = await preview({ transactionDate: '2026-03-10', memberId: 'M-001', amount: 1 });
    expect(errorBody(numeric).error.fieldErrors).toEqual({ amount: ['Amount must be a string'] });
    const badDate = await preview({
      transactionDate: '2026-02-29',
      memberId: 'M-001',
      amount: '1',
    });
    expect(fieldErrorKeys(badDate)).toEqual(['transactionDate']);
  });

  it('ignores inactive campaigns', async () => {
    await ctx.inject({
      method: 'PATCH',
      url: `${API}/campaigns/C-001`,
      payload: { active: false },
    });
    const response = await preview({
      transactionDate: '2026-03-10',
      memberId: 'M-002',
      amount: '100',
    });
    const breakdown = parseBody(pointsBreakdownDtoSchema, response);
    expect([breakdown.campaignId, breakdown.points]).toEqual([null, 150]);
  });
});

describe('calculateBreakdown', () => {
  it('reports an amount that does not parse on the amount field', async () => {
    const error = await calculateBreakdown(ctx.db, {
      transactionDate: '2026-03-10',
      memberId: 1,
      amount: '1.234',
    }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(AppError);
    expect(error instanceof AppError ? error.toBody().error.fieldErrors : undefined).toEqual({
      amount: ['Enter an amount in SEK using digits and at most 2 decimals, for example 99.99'],
    });
  });
});
