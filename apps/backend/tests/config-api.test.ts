import {
  campaignDtoSchema,
  campaignListResponseSchema,
  memberDtoSchema,
  memberListResponseSchema,
  tierListResponseSchema,
} from '@aitdemo/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { createCampaignsService } from '../src/modules/campaigns/campaigns.service.ts';
import {
  API,
  createTestApp,
  errorBody,
  FIXED_NOW,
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

function inject(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object) {
  return ctx.inject(
    payload === undefined
      ? { method, url: `${API}${url}` }
      : { method, url: `${API}${url}`, payload },
  );
}

describe('health', () => {
  it('GET /health returns ok', async () => {
    const response = await inject('GET', '/health');
    expect(response.statusCode).toBe(200);
    expect(response.body).toBe('{"status":"ok"}');
  });
});

describe('tiers', () => {
  it('lists tiers in sort order', async () => {
    const { items } = parseBody(tierListResponseSchema, await inject('GET', '/tiers'));
    expect(items.map((tier) => tier.code)).toEqual(['SILVER', 'GOLD']);
  });

  it('validates PATCH bodies', async () => {
    const zero = await inject('PATCH', '/tiers/GOLD', { earnRateMilli: 0 });
    expect(zero.statusCode).toBe(400);
    expect(fieldErrorKeys(zero)).toEqual(['earnRateMilli']);
    const fraction = await inject('PATCH', '/tiers/GOLD', { earnRateMilli: 1.5 });
    expect(fieldErrorKeys(fraction)).toEqual(['earnRateMilli']);
    const empty = await inject('PATCH', '/tiers/GOLD', {});
    expect(errorBody(empty).error.fieldErrors).toEqual({
      _form: ['Provide at least one field to update'],
    });
    const blank = await inject('PATCH', '/tiers/GOLD', { name: '   ' });
    expect(fieldErrorKeys(blank)).toEqual(['name']);
  });

  it('returns 404 for an unknown tier', async () => {
    const response = await inject('PATCH', '/tiers/PLATINUM', { name: 'Platinum' });
    expect(response.statusCode).toBe(404);
    expect(errorBody(response).error.code).toBe('NOT_FOUND');
  });

  it('accepts a name-only update', async () => {
    const response = await inject('PATCH', '/tiers/GOLD', { name: '  Guld  ' });
    expect(response.statusCode).toBe(200);
    const { items } = parseBody(tierListResponseSchema, await inject('GET', '/tiers'));
    expect(items.find((tier) => tier.code === 'GOLD')).toEqual({
      code: 'GOLD',
      name: 'Guld',
      earnRateMilli: 1500,
      sortOrder: 2,
    });
  });
});

describe('members', () => {
  it('creates, reads, updates and lists members', async () => {
    const created = await inject('POST', '/members', { name: 'Karin Holm', tierCode: 'SILVER' });
    expect(created.statusCode).toBe(201);
    expect(parseBody(memberDtoSchema, created)).toEqual({
      id: 'M-003',
      name: 'Karin Holm',
      tierCode: 'SILVER',
      tierName: 'Silver',
      createdAt: FIXED_NOW.toISOString(),
    });
    const updated = await inject('PATCH', '/members/M-003', {
      name: 'Karin Berg',
      tierCode: 'GOLD',
    });
    expect(parseBody(memberDtoSchema, updated)).toMatchObject({
      name: 'Karin Berg',
      tierCode: 'GOLD',
      tierName: 'Gold',
    });
    const fetched = parseBody(memberDtoSchema, await inject('GET', '/members/M-003'));
    expect(fetched.name).toBe('Karin Berg');
    const { items } = parseBody(memberListResponseSchema, await inject('GET', '/members'));
    expect(items.map((m) => m.id)).toEqual(['M-001', 'M-002', 'M-003']);
  });

  it('rejects an unknown tier on create and update with fieldErrors.tierCode', async () => {
    const create = await inject('POST', '/members', { name: 'X', tierCode: 'PLATINUM' });
    expect(create.statusCode).toBe(400);
    expect(errorBody(create).error.fieldErrors).toEqual({
      tierCode: ['Tier PLATINUM does not exist'],
    });
    const update = await inject('PATCH', '/members/M-001', { tierCode: 'PLATINUM' });
    expect(fieldErrorKeys(update)).toEqual(['tierCode']);
  });

  it('validates member bodies', async () => {
    const missing = await inject('POST', '/members', {});
    expect(fieldErrorKeys(missing)).toEqual(['name', 'tierCode']);
    const lower = await inject('POST', '/members', { name: 'A', tierCode: 'gold' });
    expect(fieldErrorKeys(lower)).toEqual(['tierCode']);
    const empty = await inject('PATCH', '/members/M-001', {});
    expect(fieldErrorKeys(empty)).toEqual(['_form']);
  });

  it('returns 404 for unknown members', async () => {
    for (const response of [
      await inject('GET', '/members/M-404'),
      await inject('PATCH', '/members/M-404', { name: 'X' }),
      await inject('DELETE', '/members/M-404'),
    ]) {
      expect(response.statusCode).toBe(404);
      expect(errorBody(response).error).toEqual({
        code: 'NOT_FOUND',
        message: 'Member M-404 was not found',
      });
    }
  });
});

describe('campaigns', () => {
  const summer = {
    name: 'Summer',
    startDate: '2026-06-01',
    endDate: '2026-08-31',
    multiplierMilli: 1500,
    tierCodes: ['SILVER', 'GOLD'],
  };

  it('creates a campaign (active by default) and updates it', async () => {
    const created = await inject('POST', '/campaigns', summer);
    expect(created.statusCode).toBe(201);
    expect(parseBody(campaignDtoSchema, created)).toEqual({ id: 'C-002', ...summer, active: true });
    const inactive = await inject('POST', '/campaigns', { ...summer, active: false });
    expect(parseBody(campaignDtoSchema, inactive)).toMatchObject({ id: 'C-003', active: false });

    const updated = await inject('PATCH', '/campaigns/C-002', {
      name: 'Long summer',
      endDate: '2026-09-30',
      tierCodes: ['SILVER'],
      active: false,
    });
    expect(parseBody(campaignDtoSchema, updated)).toEqual({
      ...summer,
      id: 'C-002',
      name: 'Long summer',
      endDate: '2026-09-30',
      tierCodes: ['SILVER'],
      active: false,
    });
    const fetched = parseBody(campaignDtoSchema, await inject('GET', '/campaigns/C-002'));
    expect(fetched.name).toBe('Long summer');
    const { items } = parseBody(campaignListResponseSchema, await inject('GET', '/campaigns'));
    expect(items.map((c) => c.id)).toEqual(['C-001', 'C-002', 'C-003']);
  });

  it('validates campaign bodies', async () => {
    const inverted = await inject('POST', '/campaigns', { ...summer, endDate: '2026-05-31' });
    expect(fieldErrorKeys(inverted)).toEqual(['endDate']);
    const multiplier = await inject('POST', '/campaigns', { ...summer, multiplierMilli: 500 });
    expect(fieldErrorKeys(multiplier)).toEqual(['multiplierMilli']);
    const unknownTier = await inject('POST', '/campaigns', { ...summer, tierCodes: ['PLATINUM'] });
    expect(errorBody(unknownTier).error.fieldErrors).toEqual({
      tierCodes: ['Unknown tier(s): PLATINUM'],
    });
    const duplicateTier = await inject('POST', '/campaigns', {
      ...summer,
      tierCodes: ['GOLD', 'GOLD'],
    });
    expect(fieldErrorKeys(duplicateTier)).toEqual(['tierCodes']);
    const badTierEntry = await inject('POST', '/campaigns', { ...summer, tierCodes: ['gold'] });
    expect(fieldErrorKeys(badTierEntry)).toEqual(['tierCodes.0']);
  });

  it('requires at least one tier on create and on patch (no "empty means every tier")', async () => {
    const emptyCreate = await inject('POST', '/campaigns', { ...summer, tierCodes: [] });
    expect(emptyCreate.statusCode).toBe(400);
    expect(errorBody(emptyCreate).error).toMatchObject({
      code: 'VALIDATION_ERROR',
      fieldErrors: { tierCodes: ['Select at least one tier'] },
    });
    const emptyPatch = await inject('PATCH', '/campaigns/C-001', { tierCodes: [] });
    expect(emptyPatch.statusCode).toBe(400);
    expect(errorBody(emptyPatch).error.fieldErrors).toEqual({
      tierCodes: ['Select at least one tier'],
    });
    const unknownPatch = await inject('PATCH', '/campaigns/C-001', { tierCodes: ['GOLD', 'NOPE'] });
    expect(unknownPatch.statusCode).toBe(400);
    expect(errorBody(unknownPatch).error.fieldErrors).toEqual({
      tierCodes: ['Unknown tier(s): NOPE'],
    });
    const unchanged = parseBody(campaignDtoSchema, await inject('GET', '/campaigns/C-001'));
    expect(unchanged.tierCodes).toEqual(['GOLD']);
    const { items } = parseBody(campaignListResponseSchema, await inject('GET', '/campaigns'));
    expect(items.map((c) => c.id)).toEqual(['C-001']);
  });

  it('refuses an empty tier list in the service too (callers other than the API)', async () => {
    const service = createCampaignsService(ctx.db);
    await expect(service.create({ ...summer, tierCodes: [] })).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      fieldErrors: { tierCodes: ['Select at least one tier'] },
    });
    await expect(service.update(1, { tierCodes: [] })).rejects.toMatchObject({
      fieldErrors: { tierCodes: ['Select at least one tier'] },
    });
  });

  it('seeds the Gold campaign with an explicit ["GOLD"] tier list', async () => {
    const seeded = parseBody(campaignDtoSchema, await inject('GET', '/campaigns/C-001'));
    expect(seeded.tierCodes).toEqual(['GOLD']);
    const row = await ctx.db
      .selectFrom('campaigns')
      .select('tier_codes')
      .where('id', '=', 1)
      .executeTakeFirst();
    expect(row).toEqual({ tier_codes: '["GOLD"]' });
  });

  it('checks the merged date range on PATCH', async () => {
    const response = await inject('PATCH', '/campaigns/C-001', { endDate: '2026-02-01' });
    expect(response.statusCode).toBe(400);
    expect(errorBody(response).error.fieldErrors).toEqual({
      endDate: ['End date must be on or after the start date'],
    });
    const unknownTier = await inject('PATCH', '/campaigns/C-001', { tierCodes: ['NOPE'] });
    expect(fieldErrorKeys(unknownTier)).toEqual(['tierCodes']);
  });

  it('returns 404 for unknown campaigns', async () => {
    for (const response of [
      await inject('GET', '/campaigns/C-404'),
      await inject('PATCH', '/campaigns/C-404', { active: true }),
      await inject('DELETE', '/campaigns/C-404'),
    ]) {
      expect(response.statusCode).toBe(404);
      expect(errorBody(response).error.code).toBe('NOT_FOUND');
    }
  });
});
