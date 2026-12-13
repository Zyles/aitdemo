/**
 * Canonical demo data (SPEC section 1). The backend `seed` command inserts exactly this, and the
 * tests use it to check the expected result table.
 */

export interface SeedTier {
  readonly code: string;
  readonly name: string;
  readonly earnRateMilli: number;
  readonly sortOrder: number;
}

export interface SeedMember {
  readonly id: string;
  readonly name: string;
  readonly tierCode: string;
}

export interface SeedCampaign {
  readonly id: string;
  readonly name: string;
  readonly startDate: string;
  readonly endDate: string;
  readonly multiplierMilli: number;
  readonly tierCodes: readonly string[];
  readonly active: boolean;
}

export interface SeedTransaction {
  readonly id: string;
  readonly transactionDate: string;
  readonly memberId: string;
  /** Decimal SEK string, exactly as an admin would type it. */
  readonly amount: string;
  /** Expected points (SPEC section 1 table). Not an input: used by tests to check the result. */
  readonly expectedPoints: number;
}

export interface DemoSeed {
  readonly tiers: readonly SeedTier[];
  readonly members: readonly SeedMember[];
  readonly campaigns: readonly SeedCampaign[];
  readonly transactions: readonly SeedTransaction[];
}

export const DEMO_SEED: DemoSeed = {
  tiers: [
    { code: 'SILVER', name: 'Silver', earnRateMilli: 1000, sortOrder: 1 },
    { code: 'GOLD', name: 'Gold', earnRateMilli: 1500, sortOrder: 2 },
  ],
  members: [
    { id: 'M-001', name: 'Anna Svensson', tierCode: 'SILVER' },
    { id: 'M-002', name: 'Erik Lindqvist', tierCode: 'GOLD' },
  ],
  campaigns: [
    {
      id: 'C-001',
      name: 'Gold double points, March 2026',
      startDate: '2026-03-01',
      endDate: '2026-03-31',
      multiplierMilli: 2000,
      tierCodes: ['GOLD'],
      active: true,
    },
  ],
  transactions: [
    {
      id: 'TX-001',
      transactionDate: '2026-02-15',
      memberId: 'M-001',
      amount: '100',
      expectedPoints: 100,
    },
    {
      id: 'TX-002',
      transactionDate: '2026-02-15',
      memberId: 'M-002',
      amount: '100',
      expectedPoints: 150,
    },
    {
      id: 'TX-003',
      transactionDate: '2026-02-15',
      memberId: 'M-002',
      amount: '99',
      expectedPoints: 148,
    },
    {
      id: 'TX-004',
      transactionDate: '2026-03-10',
      memberId: 'M-002',
      amount: '99.99',
      expectedPoints: 299,
    },
    {
      id: 'TX-005',
      transactionDate: '2026-03-10',
      memberId: 'M-001',
      amount: '100',
      expectedPoints: 100,
    },
  ],
};
