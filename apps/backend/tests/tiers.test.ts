import {
  campaignDtoSchema,
  dashboardDtoSchema,
  memberDtoSchema,
  tierDtoSchema,
  tierListResponseSchema,
  transactionDtoSchema,
} from '@aitdemo/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { ADMIN_ONLY_MESSAGE, AppError, SIGN_IN_REQUIRED_MESSAGE } from '../src/errors.ts';
import * as repository from '../src/modules/tiers/tiers.repository.ts';
import {
  createTiersService,
  SORT_ORDER_EXHAUSTED_MESSAGE,
} from '../src/modules/tiers/tiers.service.ts';
import {
  API,
  createTestApp,
  errorBody,
  fieldErrorKeys,
  parseBody,
  type TestContext,
  type TestUser,
} from './helpers.ts';

// Spy on the repository (real implementation) so one test can make the insert fail unexpectedly.
vi.mock('../src/modules/tiers/tiers.repository.ts', { spy: true });

const PLATINUM = { code: 'PLATINUM', name: 'Platinum', earnRateMilli: 2000 };

let ctx: TestContext;

afterEach(async () => {
  vi.restoreAllMocks();
  await ctx.close();
});

function createTier(payload: object, as: TestUser | null = 'admin') {
  return ctx.inject({ method: 'POST', url: `${API}/tiers`, payload, as });
}

async function tierCodes(): Promise<string[]> {
  const response = await ctx.inject({ method: 'GET', url: `${API}/tiers` });
  return parseBody(tierListResponseSchema, response).items.map((tier) => tier.code);
}

async function tierRows() {
  return ctx.db.selectFrom('tiers').selectAll().orderBy('code').execute();
}

