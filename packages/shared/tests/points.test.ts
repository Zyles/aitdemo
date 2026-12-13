import { describe, expect, it } from 'vite-plus/test';
import {
  BASE_MULTIPLIER_MILLI,
  DEMO_SEED,
  MAX_AMOUNT_MINOR,
  MAX_EARN_RATE_MILLI,
  MAX_MULTIPLIER_MILLI,
  calculatePoints,
  campaignApplies,
  computePointsBreakdown,
  findApplicableCampaign,
  parseSekToMinor,
  type Campaign,
  type CampaignRule,
  type Tier,
} from '../src/index.ts';

const SILVER: Tier = { code: 'SILVER', name: 'Silver', earnRateMilli: 1000, sortOrder: 1 };
const GOLD: Tier = { code: 'GOLD', name: 'Gold', earnRateMilli: 1500, sortOrder: 2 };
const TIERS: Record<string, Tier> = { SILVER, GOLD };

const GOLD_MARCH: Campaign = {
  id: 'C-001',
  name: 'Gold double points, March 2026',
  startDate: '2026-03-01',
  endDate: '2026-03-31',
  multiplierMilli: 2000,
  tierCodes: ['GOLD'],
  active: true,
};

function campaign(overrides: Partial<Campaign>): Campaign {
  return { ...GOLD_MARCH, ...overrides };
}

function minor(amount: string): number {
  const parsed = parseSekToMinor(amount);
  if (!parsed.ok) {
    throw new Error(`Test setup: invalid amount ${amount}`);
  }
  return parsed.value;
}

function tierOf(memberId: string): Tier {
  const member = DEMO_SEED.members.find((m) => m.id === memberId);
  const tier = member === undefined ? undefined : TIERS[member.tierCode];
  if (tier === undefined) {
    throw new Error(`Test setup: no tier for ${memberId}`);
  }
  return tier;
}

