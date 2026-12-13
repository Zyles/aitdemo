import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import type { AppDb } from '../src/db/types.ts';
import { seedDemoData } from '../src/demo-seed.ts';
import {
  findCampaign,
  parseTierCodes,
  updateCampaign,
} from '../src/modules/campaigns/campaigns.repository.ts';
import { findMember, updateMember } from '../src/modules/members/members.repository.ts';
import {
  findTier,
  insertTiers,
  listTiers,
  updateTier,
} from '../src/modules/tiers/tiers.repository.ts';
import { createTestDb, fixedClock } from './helpers.ts';

let db: AppDb;

beforeEach(async () => {
  db = await createTestDb();
  await seedDemoData(db, { now: fixedClock });
});

afterEach(async () => {
  await db.destroy();
});

describe('repositories', () => {
  it('treat an empty patch as a no-op', async () => {
    const tier = await findTier(db, 'GOLD');
    const member = await findMember(db, 1);
    const campaign = await findCampaign(db, 1);
    await updateTier(db, 'GOLD', {});
    await updateMember(db, 1, {});
    await updateCampaign(db, 1, {});
    expect(await findTier(db, 'GOLD')).toEqual(tier);
    expect(await findMember(db, 1)).toEqual(member);
    expect(await findCampaign(db, 1)).toEqual(campaign);
  });

  it('insert no tiers for an empty list', async () => {
    await insertTiers(db, []);
    expect(await listTiers(db)).toHaveLength(2);
  });

  it('reject a corrupt tier_codes column', () => {
    expect(parseTierCodes('["GOLD"]')).toEqual(['GOLD']);
    expect(() => parseTierCodes('{"a":1}')).toThrow(/expected array/i);
  });
});
