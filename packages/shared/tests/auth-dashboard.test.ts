import { describe, expect, it } from 'vite-plus/test';
import type { TSchema } from 'typebox';
import {
  INVALID_LOGIN_MESSAGE,
  MONTH_STRING_PATTERN,
  PASSWORD_MAX_LENGTH,
  USERNAME_MAX_LENGTH,
  USER_ROLES,
  authUserSchema,
  dashboardDtoSchema,
  loginRequestSchema,
  loginResponseSchema,
  meResponseSchema,
  parse,
  safeParse,
  userIdSchema,
  userRoleSchema,
  validate,
  type AuthUser,
  type DashboardDto,
  type FieldErrors,
  type TransactionDto,
} from '../src/index.ts';

function fieldErrorsOf(schema: TSchema, input: unknown): FieldErrors {
  const result = validate(schema, input);
  return result.ok ? {} : result.error;
}

const ADMIN: AuthUser = {
  id: 'U-001',
  username: 'admin',
  displayName: 'Admin',
  role: 'ADMIN',
  memberId: null,
};

const ANNA: AuthUser = {
  id: 'U-002',
  username: 'anna',
  displayName: 'Anna Svensson',
  role: 'MEMBER',
  memberId: 'M-001',
};

describe('auth schemas', () => {
  it('knows the two roles', () => {
    expect(USER_ROLES).toEqual(['ADMIN', 'MEMBER']);
    expect(parse(userRoleSchema, 'MEMBER')).toBe('MEMBER');
    expect(safeParse(userRoleSchema, 'admin').success).toBe(false);
    expect(safeParse(userRoleSchema, 'USER').success).toBe(false);
  });

  it('parses user IDs as U-001', () => {
    expect(parse(userIdSchema, 'U-001')).toBe('U-001');
    expect(fieldErrorsOf(userIdSchema, 'M-001')).toEqual({
      _form: ['User ID must look like U-001'],
    });
    expect(fieldErrorsOf(userIdSchema, '')).toEqual({ _form: ['User is required'] });
  });

  it('accepts an admin and a member user', () => {
    expect(parse(authUserSchema, ADMIN)).toEqual(ADMIN);
    expect(parse(authUserSchema, ANNA)).toEqual(ANNA);
    expect(parse(loginResponseSchema, { user: ANNA })).toEqual({ user: ANNA });
    expect(parse(meResponseSchema, { user: ADMIN })).toEqual({ user: ADMIN });
  });

  it('rejects malformed users', () => {
    expect(Object.keys(fieldErrorsOf(authUserSchema, { ...ADMIN, id: 'M-001' }))).toEqual(['id']);
    expect(Object.keys(fieldErrorsOf(authUserSchema, { ...ADMIN, role: 'ROOT' }))).toEqual([
      'role',
    ]);
    expect(Object.keys(fieldErrorsOf(authUserSchema, { ...ANNA, memberId: 'C-001' }))).toEqual([
      'memberId',
    ]);
    expect(Object.keys(fieldErrorsOf(authUserSchema, { ...ADMIN, memberId: undefined }))).toEqual([
      'memberId',
    ]);
    expect(Object.keys(fieldErrorsOf(meResponseSchema, { user: null }))).toEqual(['user']);
  });

  it('login trims the username and keeps the password exactly', () => {
    expect(parse(loginRequestSchema, { username: '  anna ', password: ' anna123 ' })).toEqual({
      username: 'anna',
      password: ' anna123 ',
    });
  });

  it('login reports missing, blank and too long fields', () => {
    expect(fieldErrorsOf(loginRequestSchema, {})).toEqual({
      username: ['Username is required'],
      password: ['Password is required'],
    });
    expect(fieldErrorsOf(loginRequestSchema, { username: '   ', password: '' })).toEqual({
      username: ['Username is required'],
      password: ['Password is required'],
    });
    expect(
      fieldErrorsOf(loginRequestSchema, {
        username: 'a'.repeat(USERNAME_MAX_LENGTH + 1),
        password: 'p'.repeat(PASSWORD_MAX_LENGTH + 1),
      }),
    ).toEqual({
      username: ['Username must be at most 64 characters'],
      password: ['Password must be at most 200 characters'],
    });
    expect(
      safeParse(loginRequestSchema, {
        username: 'a'.repeat(USERNAME_MAX_LENGTH),
        password: 'p'.repeat(PASSWORD_MAX_LENGTH),
      }).success,
    ).toBe(true);
    expect(fieldErrorsOf(loginRequestSchema, { username: 1, password: 2 })).toEqual({
      username: ['Username must be a string'],
      password: ['Password must be a string'],
    });
  });

  it('has one message for every failed login', () => {
    expect(INVALID_LOGIN_MESSAGE).toBe('Invalid username or password');
  });
});

