import { describe, expect, it } from 'vite-plus/test';
import {
  MAX_AMOUNT_MINOR,
  MAX_EARN_RATE_MILLI,
  MAX_MULTIPLIER_MILLI,
  calculatePoints,
  campaignApplies,
  computePointsBreakdown,
  findApplicableCampaign,
  parseSekToMinor,
  type CampaignRule,
} from '../src/index.ts';

/**
 * Rigid tests for the points rules (SPEC section 4). The example tests live in points.test.ts;
 * this file attacks the same functions with
 *  - an independent oracle (decimal string arithmetic, no shared code with `calculatePoints`),
 *  - algebraic properties that must hold for every input (monotonic, bounded, floored once),
 *  - exhaustive grids around every rounding boundary,
 *  - a seeded pseudo random sweep (the same numbers on every run, so a failure is reproducible),
 *  - campaign selection: date edges, order independence, no stacking.
 */

/** Deterministic PRNG (mulberry32): every run sees the same numbers. */
function prng(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomInt(next: () => number, min: number, max: number): number {
  return min + Math.floor(next() * (max - min + 1));
}

/**
 * Independent oracle. The exact product `amountMinor x earnRateMilli x multiplierMilli` is built
 * with BigInt, but the division by 100,000,000 (10^8) is done by cutting the last 8 DIGITS off
 * the decimal string. Floor division of a non-negative number by 10^8 is exactly that, and it
 * shares no code with the production `BigInt /` path.
 */
function oraclePoints(amountMinor: number, earnRateMilli: number, multiplierMilli: number): number {
  const digits = (BigInt(amountMinor) * BigInt(earnRateMilli) * BigInt(multiplierMilli)).toString();
  const integerPart = digits.length <= 8 ? '0' : digits.slice(0, digits.length - 8);
  return Number(integerPart);
}

/** The exact product, for the "remainder is below one point" property. */
function exactProduct(amountMinor: number, earnRateMilli: number, multiplierMilli: number): bigint {
  return BigInt(amountMinor) * BigInt(earnRateMilli) * BigInt(multiplierMilli);
}

const DIVISOR = 100_000_000n;

function goldAtOneX(amountMinor: number): number {
  return calculatePoints({ amountMinor, earnRateMilli: 1500, multiplierMilli: 1000 });
}

/** Every ordering of a small list, so no input order can hide a bug. */
function permutations<T>(items: readonly T[]): T[][] {
  if (items.length <= 1) {
    return [[...items]];
  }
  return items.flatMap((item, index) =>
    permutations([...items.slice(0, index), ...items.slice(index + 1)]).map((rest) =>
      [item].concat(rest),
    ),
  );
}

describe('calculatePoints: independent oracle', () => {
  it('the oracle itself reproduces the assignment table', () => {
    // SPEC section 1: Silver 100 SEK, Silver 150, Gold 99 (148), Gold 99.99 x2 (299), Gold 100.
    expect(oraclePoints(10000, 1000, 1000)).toBe(100);
    expect(oraclePoints(15000, 1000, 1000)).toBe(150);
    expect(oraclePoints(9900, 1500, 1000)).toBe(148);
    expect(oraclePoints(9999, 1500, 2000)).toBe(299);
    expect(oraclePoints(10000, 1500, 1000)).toBe(150);
  });

  it('matches the oracle on a full grid of amounts, rates and multipliers', () => {
    const amounts = [
      0,
      1,
      2,
      3,
      9,
      10,
      11,
      49,
      50,
      51,
      99,
      100,
      101,
      149,
      150,
      151,
      999,
      1000,
      1001,
      9899,
      9900,
      9901,
      9998,
      9999,
      10000,
      10001,
      14999,
      15000,
      99999,
      100000,
      123456,
      99_999_999,
      100_000_000,
      MAX_AMOUNT_MINOR,
    ];
    const rates = [
      1,
      500,
      999,
      1000,
      1001,
      1250,
      1500,
      1999,
      2000,
      3333,
      10_000,
      MAX_EARN_RATE_MILLI,
    ];
    const multipliers = [
      1000,
      1001,
      1250,
      1500,
      1999,
      2000,
      2500,
      3000,
      10_000,
      MAX_MULTIPLIER_MILLI,
    ];
    let compared = 0;
    for (const amount of amounts) {
      for (const rate of rates) {
        for (const multiplier of multipliers) {
          const expected = oraclePoints(amount, rate, multiplier);
          const actual = calculatePoints({
            amountMinor: amount,
            earnRateMilli: rate,
            multiplierMilli: multiplier,
          });
          if (actual !== expected) {
            throw new Error(
              `amount ${String(amount)} rate ${String(rate)} x${String(multiplier)}: ` +
                `expected ${String(expected)}, got ${String(actual)}`,
            );
          }
          compared += 1;
        }
      }
    }
    expect(compared).toBe(amounts.length * rates.length * multipliers.length);
  });

  it('matches the oracle on 50,000 seeded random inputs inside the allowed ranges', () => {
    const next = prng(20260301);
    const mismatches: string[] = [];
    for (let index = 0; index < 50_000; index += 1) {
      const amount = randomInt(next, 0, MAX_AMOUNT_MINOR);
      const rate = randomInt(next, 1, MAX_EARN_RATE_MILLI);
      const multiplier = randomInt(next, 1000, MAX_MULTIPLIER_MILLI);
      const actual = calculatePoints({
        amountMinor: amount,
        earnRateMilli: rate,
        multiplierMilli: multiplier,
      });
      if (actual !== oraclePoints(amount, rate, multiplier)) {
        mismatches.push(`${String(amount)} / ${String(rate)} / ${String(multiplier)}`);
      }
    }
    expect(mismatches).toEqual([]);
  });

  it('matches the oracle for realistic amounts: every öre from 0 to 20,000 at the demo rates', () => {
    const mismatches: string[] = [];
    for (let amount = 0; amount <= 20_000; amount += 1) {
      for (const [rate, multiplier] of [
        [1000, 1000],
        [1500, 1000],
        [1500, 2000],
        [1000, 2000],
        [1500, 1500],
      ] as const) {
        const actual = calculatePoints({
          amountMinor: amount,
          earnRateMilli: rate,
          multiplierMilli: multiplier,
        });
        if (actual !== oraclePoints(amount, rate, multiplier)) {
          mismatches.push(`${String(amount)} / ${String(rate)} / ${String(multiplier)}`);
        }
      }
    }
    expect(mismatches).toEqual([]);
  });
});

describe('calculatePoints: properties that must hold for every input', () => {
  const next = prng(7);
  const samples = Array.from({ length: 5000 }, () => ({
    amountMinor: randomInt(next, 0, 5_000_000),
    earnRateMilli: randomInt(next, 1, 5000),
    multiplierMilli: randomInt(next, 1000, 5000),
  }));

  it('is floored exactly once: points x 10^8 <= product < (points + 1) x 10^8', () => {
    for (const input of samples) {
      const points = BigInt(calculatePoints(input));
      const product = exactProduct(input.amountMinor, input.earnRateMilli, input.multiplierMilli);
      expect(points * DIVISOR <= product).toBe(true);
      expect(product < (points + 1n) * DIVISOR).toBe(true);
    }
  });

  it('flooring at each step never gives MORE than flooring once, and sometimes gives less', () => {
    let strictlyLess = 0;
    for (const input of samples) {
      const once = calculatePoints(input);
      // The wrong way: floor the base points, then multiply, then floor again.
      const base = Math.floor((input.amountMinor * input.earnRateMilli) / 100_000);
      const early = Math.floor((base * input.multiplierMilli) / 1000);
      expect(early).toBeLessThanOrEqual(once);
      if (early < once) {
        strictlyLess += 1;
      }
    }
    // The 99.99 SEK case (298 against 299) is not a one-off.
    expect(strictlyLess).toBeGreaterThan(0);
  });

  it('is monotonic: more money, a higher rate or a higher multiplier never gives fewer points', () => {
    for (const input of samples) {
      const base = calculatePoints(input);
      expect(
        calculatePoints({ ...input, amountMinor: input.amountMinor + 1 }),
      ).toBeGreaterThanOrEqual(base);
      expect(
        calculatePoints({ ...input, earnRateMilli: input.earnRateMilli + 1 }),
      ).toBeGreaterThanOrEqual(base);
      expect(
        calculatePoints({ ...input, multiplierMilli: input.multiplierMilli + 1 }),
      ).toBeGreaterThanOrEqual(base);
    }
  });

  it('one öre more adds at most ceil(rate x multiplier / 10^8) points', () => {
    for (const input of samples) {
      const step =
        calculatePoints({ ...input, amountMinor: input.amountMinor + 1 }) - calculatePoints(input);
      const maxStep = Math.ceil((input.earnRateMilli * input.multiplierMilli) / 100_000_000);
      expect(step).toBeLessThanOrEqual(Math.max(1, maxStep));
    }
  });

  it('two purchases together earn at least as much as the two apart, and at most one point more', () => {
    for (const input of samples) {
      const other = { ...input, amountMinor: Math.floor(input.amountMinor / 3) };
      const apart = calculatePoints(input) + calculatePoints(other);
      const together = calculatePoints({
        ...input,
        amountMinor: input.amountMinor + other.amountMinor,
      });
      expect(together).toBeGreaterThanOrEqual(apart);
      expect(together - apart).toBeLessThanOrEqual(1);
    }
  });

  it('a multiplier of 1x changes nothing, and 0 amount always gives 0 points', () => {
    for (const input of samples) {
      const oneX = calculatePoints({ ...input, multiplierMilli: 1000 });
      expect(oneX).toBe(oraclePoints(input.amountMinor, input.earnRateMilli, 1000));
      expect(calculatePoints({ ...input, amountMinor: 0 })).toBe(0);
    }
  });

  it('the order of the two factors does not matter (rate x multiplier is symmetric)', () => {
    for (const input of samples) {
      const swapped = calculatePoints({
        amountMinor: input.amountMinor,
        earnRateMilli: input.multiplierMilli,
        multiplierMilli: input.earnRateMilli,
      });
      expect(swapped).toBe(calculatePoints(input));
    }
  });

  it('scaling the amount by 100 (SEK x 100) scales exact multiples exactly', () => {
    // 100 SEK at 1.5 and 2x is exactly 300 points, 1000 SEK is exactly 3000: no rounding at all.
    expect(
      calculatePoints({ amountMinor: 10_000, earnRateMilli: 1500, multiplierMilli: 2000 }),
    ).toBe(300);
    expect(
      calculatePoints({ amountMinor: 100_000, earnRateMilli: 1500, multiplierMilli: 2000 }),
    ).toBe(3000);
  });
});

describe('calculatePoints: rounding boundaries, exhaustively', () => {
  it('flips from 148 to 149 at exactly the right öre for Gold at 1x (1.5 points per SEK)', () => {
    // 1.5 pts per SEK = 3 points per 2 SEK = 3 per 200 öre... points = floor(amount x 1.5 / 100).
    // 6599 öre = 98.985 -> 98; 6600 öre = 99.0 -> 99; 6666 = 99.99 -> 99; 6667 = 100.005 -> 100.
    expect(goldAtOneX(6599)).toBe(98);
    expect(goldAtOneX(6600)).toBe(99);
    expect(goldAtOneX(6666)).toBe(99);
    expect(goldAtOneX(6667)).toBe(100);
    expect(goldAtOneX(9899)).toBe(148);
    expect(goldAtOneX(9900)).toBe(148);
    expect(goldAtOneX(9933)).toBe(148);
    expect(goldAtOneX(9934)).toBe(149);
  });

  it('for every point value p the first amount that earns p is the smallest one that does', () => {
    // Walk 0..30,000 öre for Gold 2x (3 points per SEK): the points never decrease, never skip
    // by more than 1 per öre (3 per 100 öre means at most 1 per öre), and hit every integer.
    let previous = 0;
    const seen = new Set<number>();
    for (let amount = 0; amount <= 30_000; amount += 1) {
      const points = calculatePoints({
        amountMinor: amount,
        earnRateMilli: 1500,
        multiplierMilli: 2000,
      });
      expect(points - previous === 0 || points - previous === 1).toBe(true);
      expect(points).toBe(Math.floor((amount * 3) / 100));
      previous = points;
      seen.add(points);
    }
    expect(seen.size).toBe(900 + 1);
  });

  it('1 öre earns 0 points for every demo rate; the first point needs exactly 1 SEK at 1 pt/SEK', () => {
    expect(calculatePoints({ amountMinor: 1, earnRateMilli: 1000, multiplierMilli: 1000 })).toBe(0);
    expect(calculatePoints({ amountMinor: 99, earnRateMilli: 1000, multiplierMilli: 1000 })).toBe(
      0,
    );
    expect(calculatePoints({ amountMinor: 100, earnRateMilli: 1000, multiplierMilli: 1000 })).toBe(
      1,
    );
    expect(calculatePoints({ amountMinor: 66, earnRateMilli: 1500, multiplierMilli: 1000 })).toBe(
      0,
    );
    expect(calculatePoints({ amountMinor: 67, earnRateMilli: 1500, multiplierMilli: 1000 })).toBe(
      1,
    );
  });
});

describe('calculatePoints: the extremes the API allows', () => {
  it('the largest amount, rate and multiplier together stay exact and below 2^53', () => {
    const points = calculatePoints({
      amountMinor: MAX_AMOUNT_MINOR,
      earnRateMilli: MAX_EARN_RATE_MILLI,
      multiplierMilli: MAX_MULTIPLIER_MILLI,
    });
    // 10,000,000 SEK x 1000 pts/SEK x 100 = 1,000,000,000,000 points exactly.
    expect(points).toBe(1_000_000_000_000);
    expect(Number.isSafeInteger(points)).toBe(true);
  });

  it('one öre past a power of ten is exact (no float rounding in the product)', () => {
    // The exact product is above 2^53, where a double loses whole units. It must stay exact.
    expect(exactProduct(999_999_999, 999_999, 99_999) > BigInt(Number.MAX_SAFE_INTEGER)).toBe(true);
    const input = { amountMinor: 999_999_999, earnRateMilli: 999_999, multiplierMilli: 99_999 };
    expect(calculatePoints(input)).toBe(oraclePoints(999_999_999, 999_999, 99_999));
  });
});

describe('parseSekToMinor feeding the points maths (the typed amount to points path)', () => {
  const POINTS_FOR_TEXT: readonly (readonly [string, number, number, number])[] = [
    // text, earnRateMilli, multiplierMilli, expected points
    ['100', 1000, 1000, 100],
    ['150', 1000, 1000, 150],
    ['99', 1500, 1000, 148],
    ['99.99', 1500, 2000, 299],
    ['99.99', 1500, 1000, 149],
    ['99.99', 1000, 1000, 99],
    ['0.01', 1500, 2000, 0],
    ['0.34', 1500, 2000, 1],
    ['0.33', 1500, 2000, 0],
    ['10000000', 1500, 2000, 30_000_000],
    ['10000000.00', 1000, 1000, 10_000_000],
    ['1234.56', 1500, 1000, 1851],
    ['1234.56', 1500, 2000, 3703],
  ];

  it.each(POINTS_FOR_TEXT)(
    '%s SEK at %i x %i earns %i points',
    (text, rate, multiplier, expected) => {
      const parsed = parseSekToMinor(text);
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) {
        return;
      }
      expect(
        calculatePoints({
          amountMinor: parsed.value,
          earnRateMilli: rate,
          multiplierMilli: multiplier,
        }),
      ).toBe(expected);
      expect(oraclePoints(parsed.value, rate, multiplier)).toBe(expected);
    },
  );

  it('every amount with two decimals up to 300.00 SEK round trips through the text form', () => {
    const failures: string[] = [];
    for (let minor = 1; minor <= 30_000; minor += 1) {
      const text = `${String(Math.floor(minor / 100))}.${String(minor % 100).padStart(2, '0')}`;
      const parsed = parseSekToMinor(text);
      if (!parsed.ok || parsed.value !== minor) {
        failures.push(text);
      }
    }
    expect(failures).toEqual([]);
  });

  it.each([
    '0',
    '0.00',
    '-1',
    '-0.01',
    '1.001',
    '1,5',
    '1e3',
    ' 1',
    '1 ',
    '',
    '.5',
    '5.',
    'abc',
    '10000000.01',
  ])('rejects %j', (text) => {
    expect(parseSekToMinor(text).ok).toBe(false);
  });
});