describe('POST /tiers on the seeded shop', () => {
  beforeEach(async () => {
    ctx = await createTestApp();
  });

  it('creates a tier last in display order and answers 201 with the tier DTO', async () => {
    const response = await createTier(PLATINUM);
    expect(response.statusCode).toBe(201);
    // Seeded Silver is 1 and Gold is 2, so the new tier is 3.
    expect(parseBody(tierDtoSchema, response)).toEqual({ ...PLATINUM, sortOrder: 3 });
    const { items } = parseBody(
      tierListResponseSchema,
      await ctx.inject({ method: 'GET', url: `${API}/tiers`, as: 'anna' }),
    );
    expect(items.map((tier) => [tier.code, tier.sortOrder])).toEqual([
      ['SILVER', 1],
      ['GOLD', 2],
      ['PLATINUM', 3],
    ]);
  });

  it('trims the name and accepts digits and _ in the code', async () => {
    const response = await createTier({ code: 'VIP_2', name: '  VIP 2  ', earnRateMilli: 1250 });
    expect(response.statusCode).toBe(201);
    expect(parseBody(tierDtoSchema, response)).toEqual({
      code: 'VIP_2',
      name: 'VIP 2',
      earnRateMilli: 1250,
      sortOrder: 3,
    });
  });

  it('gives each new tier the next sort order (highest + 1)', async () => {
    const orders: number[] = [];
    for (const code of ['BRONZE', 'PLATINUM', 'DIAMOND']) {
      // One after the other on purpose: each create must see the one before.
      // oxlint-disable-next-line no-await-in-loop
      const response = await createTier({ code, name: code, earnRateMilli: 1000 });
      orders.push(parseBody(tierDtoSchema, response).sortOrder);
    }
    expect(orders).toEqual([3, 4, 5]);
    expect(await tierCodes()).toEqual(['SILVER', 'GOLD', 'BRONZE', 'PLATINUM', 'DIAMOND']);
  });

  it('follows the highest value, not the number of tiers', async () => {
    await ctx.db.updateTable('tiers').set({ sort_order: 40 }).where('code', '=', 'GOLD').execute();
    const response = await createTier(PLATINUM);
    expect(parseBody(tierDtoSchema, response).sortOrder).toBe(41);
  });

  it('makes the new tier usable for members, campaigns, transactions and the dashboard', async () => {
    expect(await createTier(PLATINUM)).toMatchObject({ statusCode: 201 });

    const member = await ctx.inject({
      method: 'POST',
      url: `${API}/members`,
      payload: { name: 'Petra Ek', tierCode: 'PLATINUM' },
    });
    expect(member.statusCode).toBe(201);
    expect(parseBody(memberDtoSchema, member)).toMatchObject({
      id: 'M-003',
      tierCode: 'PLATINUM',
      tierName: 'Platinum',
    });

    const campaign = await ctx.inject({
      method: 'POST',
      url: `${API}/campaigns`,
      payload: {
        name: 'Platinum summer',
        startDate: '2026-06-01',
        endDate: '2026-08-31',
        multiplierMilli: 2000,
        tierCodes: ['PLATINUM'],
      },
    });
    expect(campaign.statusCode).toBe(201);
    expect(parseBody(campaignDtoSchema, campaign)).toMatchObject({
      id: 'C-002',
      tierCodes: ['PLATINUM'],
    });

    const transaction = await ctx.inject({
      method: 'POST',
      url: `${API}/transactions`,
      payload: { id: 'TX-006', transactionDate: '2026-07-01', memberId: 'M-003', amount: '100' },
    });
    expect(transaction.statusCode).toBe(201);
    // 100 SEK x 2 points per SEK x 2 (campaign) = 400.
    expect(parseBody(transactionDtoSchema, transaction)).toMatchObject({
      tierCode: 'PLATINUM',
      tierName: 'Platinum',
      earnRateMilli: 2000,
      campaignId: 'C-002',
      multiplierMilli: 2000,
      points: 400,
    });

    const dashboard = parseBody(
      dashboardDtoSchema,
      await ctx.inject({ method: 'GET', url: `${API}/dashboard` }),
    );
    expect(dashboard.pointsByTier.map((row) => row.tierCode)).toEqual([
      'SILVER',
      'GOLD',
      'PLATINUM',
    ]);
    expect(dashboard.pointsByTier.at(-1)).toEqual({
      tierCode: 'PLATINUM',
      tierName: 'Platinum',
      transactionCount: 1,
      points: 400,
    });
  });

  it('answers 409 CONFLICT for an existing code and changes nothing', async () => {
    const before = await tierRows();
    const gold = await createTier({ code: 'GOLD', name: 'Other gold', earnRateMilli: 9000 });
    expect(gold.statusCode).toBe(409);
    expect(errorBody(gold).error).toEqual({
      code: 'CONFLICT',
      message: 'Tier GOLD already exists',
    });
    expect(await createTier(PLATINUM)).toMatchObject({ statusCode: 201 });
    const again = await createTier(PLATINUM);
    expect(again.statusCode).toBe(409);
    expect(errorBody(again).error).toEqual({
      code: 'CONFLICT',
      message: 'Tier PLATINUM already exists',
    });
    const after = await tierRows();
    expect(after.filter((row) => row.code !== 'PLATINUM')).toEqual(before);
    expect(after).toHaveLength(3);
  });

  it('lets exactly one of two concurrent requests with the same code win', async () => {
    const responses = await Promise.all([createTier(PLATINUM), createTier(PLATINUM)]);
    expect(responses.map((response) => response.statusCode).toSorted((a, b) => a - b)).toEqual([
      201, 409,
    ]);
    const loser = responses.find((response) => response.statusCode === 409);
    expect(loser === undefined ? undefined : errorBody(loser).error.message).toBe(
      'Tier PLATINUM already exists',
    );
    expect(await tierCodes()).toEqual(['SILVER', 'GOLD', 'PLATINUM']);
  });

  it('gives concurrent requests with different codes different sort orders', async () => {
    const responses = await Promise.all(
      ['BRONZE', 'PLATINUM', 'DIAMOND'].map((code) =>
        createTier({ code, name: code, earnRateMilli: 1000 }),
      ),
    );
    const orders = responses.map((response) => parseBody(tierDtoSchema, response).sortOrder);
    expect(orders.toSorted((a, b) => a - b)).toEqual([3, 4, 5]);
  });

  it('allows sortOrder 999 and answers 409 CONFLICT above it', async () => {
    await ctx.db.updateTable('tiers').set({ sort_order: 998 }).where('code', '=', 'GOLD').execute();
    const last = await createTier(PLATINUM);
    expect(parseBody(tierDtoSchema, last).sortOrder).toBe(999);

    const before = await tierRows();
    const full = await createTier({ code: 'DIAMOND', name: 'Diamond', earnRateMilli: 3000 });
    expect(full.statusCode).toBe(409);
    expect(errorBody(full).error).toEqual({
      code: 'CONFLICT',
      message: SORT_ORDER_EXHAUSTED_MESSAGE,
    });
    expect(SORT_ORDER_EXHAUSTED_MESSAGE).toBe('No room for another tier: sortOrder ends at 999');
    expect(await tierRows()).toEqual(before);
  });

  it('answers 400 VALIDATION_ERROR with fieldErrors', async () => {
    const lower = await createTier({ ...PLATINUM, code: 'platinum' });
    expect(lower.statusCode).toBe(400);
    expect(errorBody(lower).error.code).toBe('VALIDATION_ERROR');
    expect(fieldErrorKeys(lower)).toEqual(['code']);

    const zeroRate = await createTier({ ...PLATINUM, earnRateMilli: 0 });
    expect(zeroRate.statusCode).toBe(400);
    expect(fieldErrorKeys(zeroRate)).toEqual(['earnRateMilli']);

    const blankName = await createTier({ ...PLATINUM, name: '   ' });
    expect(blankName.statusCode).toBe(400);
    expect(fieldErrorKeys(blankName)).toEqual(['name']);

    const missing = await createTier({});
    expect(fieldErrorKeys(missing)).toEqual(['code', 'earnRateMilli', 'name']);

    const fraction = await createTier({ ...PLATINUM, earnRateMilli: 1.5 });
    expect(fieldErrorKeys(fraction)).toEqual(['earnRateMilli']);

    expect(await tierCodes()).toEqual(['SILVER', 'GOLD']);
  });

  it('answers 401 without a session before validating, and writes nothing', async () => {
    const responses = await Promise.all(
      [PLATINUM, { code: 'nonsense' }].map((payload) => createTier(payload, null)),
    );
    for (const response of responses) {
      expect(response.statusCode).toBe(401);
      expect(errorBody(response).error).toEqual({
        code: 'UNAUTHENTICATED',
        message: SIGN_IN_REQUIRED_MESSAGE,
      });
    }
    expect(await tierCodes()).toEqual(['SILVER', 'GOLD']);
  });

  it('answers 403 to a MEMBER and writes nothing', async () => {
    const responses = await Promise.all(
      (['anna', 'erik'] as const).map((user) => createTier(PLATINUM, user)),
    );
    for (const response of responses) {
      expect(response.statusCode).toBe(403);
      expect(errorBody(response).error).toEqual({
        code: 'FORBIDDEN',
        message: ADMIN_ONLY_MESSAGE,
      });
    }
    expect(await tierCodes()).toEqual(['SILVER', 'GOLD']);
  });

  it('needs the CSRF header (403 for an admin too)', async () => {
    const response = await ctx.inject({
      method: 'POST',
      url: `${API}/tiers`,
      payload: PLATINUM,
      csrf: false,
    });
    expect(response.statusCode).toBe(403);
    expect(await tierCodes()).toEqual(['SILVER', 'GOLD']);
  });

  it('turns an unexpected insert failure into a 500 without details', async () => {
    vi.mocked(repository.insertTierLast).mockRejectedValueOnce(new Error('disk on fire'));
    const response = await createTier(PLATINUM);
    expect(response.statusCode).toBe(500);
    expect(errorBody(response)).toEqual({
      error: { code: 'INTERNAL', message: 'An unexpected error occurred' },
    });
    expect(response.body).not.toContain('disk on fire');
  });

  it('does not map other CHECK failures to a 409 (service called without the schema)', async () => {
    const service = createTiersService(ctx.db);
    const error: unknown = await service
      .create({ code: 'PLATINUM', name: 'Platinum', earnRateMilli: 0 })
      .catch((caught: unknown) => caught);
    expect(error).not.toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: 'SQLITE_CONSTRAINT_CHECK' });
    expect(String(error)).toContain('tiers_earn_rate_positive');
  });
});

describe('POST /tiers on an empty shop', () => {
  beforeEach(async () => {
    ctx = await createTestApp({ seed: false });
  });

  it('gives the first tier sortOrder 0 and the next one 1', async () => {
    expect(await tierCodes()).toEqual([]);
    const first = await createTier({ code: 'SILVER', name: 'Silver', earnRateMilli: 1000 });
    expect(first.statusCode).toBe(201);
    expect(parseBody(tierDtoSchema, first).sortOrder).toBe(0);
    const second = await createTier({ code: 'GOLD', name: 'Gold', earnRateMilli: 1500 });
    expect(parseBody(tierDtoSchema, second).sortOrder).toBe(1);
    expect(await tierCodes()).toEqual(['SILVER', 'GOLD']);
  });
});