/** The seeded transactions as the API returns them. */
function tx(
  id: string,
  date: string,
  member: 'M-001' | 'M-002',
  amountMinor: number,
  points: number,
  campaign: boolean,
): TransactionDto {
  const gold = member === 'M-002';
  return {
    id,
    transactionDate: date,
    memberId: member,
    memberName: gold ? 'Erik Lindqvist' : 'Anna Svensson',
    tierCode: gold ? 'GOLD' : 'SILVER',
    tierName: gold ? 'Gold' : 'Silver',
    amountMinor,
    earnRateMilli: gold ? 1500 : 1000,
    campaignId: campaign ? 'C-001' : null,
    campaignName: campaign ? 'Gold double points, March 2026' : null,
    multiplierMilli: campaign ? 2000 : 1000,
    points,
    createdAt: '2026-12-06T10:00:00.000Z',
  };
}

const GOLD_CAMPAIGN = {
  id: 'C-001',
  name: 'Gold double points, March 2026',
  startDate: '2026-03-01',
  endDate: '2026-03-31',
  multiplierMilli: 2000,
  tierCodes: ['GOLD'],
  active: true,
};

/** SPEC section 14 oracle for the seeded database, ALL scope. */
const ORACLE_ALL: DashboardDto = {
  scope: 'ALL',
  member: null,
  kpis: {
    transactionCount: 5,
    totalAmountMinor: 49899,
    totalPoints: 797,
    averagePoints: 159.4,
    campaignTransactionCount: 1,
    campaignBonusPoints: 150,
    memberCount: 2,
  },
  pointsByMonth: [
    { month: '2026-02', transactionCount: 3, amountMinor: 29900, points: 398, bonusPoints: 0 },
    { month: '2026-03', transactionCount: 2, amountMinor: 19999, points: 399, bonusPoints: 150 },
  ],
  pointsByTier: [
    { tierCode: 'SILVER', tierName: 'Silver', transactionCount: 2, points: 200 },
    { tierCode: 'GOLD', tierName: 'Gold', transactionCount: 3, points: 597 },
  ],
  topMembers: [
    {
      memberId: 'M-002',
      memberName: 'Erik Lindqvist',
      tierName: 'Gold',
      transactionCount: 3,
      points: 597,
    },
    {
      memberId: 'M-001',
      memberName: 'Anna Svensson',
      tierName: 'Silver',
      transactionCount: 2,
      points: 200,
    },
  ],
  recentTransactions: [
    tx('TX-005', '2026-03-10', 'M-001', 10000, 100, false),
    tx('TX-004', '2026-03-10', 'M-002', 9999, 299, true),
    tx('TX-003', '2026-02-15', 'M-002', 9900, 148, false),
    tx('TX-002', '2026-02-15', 'M-002', 10000, 150, false),
    tx('TX-001', '2026-02-15', 'M-001', 10000, 100, false),
  ],
  campaigns: [GOLD_CAMPAIGN],
};

/** SPEC section 14 oracle for Anna (M-001, Silver): no campaign applies to her tier. */
const ORACLE_ANNA: DashboardDto = {
  scope: 'MEMBER',
  member: {
    id: 'M-001',
    name: 'Anna Svensson',
    tierCode: 'SILVER',
    tierName: 'Silver',
    earnRateMilli: 1000,
  },
  kpis: {
    transactionCount: 2,
    totalAmountMinor: 20000,
    totalPoints: 200,
    averagePoints: 100,
    campaignTransactionCount: 0,
    campaignBonusPoints: 0,
    memberCount: null,
  },
  pointsByMonth: [
    { month: '2026-02', transactionCount: 1, amountMinor: 10000, points: 100, bonusPoints: 0 },
    { month: '2026-03', transactionCount: 1, amountMinor: 10000, points: 100, bonusPoints: 0 },
  ],
  pointsByTier: [{ tierCode: 'SILVER', tierName: 'Silver', transactionCount: 2, points: 200 }],
  topMembers: [],
  recentTransactions: [
    tx('TX-005', '2026-03-10', 'M-001', 10000, 100, false),
    tx('TX-001', '2026-02-15', 'M-001', 10000, 100, false),
  ],
  campaigns: [],
};

