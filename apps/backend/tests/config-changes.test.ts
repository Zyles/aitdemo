import {
  campaignDtoSchema,
  memberDtoSchema,
  tierDtoSchema,
  transactionDtoSchema,
  transactionListResponseSchema,
} from '@aitdemo/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { API, createTestApp, errorBody, parseBody, type TestContext } from './helpers.ts';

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

async function getTransaction(id: string) {
  return parseBody(transactionDtoSchema, await inject('GET', `/transactions/${id}`));
}

async function seededSnapshot() {
  const { items } = parseBody(transactionListResponseSchema, await inject('GET', '/transactions'));
  return items.map((tx) => ({
    id: tx.id,
    tierCode: tx.tierCode,
    earnRateMilli: tx.earnRateMilli,
    campaignId: tx.campaignId,
    multiplierMilli: tx.multiplierMilli,
    points: tx.points,
  }));
}

describe('config changes never rewrite history', () => {
  it('a campaign multiplier change applies to later transactions only', async () => {
    const before = await seededSnapshot();
    const patched = await inject('PATCH', '/campaigns/C-001', { multiplierMilli: 3000 });
    expect(patched.statusCode).toBe(200);
    expect(parseBody(campaignDtoSchema, patched).multiplierMilli).toBe(3000);

    const created = await inject('POST', '/transactions', {
      id: 'TX-006',
      transactionDate: '2026-03-10',
      memberId: 'M-002',
      amount: '99.99',
    });
    const dto = parseBody(transactionDtoSchema, created);
    expect([dto.multiplierMilli, dto.points]).toEqual([3000, 449]);
    expect(await getTransaction('TX-004')).toMatchObject({ multiplierMilli: 2000, points: 299 });
    expect((await seededSnapshot()).filter((tx) => tx.id !== 'TX-006')).toEqual(before);
  });

  it('a campaign date change applies to later transactions only', async () => {
    const patched = await inject('PATCH', '/campaigns/C-001', {
      startDate: '2026-02-01',
      endDate: '2026-02-28',
    });
    expect(patched.statusCode).toBe(200);
    const feb = parseBody(
      transactionDtoSchema,
      await inject('POST', '/transactions', {
        id: 'TX-006',
        transactionDate: '2026-02-15',
        memberId: 'M-002',
        amount: '100',
      }),
    );
    expect([feb.campaignId, feb.points]).toEqual(['C-001', 300]);
    const march = parseBody(
      transactionDtoSchema,
      await inject('POST', '/transactions', {
        id: 'TX-007',
        transactionDate: '2026-03-10',
        memberId: 'M-002',
        amount: '100',
      }),
    );
    expect([march.campaignId, march.points]).toEqual([null, 150]);
    // Seeded rows keep what they were calculated with.
    expect(await getTransaction('TX-002')).toMatchObject({ campaignId: null, points: 150 });
    expect(await getTransaction('TX-004')).toMatchObject({ campaignId: 'C-001', points: 299 });
  });

  it('a tier earn rate change applies to later transactions only', async () => {
    const patched = await inject('PATCH', '/tiers/SILVER', {
      earnRateMilli: 2000,
      name: 'Silver+',
    });
    expect(parseBody(tierDtoSchema, patched)).toEqual({
      code: 'SILVER',
      name: 'Silver+',
      earnRateMilli: 2000,
      sortOrder: 1,
    });
    const tx = parseBody(
      transactionDtoSchema,
      await inject('POST', '/transactions', {
        id: 'TX-006',
        transactionDate: '2026-01-10',
        memberId: 'M-001',
        amount: '100',
      }),
    );
    expect([tx.earnRateMilli, tx.points]).toEqual([2000, 200]);
    expect(await getTransaction('TX-001')).toMatchObject({ earnRateMilli: 1000, points: 100 });
  });

  it('a member tier change keeps the tier snapshot on earlier transactions', async () => {
    const patched = await inject('PATCH', '/members/M-001', { tierCode: 'GOLD' });
    expect(parseBody(memberDtoSchema, patched)).toMatchObject({
      tierCode: 'GOLD',
      tierName: 'Gold',
    });
    const tx = parseBody(
      transactionDtoSchema,
      await inject('POST', '/transactions', {
        id: 'TX-006',
        transactionDate: '2026-03-10',
        memberId: 'M-001',
        amount: '100',
      }),
    );
    expect([tx.tierCode, tx.campaignId, tx.points]).toEqual(['GOLD', 'C-001', 300]);
    expect(await getTransaction('TX-005')).toMatchObject({ tierCode: 'SILVER', points: 100 });
  });

  it('a deactivated campaign no longer applies', async () => {
    await inject('PATCH', '/campaigns/C-001', { active: false });
    const tx = parseBody(
      transactionDtoSchema,
      await inject('POST', '/transactions', {
        id: 'TX-006',
        transactionDate: '2026-03-10',
        memberId: 'M-002',
        amount: '100',
      }),
    );
    expect([tx.campaignId, tx.points]).toEqual([null, 150]);
    expect(await getTransaction('TX-004')).toMatchObject({ campaignId: 'C-001', points: 299 });
  });
});

describe('deleting configuration that history depends on', () => {
  it('refuses to delete a member with transactions (409 CONFLICT)', async () => {
    const response = await inject('DELETE', '/members/M-001');
    expect(response.statusCode).toBe(409);
    expect(errorBody(response).error.code).toBe('CONFLICT');
    expect((await inject('GET', '/members/M-001')).statusCode).toBe(200);
  });

  it('refuses to delete a campaign that transactions reference (409 CONFLICT)', async () => {
    const response = await inject('DELETE', '/campaigns/C-001');
    expect(response.statusCode).toBe(409);
    expect(errorBody(response).error.message).toMatch(/Deactivate it instead/);
  });

  it('deletes a member and a campaign without transactions (204)', async () => {
    const member = parseBody(
      memberDtoSchema,
      await inject('POST', '/members', { name: 'Temp', tierCode: 'SILVER' }),
    );
    const deleted = await inject('DELETE', `/members/${member.id}`);
    expect(deleted.statusCode).toBe(204);
    expect(deleted.body).toBe('');
    expect((await inject('GET', `/members/${member.id}`)).statusCode).toBe(404);

    const campaign = parseBody(
      campaignDtoSchema,
      await inject('POST', '/campaigns', {
        name: 'Unused',
        startDate: '2027-01-01',
        endDate: '2027-01-31',
        multiplierMilli: 1000,
        tierCodes: ['SILVER'],
      }),
    );
    const deletedCampaign = await inject('DELETE', `/campaigns/${campaign.id}`);
    expect(deletedCampaign.statusCode).toBe(204);
    expect((await inject('GET', `/campaigns/${campaign.id}`)).statusCode).toBe(404);
  });
});