describe('calculatePoints', () => {
  it('Silver base rate: 1 point per SEK', () => {
    expect(
      calculatePoints({ amountMinor: 10000, earnRateMilli: 1000, multiplierMilli: 1000 }),
    ).toBe(100);
  });

  it('Gold base rate: 1.5 points per SEK', () => {
    expect(
      calculatePoints({ amountMinor: 10000, earnRateMilli: 1500, multiplierMilli: 1000 }),
    ).toBe(150);
  });

  it('floors once after the multiplier: 99 SEK Gold = 148 (148.5)', () => {
    expect(calculatePoints({ amountMinor: 9900, earnRateMilli: 1500, multiplierMilli: 1000 })).toBe(
      148,
    );
  });

  it('floors once after the multiplier: 99.99 SEK Gold with 2x = 299 (299.97)', () => {
    // Flooring before the multiplier would give floor(149.985) * 2 = 298.
    expect(calculatePoints({ amountMinor: 9999, earnRateMilli: 1500, multiplierMilli: 2000 })).toBe(
      299,
    );
  });

  it('does not floor the base points before applying a fractional multiplier', () => {
    // 1 SEK Gold at 1.5x: 1.5 * 1.5 = 2.25 -> 2. Flooring first would give floor(1.5) * 1.5 = 1.
    expect(calculatePoints({ amountMinor: 100, earnRateMilli: 1500, multiplierMilli: 1500 })).toBe(
      2,
    );
  });

  it('1 öre floors to 0 points', () => {
    expect(calculatePoints({ amountMinor: 1, earnRateMilli: 1000, multiplierMilli: 1000 })).toBe(0);
    expect(calculatePoints({ amountMinor: 1, earnRateMilli: 1500, multiplierMilli: 2000 })).toBe(0);
  });

  it('zero amount gives zero points', () => {
    expect(calculatePoints({ amountMinor: 0, earnRateMilli: 1500, multiplierMilli: 2000 })).toBe(0);
  });

  it('large amounts do not lose precision', () => {
    // SEK 10,000,000.00 Gold with 2x = 30,000,000 exactly.
    expect(
      calculatePoints({
        amountMinor: MAX_AMOUNT_MINOR,
        earnRateMilli: 1500,
        multiplierMilli: 2000,
      }),
    ).toBe(30_000_000);
    // SEK 9,999,999.99 Gold with 2x = 29,999,999.97 -> 29,999,999.
    expect(
      calculatePoints({ amountMinor: 999_999_999, earnRateMilli: 1500, multiplierMilli: 2000 }),
    ).toBe(29_999_999);
    // The intermediate product (1e9 * 1e6 * 1e5 = 1e20) is far above 2^53; BigInt keeps it exact.
    expect(
      calculatePoints({
        amountMinor: MAX_AMOUNT_MINOR - 1,
        earnRateMilli: MAX_EARN_RATE_MILLI,
        multiplierMilli: MAX_MULTIPLIER_MILLI,
      }),
    ).toBe(999_999_999_000);
  });

  it('rejects negative, fractional and unsafe inputs', () => {
    expect(() =>
      calculatePoints({ amountMinor: -1, earnRateMilli: 1000, multiplierMilli: 1000 }),
    ).toThrow(RangeError);
    expect(() =>
      calculatePoints({ amountMinor: 99.5, earnRateMilli: 1000, multiplierMilli: 1000 }),
    ).toThrow(RangeError);
    expect(() =>
      calculatePoints({ amountMinor: 100, earnRateMilli: Number.NaN, multiplierMilli: 1000 }),
    ).toThrow(RangeError);
    expect(() =>
      calculatePoints({
        amountMinor: 100,
        earnRateMilli: 1000,
        multiplierMilli: Number.MAX_SAFE_INTEGER + 1,
      }),
    ).toThrow(RangeError);
  });

  it('throws when the result would exceed Number.MAX_SAFE_INTEGER', () => {
    expect(() =>
      calculatePoints({
        amountMinor: Number.MAX_SAFE_INTEGER,
        earnRateMilli: Number.MAX_SAFE_INTEGER,
        multiplierMilli: 1000,
      }),
    ).toThrow(/MAX_SAFE_INTEGER/);
  });
});

describe('expected seed results (SPEC section 1 table)', () => {
  it('matches the full table row by row', () => {
    const rows = DEMO_SEED.transactions.map((tx) => {
      const tier = tierOf(tx.memberId);
      const breakdown = computePointsBreakdown({
        tier,
        campaigns: DEMO_SEED.campaigns,
        date: tx.transactionDate,
        amountMinor: minor(tx.amount),
      });
      return [
        tx.id,
        tx.transactionDate,
        tx.memberId,
        tier.name,
        breakdown.amountMinor,
        breakdown.points,
      ];
    });
    expect(rows).toEqual([
      ['TX-001', '2026-02-15', 'M-001', 'Silver', 10000, 100],
      ['TX-002', '2026-02-15', 'M-002', 'Gold', 10000, 150],
      ['TX-003', '2026-02-15', 'M-002', 'Gold', 9900, 148],
      ['TX-004', '2026-03-10', 'M-002', 'Gold', 9999, 299],
      ['TX-005', '2026-03-10', 'M-001', 'Silver', 10000, 100],
    ]);
  });
});