const GOLD_MARCH: CampaignRule = {
  id: 'C-001',
  name: 'Gold double points, March 2026',
  startDate: '2026-03-01',
  endDate: '2026-03-31',
  multiplierMilli: 2000,
  tierCodes: ['GOLD'],
  active: true,
};

function goldPointsOn(date: string): number {
  return computePointsBreakdown({
    tier: { code: 'GOLD', earnRateMilli: 1500 },
    campaigns: [GOLD_MARCH],
    date,
    amountMinor: 10_000,
  }).points;
}

describe('campaign date edges', () => {
  const gold = { code: 'GOLD', earnRateMilli: 1500 };
  const silver = { code: 'SILVER', earnRateMilli: 1000 };

  it.each([
    ['2026-02-28', false],
    ['2026-02-29', false], // not a date at all in 2026, only checked as text by campaignApplies
    ['2026-03-01', true],
    ['2026-03-02', true],
    ['2026-03-15', true],
    ['2026-03-30', true],
    ['2026-03-31', true],
    ['2026-04-01', false],
    ['2025-03-15', false],
    ['2027-03-15', false],
  ])('Gold on %s: campaign applies = %s', (date, applies) => {
    expect(campaignApplies(GOLD_MARCH, 'GOLD', date)).toBe(applies);
  });

  it('Silver never gets the Gold campaign, on any day of the year', () => {
    for (let month = 1; month <= 12; month += 1) {
      for (const day of [1, 15, 28]) {
        const date = `2026-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        expect(campaignApplies(GOLD_MARCH, 'SILVER', date)).toBe(false);
      }
    }
  });

  it('points on the first and last day are doubled, the day before and after are not', () => {
    expect(goldPointsOn('2026-02-28')).toBe(150);
    expect(goldPointsOn('2026-03-01')).toBe(300);
    expect(goldPointsOn('2026-03-31')).toBe(300);
    expect(goldPointsOn('2026-04-01')).toBe(150);
  });

  it('Silver earns 1 point per SEK in March and in April, with no campaign', () => {
    for (const date of ['2026-03-01', '2026-03-31', '2026-04-01']) {
      const result = computePointsBreakdown({
        tier: silver,
        campaigns: [GOLD_MARCH],
        date,
        amountMinor: 10_000,
      });
      expect(result).toMatchObject({ points: 100, campaignId: null, multiplierMilli: 1000 });
    }
  });

  it('a leap day campaign applies on 2028-02-29 and an invalid date is refused', () => {
    const leap: CampaignRule = { ...GOLD_MARCH, startDate: '2028-02-29', endDate: '2028-02-29' };
    expect(
      computePointsBreakdown({
        tier: gold,
        campaigns: [leap],
        date: '2028-02-29',
        amountMinor: 100,
      }).campaignId,
    ).toBe('C-001');
    expect(() =>
      computePointsBreakdown({
        tier: gold,
        campaigns: [leap],
        date: '2026-02-29',
        amountMinor: 100,
      }),
    ).toThrow(RangeError);
  });

  it('every day of 2026 gets the right answer (365 days, March only)', () => {
    let doubled = 0;
    for (let month = 1; month <= 12; month += 1) {
      const days = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1] ?? 0;
      for (let day = 1; day <= days; day += 1) {
        const date = `2026-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        const result = computePointsBreakdown({
          tier: gold,
          campaigns: [GOLD_MARCH],
          date,
          amountMinor: 10_000,
        });
        const expected = month === 3 ? 300 : 150;
        if (result.points !== expected) {
          throw new Error(`${date}: expected ${String(expected)}, got ${String(result.points)}`);
        }
        doubled += result.points === 300 ? 1 : 0;
      }
    }
    expect(doubled).toBe(31);
  });
});