const EMPTY: DashboardDto = {
  scope: 'ALL',
  member: null,
  kpis: {
    transactionCount: 0,
    totalAmountMinor: 0,
    totalPoints: 0,
    averagePoints: 0,
    campaignTransactionCount: 0,
    campaignBonusPoints: 0,
    memberCount: 0,
  },
  pointsByMonth: [],
  pointsByTier: [],
  topMembers: [],
  recentTransactions: [],
  campaigns: [],
};

function sum(values: readonly number[]): number {
  return values.reduce((a, b) => a + b, 0);
}

describe('dashboardDtoSchema', () => {
  it('parses the SPEC oracle for ALL scope, Anna and an empty shop', () => {
    expect(parse(dashboardDtoSchema, ORACLE_ALL)).toEqual(ORACLE_ALL);
    expect(parse(dashboardDtoSchema, ORACLE_ANNA)).toEqual(ORACLE_ANNA);
    expect(parse(dashboardDtoSchema, EMPTY)).toEqual(EMPTY);
  });

  it('the oracle adds up', () => {
    const { kpis, pointsByMonth, pointsByTier } = ORACLE_ALL;
    expect(sum(pointsByMonth.map((m) => m.points))).toBe(kpis.totalPoints);
    expect(sum(pointsByMonth.map((m) => m.amountMinor))).toBe(kpis.totalAmountMinor);
    expect(sum(pointsByMonth.map((m) => m.bonusPoints))).toBe(kpis.campaignBonusPoints);
    expect(sum(pointsByTier.map((t) => t.transactionCount))).toBe(kpis.transactionCount);
    expect(Math.round((kpis.totalPoints * 10) / kpis.transactionCount) / 10).toBe(
      kpis.averagePoints,
    );
  });

  it('accepts only YYYY-MM months', () => {
    expect(MONTH_STRING_PATTERN.test('2026-12')).toBe(true);
    for (const month of ['2026-13', '2026-00', '2026-1', '26-01', '2026-01-01']) {
      expect(MONTH_STRING_PATTERN.test(month)).toBe(false);
    }
    const first = ORACLE_ALL.pointsByMonth[0];
    expect(
      Object.keys(
        fieldErrorsOf(dashboardDtoSchema, {
          ...ORACLE_ALL,
          pointsByMonth: [{ ...first, month: '2026-13' }],
        }),
      ),
    ).toEqual(['pointsByMonth.0.month']);
  });

  it('rejects a wrong scope, negative or fractional counts and a missing member field', () => {
    expect(
      Object.keys(fieldErrorsOf(dashboardDtoSchema, { ...ORACLE_ALL, scope: 'ADMIN' })),
    ).toEqual(['scope']);
    expect(
      Object.keys(
        fieldErrorsOf(dashboardDtoSchema, {
          ...ORACLE_ALL,
          kpis: { ...ORACLE_ALL.kpis, campaignBonusPoints: -1, totalPoints: 1.5 },
        }),
      ).toSorted(),
    ).toEqual(['kpis.campaignBonusPoints', 'kpis.totalPoints']);
    expect(
      Object.keys(
        fieldErrorsOf(dashboardDtoSchema, {
          ...ORACLE_ALL,
          kpis: { ...ORACLE_ALL.kpis, averagePoints: -0.1 },
        }),
      ),
    ).toEqual(['kpis.averagePoints']);
    const { member: _member, ...withoutMember } = ORACLE_ANNA;
    expect(Object.keys(fieldErrorsOf(dashboardDtoSchema, withoutMember))).toEqual(['member']);
    expect(
      Object.keys(
        fieldErrorsOf(dashboardDtoSchema, {
          ...ORACLE_ANNA,
          member: { ...ORACLE_ANNA.member, id: 'U-001' },
        }),
      ),
    ).toEqual(['member.id']);
  });
});