describe('computePointsBreakdown', () => {
  it('returns the full snapshot when a campaign applies', () => {
    expect(
      computePointsBreakdown({
        tier: GOLD,
        campaigns: [GOLD_MARCH],
        date: '2026-03-10',
        amountMinor: 9999,
      }),
    ).toEqual({
      amountMinor: 9999,
      earnRateMilli: 1500,
      campaignId: 'C-001',
      campaignName: 'Gold double points, March 2026',
      multiplierMilli: 2000,
      points: 299,
    });
  });

  it('uses the base multiplier and null campaign when none applies', () => {
    expect(
      computePointsBreakdown({
        tier: GOLD,
        campaigns: [GOLD_MARCH],
        date: '2026-02-15',
        amountMinor: 9900,
      }),
    ).toEqual({
      amountMinor: 9900,
      earnRateMilli: 1500,
      campaignId: null,
      campaignName: null,
      multiplierMilli: BASE_MULTIPLIER_MILLI,
      points: 148,
    });
  });

  it.each([
    ['2026-02-28', false, 150],
    ['2026-03-01', true, 300],
    ['2026-03-31', true, 300],
    ['2026-04-01', false, 150],
  ] as const)(
    'campaign boundary %s: applies=%s, Gold SEK 100 = %i points',
    (date, applies, points) => {
      const breakdown = computePointsBreakdown({
        tier: GOLD,
        campaigns: [GOLD_MARCH],
        date,
        amountMinor: 10000,
      });
      expect(breakdown.campaignId).toBe(applies ? 'C-001' : null);
      expect(breakdown.multiplierMilli).toBe(applies ? 2000 : 1000);
      expect(breakdown.points).toBe(points);
    },
  );

  it('Silver is unaffected by a Gold-only campaign', () => {
    const breakdown = computePointsBreakdown({
      tier: SILVER,
      campaigns: [GOLD_MARCH],
      date: '2026-03-10',
      amountMinor: 10000,
    });
    expect(breakdown.campaignId).toBeNull();
    expect(breakdown.multiplierMilli).toBe(1000);
    expect(breakdown.points).toBe(100);
  });

  it('a campaign with an empty tier list applies to no tier (defensive)', () => {
    const nobody = campaign({
      id: 'C-002',
      name: 'Nobody 3x',
      tierCodes: [],
      multiplierMilli: 3000,
    });
    for (const [tier, expected] of [
      [SILVER, 100],
      [GOLD, 150],
    ] as const) {
      const breakdown = computePointsBreakdown({
        tier,
        campaigns: [nobody],
        date: '2026-03-15',
        amountMinor: 10000,
      });
      expect(breakdown.campaignId).toBeNull();
      expect(breakdown.multiplierMilli).toBe(1000);
      expect(breakdown.points).toBe(expected);
    }
    expect(campaignApplies(nobody, 'GOLD', '2026-03-15')).toBe(false);
    expect(
      findApplicableCampaign({ campaigns: [nobody], tierCode: 'SILVER', date: '2026-03-15' }),
    ).toBeNull();
  });

  it('a campaign listing every tier explicitly applies to each listed tier', () => {
    const everyone = campaign({
      id: 'C-002',
      name: 'Everyone 3x',
      tierCodes: ['SILVER', 'GOLD'],
      multiplierMilli: 3000,
    });
    const points = [SILVER, GOLD].map(
      (tier) =>
        computePointsBreakdown({
          tier,
          campaigns: [everyone],
          date: '2026-03-15',
          amountMinor: 10000,
        }).points,
    );
    expect(points).toEqual([300, 450]);
  });

  it('a campaign listing several tiers applies to each of them only', () => {
    const multi = campaign({ id: 'C-003', tierCodes: ['SILVER', 'GOLD'] });
    const bronze = { code: 'BRONZE', earnRateMilli: 500 };
    expect(
      computePointsBreakdown({
        tier: SILVER,
        campaigns: [multi],
        date: '2026-03-15',
        amountMinor: 100,
      }).campaignId,
    ).toBe('C-003');
    expect(
      computePointsBreakdown({
        tier: bronze,
        campaigns: [multi],
        date: '2026-03-15',
        amountMinor: 100,
      }).campaignId,
    ).toBeNull();
  });

  it('overlapping campaigns: the highest multiplier wins, campaigns do not stack', () => {
    const low = campaign({ id: 'C-001', multiplierMilli: 2000 });
    const high = campaign({ id: 'C-002', name: 'Triple', multiplierMilli: 3000 });
    const breakdown = computePointsBreakdown({
      tier: GOLD,
      campaigns: [low, high],
      date: '2026-03-10',
      amountMinor: 10000,
    });
    expect(breakdown.campaignId).toBe('C-002');
    expect(breakdown.campaignName).toBe('Triple');
    expect(breakdown.multiplierMilli).toBe(3000);
    expect(breakdown.points).toBe(450); // 100 * 1.5 * 3, not 100 * 1.5 * 2 * 3
  });

  it('inactive campaigns are ignored (when the caller passes only active ones)', () => {
    const inactive = campaign({ id: 'C-009', multiplierMilli: 5000, active: false });
    const all = [GOLD_MARCH, inactive];
    const activeOnly = all.filter((c) => c.active);
    const fromActive = computePointsBreakdown({
      tier: GOLD,
      campaigns: activeOnly,
      date: '2026-03-10',
      amountMinor: 10000,
    });
    expect(fromActive.campaignId).toBe('C-001');
    expect(fromActive.points).toBe(300);
    // Defensive: an inactive campaign passed in by mistake is still ignored.
    const fromAll = computePointsBreakdown({
      tier: GOLD,
      campaigns: all,
      date: '2026-03-10',
      amountMinor: 10000,
    });
    expect(fromAll).toEqual(fromActive);
  });

  it('no campaigns at all gives base points', () => {
    expect(
      computePointsBreakdown({
        tier: SILVER,
        campaigns: [],
        date: '2026-03-10',
        amountMinor: 12345,
      }).points,
    ).toBe(123);
  });

  it('1 öre amounts floor to 0 points', () => {
    expect(
      computePointsBreakdown({
        tier: GOLD,
        campaigns: [GOLD_MARCH],
        date: '2026-03-10',
        amountMinor: 1,
      }).points,
    ).toBe(0);
  });

  it('large amounts do not lose precision', () => {
    expect(
      computePointsBreakdown({
        tier: GOLD,
        campaigns: [GOLD_MARCH],
        date: '2026-03-10',
        amountMinor: 999_999_999,
      }).points,
    ).toBe(29_999_999);
  });

  it('rejects an invalid date', () => {
    expect(() =>
      computePointsBreakdown({ tier: GOLD, campaigns: [], date: '2026-02-30', amountMinor: 100 }),
    ).toThrow(RangeError);
    expect(() =>
      computePointsBreakdown({ tier: GOLD, campaigns: [], date: '2026-3-1', amountMinor: 100 }),
    ).toThrow(RangeError);
  });

  it('rejects an invalid amount', () => {
    expect(() =>
      computePointsBreakdown({ tier: GOLD, campaigns: [], date: '2026-03-01', amountMinor: 1.5 }),
    ).toThrow(RangeError);
  });
});