describe('campaign selection: no stacking, order independence', () => {
  const gold = { code: 'GOLD', earnRateMilli: 1500 };

  const campaigns: CampaignRule[] = [
    { ...GOLD_MARCH, id: 'C-001', multiplierMilli: 2000 },
    { ...GOLD_MARCH, id: 'C-002', name: 'Triple', multiplierMilli: 3000 },
    { ...GOLD_MARCH, id: 'C-003', name: 'Triple again', multiplierMilli: 3000 },
    { ...GOLD_MARCH, id: 'C-004', name: 'Inactive 10x', multiplierMilli: 10_000, active: false },
    {
      ...GOLD_MARCH,
      id: 'C-005',
      name: 'Silver only',
      multiplierMilli: 5000,
      tierCodes: ['SILVER'],
    },
    {
      ...GOLD_MARCH,
      id: 'C-006',
      name: 'April',
      multiplierMilli: 9000,
      startDate: '2026-04-01',
      endDate: '2026-04-30',
    },
    { ...GOLD_MARCH, id: 'C-1000', name: 'Triple, high ID', multiplierMilli: 3000 },
    { ...GOLD_MARCH, id: 'C-999', name: 'Triple, 999', multiplierMilli: 3000 },
  ];

  it('picks the same campaign for all 5,040 orders of 7 candidates: highest multiplier, lowest ID', () => {
    const candidates = campaigns.filter((campaign) => campaign.id !== 'C-1000');
    const orders = permutations(candidates);
    expect(orders).toHaveLength(5040);
    for (const order of orders) {
      const winner = findApplicableCampaign({
        campaigns: order,
        tierCode: 'GOLD',
        date: '2026-03-10',
      });
      if (winner?.id !== 'C-002') {
        throw new Error(
          `order ${order.map((campaign) => campaign.id).join(',')} chose ${String(winner?.id)}`,
        );
      }
    }
  });

  it('breaks ties by the NUMBER in the ID, not by text (C-999 beats C-1000)', () => {
    const tied = campaigns.filter((campaign) => ['C-1000', 'C-999'].includes(campaign.id));
    for (const order of permutations(tied)) {
      expect(
        findApplicableCampaign({ campaigns: order, tierCode: 'GOLD', date: '2026-03-10' })?.id,
      ).toBe('C-999');
    }
  });

  it('never stacks: the points use ONE multiplier, never a product or a sum of campaigns', () => {
    const result = computePointsBreakdown({
      tier: gold,
      campaigns,
      date: '2026-03-10',
      amountMinor: 10_000,
    });
    expect(result.multiplierMilli).toBe(3000);
    expect(result.points).toBe(450);
    expect(result.campaignId).toBe('C-002');
    // 2x * 3x = 6x or 2x + 3x = 5x would be 900 or 750.
    expect(result.points).not.toBe(900);
    expect(result.points).not.toBe(750);
  });

  it('inactive, other-tier and out-of-period campaigns never win, however high their multiplier', () => {
    const result = computePointsBreakdown({
      tier: gold,
      campaigns: campaigns.filter((campaign) => ['C-004', 'C-005', 'C-006'].includes(campaign.id)),
      date: '2026-03-10',
      amountMinor: 10_000,
    });
    expect(result).toMatchObject({ campaignId: null, multiplierMilli: 1000, points: 150 });
  });

  it('the snapshot is complete and consistent with the points maths for 2,000 seeded purchases', () => {
    const next = prng(99);
    for (let index = 0; index < 2000; index += 1) {
      const amountMinor = randomInt(next, 1, 5_000_000);
      const day = randomInt(next, 1, 28);
      const month = randomInt(next, 2, 4);
      const date = `2026-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const tier = next() < 0.5 ? gold : { code: 'SILVER', earnRateMilli: 1000 };
      const result = computePointsBreakdown({
        tier,
        campaigns,
        date,
        amountMinor,
      });
      expect(result.amountMinor).toBe(amountMinor);
      expect(result.earnRateMilli).toBe(tier.earnRateMilli);
      expect(result.points).toBe(
        oraclePoints(amountMinor, tier.earnRateMilli, result.multiplierMilli),
      );
      // The multiplier is either 1x or exactly one campaign's multiplier.
      const campaign = campaigns.find((candidate) => candidate.id === result.campaignId);
      expect(result.multiplierMilli).toBe(campaign === undefined ? 1000 : campaign.multiplierMilli);
      expect(result.campaignName).toBe(campaign === undefined ? null : campaign.name);
    }
  });
});

describe('invalid input is refused, never turned into points', () => {
  const ok = { amountMinor: 100, earnRateMilli: 1000, multiplierMilli: 1000 };

  it.each([
    ['negative amount', { ...ok, amountMinor: -1 }],
    ['fractional amount', { ...ok, amountMinor: 1.5 }],
    ['NaN amount', { ...ok, amountMinor: Number.NaN }],
    ['Infinity amount', { ...ok, amountMinor: Number.POSITIVE_INFINITY }],
    ['unsafe amount', { ...ok, amountMinor: Number.MAX_SAFE_INTEGER + 1 }],
    ['negative rate', { ...ok, earnRateMilli: -1 }],
    ['fractional rate', { ...ok, earnRateMilli: 0.5 }],
    ['negative multiplier', { ...ok, multiplierMilli: -1000 }],
    ['fractional multiplier', { ...ok, multiplierMilli: 1000.5 }],
  ])('%s throws RangeError', (_name, input) => {
    expect(() => calculatePoints(input)).toThrow(RangeError);
  });

  it('a result that would not fit a safe integer throws instead of rounding', () => {
    expect(() =>
      calculatePoints({
        amountMinor: Number.MAX_SAFE_INTEGER,
        earnRateMilli: Number.MAX_SAFE_INTEGER,
        multiplierMilli: Number.MAX_SAFE_INTEGER,
      }),
    ).toThrow(RangeError);
  });
});