describe('findApplicableCampaign', () => {
  it('returns null when nothing matches', () => {
    expect(
      findApplicableCampaign({ campaigns: [GOLD_MARCH], tierCode: 'GOLD', date: '2026-05-01' }),
    ).toBeNull();
    expect(
      findApplicableCampaign({ campaigns: [], tierCode: 'GOLD', date: '2026-03-10' }),
    ).toBeNull();
  });

  it('returns the same object that was passed in (generic over the campaign type)', () => {
    const withExtra = { ...GOLD_MARCH, createdBy: 'seed' };
    const found = findApplicableCampaign({
      campaigns: [withExtra],
      tierCode: 'GOLD',
      date: '2026-03-10',
    });
    expect(found).toBe(withExtra);
    expect(found?.createdBy).toBe('seed');
  });

  it('picks the highest multiplier regardless of order', () => {
    const a = campaign({ id: 'C-001', multiplierMilli: 1500 });
    const b = campaign({ id: 'C-002', multiplierMilli: 4000 });
    const c = campaign({ id: 'C-003', multiplierMilli: 2500 });
    for (const order of [
      [a, b, c],
      [c, b, a],
      [b, a, c],
    ]) {
      expect(
        findApplicableCampaign({ campaigns: order, tierCode: 'GOLD', date: '2026-03-10' })?.id,
      ).toBe('C-002');
    }
  });

  it('breaks multiplier ties with the lowest campaign ID (numeric, not string order)', () => {
    const c10 = campaign({ id: 'C-010' });
    const c2 = campaign({ id: 'C-002' });
    const c1000 = campaign({ id: 'C-1000' });
    const c999 = campaign({ id: 'C-999' });
    expect(
      findApplicableCampaign({ campaigns: [c10, c2], tierCode: 'GOLD', date: '2026-03-10' })?.id,
    ).toBe('C-002');
    expect(
      findApplicableCampaign({ campaigns: [c2, c10], tierCode: 'GOLD', date: '2026-03-10' })?.id,
    ).toBe('C-002');
    expect(
      findApplicableCampaign({ campaigns: [c1000, c999], tierCode: 'GOLD', date: '2026-03-10' })
        ?.id,
    ).toBe('C-999');
  });

  it('a higher multiplier beats a lower ID', () => {
    const lowIdLowMult = campaign({ id: 'C-001', multiplierMilli: 2000 });
    const highIdHighMult = campaign({ id: 'C-050', multiplierMilli: 2500 });
    expect(
      findApplicableCampaign({
        campaigns: [highIdHighMult, lowIdLowMult],
        tierCode: 'GOLD',
        date: '2026-03-10',
      })?.id,
    ).toBe('C-050');
  });

  it('only considers campaigns for the tier and date', () => {
    const silverOnly = campaign({ id: 'C-002', tierCodes: ['SILVER'], multiplierMilli: 9000 });
    const april = campaign({
      id: 'C-003',
      startDate: '2026-04-01',
      endDate: '2026-04-30',
      multiplierMilli: 9000,
    });
    expect(
      findApplicableCampaign({
        campaigns: [silverOnly, april, GOLD_MARCH],
        tierCode: 'GOLD',
        date: '2026-03-31',
      })?.id,
    ).toBe('C-001');
  });

  it('supports single-day campaigns', () => {
    const oneDay = campaign({ id: 'C-004', startDate: '2026-06-06', endDate: '2026-06-06' });
    expect(
      findApplicableCampaign({ campaigns: [oneDay], tierCode: 'GOLD', date: '2026-06-06' })?.id,
    ).toBe('C-004');
    expect(
      findApplicableCampaign({ campaigns: [oneDay], tierCode: 'GOLD', date: '2026-06-05' }),
    ).toBeNull();
    expect(
      findApplicableCampaign({ campaigns: [oneDay], tierCode: 'GOLD', date: '2026-06-07' }),
    ).toBeNull();
  });
});

describe('campaignApplies', () => {
  const rule: CampaignRule = {
    id: 'C-001',
    name: 'Rule without active flag',
    startDate: '2026-03-01',
    endDate: '2026-03-31',
    multiplierMilli: 2000,
    tierCodes: ['GOLD'],
  };

  it('treats a missing active flag as active', () => {
    expect(campaignApplies(rule, 'GOLD', '2026-03-01')).toBe(true);
  });

  it('respects active, tier and both inclusive date bounds', () => {
    expect(campaignApplies({ ...rule, active: false }, 'GOLD', '2026-03-10')).toBe(false);
    expect(campaignApplies({ ...rule, active: true }, 'GOLD', '2026-03-31')).toBe(true);
    expect(campaignApplies(rule, 'SILVER', '2026-03-10')).toBe(false);
    expect(campaignApplies(rule, 'GOLD', '2026-02-28')).toBe(false);
    expect(campaignApplies(rule, 'GOLD', '2026-04-01')).toBe(false);
  });
});
