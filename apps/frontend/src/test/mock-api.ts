import {
  API_ERROR_CODES,
  BASE_MULTIPLIER_MILLI,
  calculatePoints,
  computePointsBreakdown,
  CSRF_HEADER_NAME,
  CSRF_HEADER_VALUE,
  DASHBOARD_RECENT_TRANSACTIONS_LIMIT,
  DASHBOARD_TOP_MEMBERS_LIMIT,
  INVALID_LOGIN_MESSAGE,
  loginRequestSchema,
  createApiErrorBody,
  createCampaignRequestSchema,
  createMemberRequestSchema,
  createTierRequestSchema,
  createTransactionRequestSchema,
  DEMO_SEED,
  formatId,
  MAX_SORT_ORDER,
  parseSekToMinor,
  pointsPreviewRequestSchema,
  updateCampaignRequestSchema,
  updateMemberRequestSchema,
  updateTierRequestSchema,
  validate,
  type ApiErrorCode,
  type AuthUser,
  type CampaignDto,
  type DashboardDto,
  type DashboardMonth,
  type FieldErrors,
  type MemberDto,
  type PointsBreakdownDto,
  type TierDto,
  type TransactionDto,
  type UserRole,
} from '@aitdemo/shared';
import { http, HttpResponse, type JsonBodyType } from 'msw';
import { server } from '@/test/server';

/**
 * In-memory fake of the REST API (SPEC sections 6, 12 and 14) for component tests, seeded with
 * the shared DEMO_SEED and the three demo users. It uses the shared schemas and
 * `computePointsBreakdown`, so responses look like the real backend's, and it enforces the
 * session, the CSRF header and the SPEC 12 authorization matrix, and `POST /transactions`
 * follows SPEC 22 (the transaction ID is the idempotency key: 201, then 200 with
 * `Idempotent-Replayed: true` for the same details, 409 `TRANSACTION_ID_REUSED` for different
 * ones). Every request body is recorded in `requests` for assertions.
 */
export interface MockUser extends AuthUser {
  password: string;
}

export interface MockDb {
  users: MockUser[];
  tiers: TierDto[];
  members: MemberDto[];
  campaigns: CampaignDto[];
  transactions: TransactionDto[];
  nextMember: number;
  nextCampaign: number;
}

export interface RecordedRequest {
  method: string;
  path: string;
  body: unknown;
  /** The CSRF header as sent (null when missing). */
  csrf: string | null;
}

/** The demo accounts of SPEC 12 (seed values, not secrets). */
export const MOCK_USERS: readonly MockUser[] = [
  {
    id: 'U-001',
    username: 'admin',
    displayName: 'Admin',
    role: 'ADMIN',
    memberId: null,
    password: 'admin123',
  },
  {
    id: 'U-002',
    username: 'anna',
    displayName: 'Anna Svensson',
    role: 'MEMBER',
    memberId: 'M-001',
    password: 'anna123',
  },
  {
    id: 'U-003',
    username: 'erik',
    displayName: 'Erik Lindqvist',
    role: 'MEMBER',
    memberId: 'M-002',
    password: 'erik123',
  },
];

/** The public view of a mock user (no password), as `/auth/me` returns it. */
export function authUser(username: string): AuthUser {
  const user = MOCK_USERS.find((candidate) => candidate.username === username);
  if (user === undefined) throw new Error(`Unknown mock user ${username}`);
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    role: user.role,
    memberId: user.memberId,
  };
}

const CREATED_AT = '2026-01-01T00:00:00.000Z';

/** Registration time of the n-th transaction (0-based): one second apart, so order is visible. */
function registeredAt(index: number): string {
  return new Date(Date.UTC(2026, 0, 1, 0, 0, index)).toISOString();
}

function tierName(db: MockDb, code: string): string {
  return db.tiers.find((tier) => tier.code === code)?.name ?? code;
}

function breakdownFor(
  db: MockDb,
  input: { memberId: string; transactionDate: string; amountMinor: number },
): PointsBreakdownDto | null {
  const member = db.members.find((candidate) => candidate.id === input.memberId);
  const tier = db.tiers.find((candidate) => candidate.code === member?.tierCode);
  if (member === undefined || tier === undefined) {
    return null;
  }
  return computePointsBreakdown({
    tier,
    campaigns: db.campaigns.filter((campaign) => campaign.active),
    date: input.transactionDate,
    amountMinor: input.amountMinor,
  });
}

function toTransaction(
  db: MockDb,
  input: { id: string; memberId: string; transactionDate: string; amountMinor: number },
  createdAt: string,
): TransactionDto {
  const member = db.members.find((candidate) => candidate.id === input.memberId);
  const breakdown = breakdownFor(db, input);
  if (member === undefined || breakdown === null) {
    throw new Error(`Unknown member ${input.memberId}`);
  }
  return {
    id: input.id,
    transactionDate: input.transactionDate,
    memberId: member.id,
    memberName: member.name,
    tierCode: member.tierCode,
    tierName: member.tierName,
    amountMinor: input.amountMinor,
    earnRateMilli: breakdown.earnRateMilli,
    campaignId: breakdown.campaignId,
    campaignName: breakdown.campaignName,
    multiplierMilli: breakdown.multiplierMilli,
    points: breakdown.points,
    createdAt,
  };
}

/** Database matching `pnpm seed`: 2 tiers, M-001/M-002, C-001 and TX-001..TX-005 (the shop's IDs). */
export function createMockDb(): MockDb {
  const db: MockDb = {
    users: [...MOCK_USERS],
    tiers: DEMO_SEED.tiers.map((tier) => ({ ...tier })),
    members: [],
    campaigns: DEMO_SEED.campaigns.map((campaign) => ({
      ...campaign,
      tierCodes: [...campaign.tierCodes],
    })),
    transactions: [],
    nextMember: DEMO_SEED.members.length + 1,
    nextCampaign: DEMO_SEED.campaigns.length + 1,
  };
  db.members = DEMO_SEED.members.map((member) => ({
    ...member,
    tierName: tierName(db, member.tierCode),
    createdAt: CREATED_AT,
  }));
  for (const seed of DEMO_SEED.transactions) {
    const minor = parseSekToMinor(seed.amount);
    if (!minor.ok) throw new Error(`Bad seed amount ${seed.amount}`);
    db.transactions.push(
      toTransaction(
        db,
        { ...seed, amountMinor: minor.value },
        registeredAt(db.transactions.length),
      ),
    );
  }
  return db;
}

/** Transaction date newest first, then newest registered first (the real API's order). */
function sortTransactions(items: readonly TransactionDto[]): TransactionDto[] {
  return items.toSorted((a, b) =>
    a.transactionDate === b.transactionDate
      ? b.createdAt.localeCompare(a.createdAt)
      : b.transactionDate.localeCompare(a.transactionDate),
  );
}

export function apiError(
  status: number,
  code: ApiErrorCode,
  message: string,
  fieldErrors?: FieldErrors,
): HttpResponse<JsonBodyType> {
  return HttpResponse.json(createApiErrorBody(code, message, fieldErrors), { status });
}

function validationError(fieldErrors: FieldErrors): HttpResponse<JsonBodyType> {
  return apiError(400, API_ERROR_CODES.VALIDATION_ERROR, 'Request validation failed', fieldErrors);
}

function notFound(what: string): HttpResponse<JsonBodyType> {
  return apiError(404, API_ERROR_CODES.NOT_FOUND, `${what} not found`);
}

/** Absolute-URL pattern for an API path (`*` matches the test origin). */
export function apiPath(path: string): string {
  return `*/api/v1${path}`;
}

function forbidden(): HttpResponse<JsonBodyType> {
  return apiError(403, API_ERROR_CODES.FORBIDDEN, 'You do not have access to this resource');
}

function unauthenticated(): HttpResponse<JsonBodyType> {
  return apiError(401, API_ERROR_CODES.UNAUTHENTICATED, 'Sign in to continue');
}

const ANY_ROLE: readonly UserRole[] = ['ADMIN', 'MEMBER'];
const ADMIN: readonly UserRole[] = ['ADMIN'];

/** `YYYY-MM` months from `first` to `last`, both included (string maths only). */
function monthRange(first: string, last: string): string[] {
  const months: string[] = [];
  let [year, month] = first.split('-').map(Number);
  const [lastYear, lastMonth] = last.split('-').map(Number);
  if (
    year === undefined ||
    month === undefined ||
    lastYear === undefined ||
    lastMonth === undefined
  ) {
    return months;
  }
  while (year < lastYear || (year === lastYear && month <= lastMonth)) {
    months.push(`${String(year)}-${String(month).padStart(2, '0')}`);
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return months;
}

function bonusPoints(transaction: TransactionDto): number {
  const base = calculatePoints({
    amountMinor: transaction.amountMinor,
    earnRateMilli: transaction.earnRateMilli,
    multiplierMilli: BASE_MULTIPLIER_MILLI,
  });
  return Math.max(0, transaction.points - base);
}

function sum(items: readonly TransactionDto[], pick: (item: TransactionDto) => number): number {
  return items.reduce((total, item) => total + pick(item), 0);
}

/**
 * `GET /dashboard` (SPEC 14) computed from the fake database by plain scans. The real backend
 * reads pre-computed aggregate tables; the numbers are the same (the SPEC 14 oracle values for
 * the seeded data).
 */
export function dashboardFor(db: MockDb, user: AuthUser): DashboardDto {
  const memberScope = user.role === 'MEMBER';
  const member = memberScope
    ? db.members.find((candidate) => candidate.id === user.memberId)
    : undefined;
  const rows = memberScope
    ? db.transactions.filter((transaction) => transaction.memberId === user.memberId)
    : db.transactions;
  const totalPoints = sum(rows, (row) => row.points);
  const count = rows.length;

  const months = rows.map((row) => row.transactionDate.slice(0, 7)).toSorted();
  const first = months[0];
  const last = months.at(-1);
  const pointsByMonth: DashboardMonth[] =
    first === undefined || last === undefined
      ? []
      : monthRange(first, last).map((month) => {
          const inMonth = rows.filter((row) => row.transactionDate.startsWith(month));
          return {
            month,
            transactionCount: inMonth.length,
            amountMinor: sum(inMonth, (row) => row.amountMinor),
            points: sum(inMonth, (row) => row.points),
            bonusPoints: sum(inMonth, bonusPoints),
          };
        });

  // MEMBER scope: their current tier plus any tier in their history. Empty shop: no tiers.
  const tiers =
    !memberScope && rows.length === 0
      ? []
      : db.tiers
          .toSorted((a, b) => a.sortOrder - b.sortOrder)
          .filter(
            (tier) =>
              !memberScope ||
              tier.code === member?.tierCode ||
              rows.some((row) => row.tierCode === tier.code),
          );
  const memberTier = db.tiers.find((tier) => tier.code === member?.tierCode);

  const topMembers = memberScope
    ? []
    : db.members
        .map((candidate) => {
          const own = rows.filter((row) => row.memberId === candidate.id);
          return {
            memberId: candidate.id,
            memberName: candidate.name,
            tierName: candidate.tierName,
            transactionCount: own.length,
            points: sum(own, (row) => row.points),
          };
        })
        .filter((entry) => entry.transactionCount > 0)
        .toSorted((a, b) => b.points - a.points || a.memberId.localeCompare(b.memberId))
        .slice(0, DASHBOARD_TOP_MEMBERS_LIMIT);

  return {
    scope: memberScope ? 'MEMBER' : 'ALL',
    member:
      member === undefined || memberTier === undefined
        ? null
        : {
            id: member.id,
            name: member.name,
            tierCode: member.tierCode,
            tierName: member.tierName,
            earnRateMilli: memberTier.earnRateMilli,
          },
    kpis: {
      transactionCount: count,
      totalAmountMinor: sum(rows, (row) => row.amountMinor),
      totalPoints,
      averagePoints: count === 0 ? 0 : Math.round((totalPoints * 10) / count) / 10,
      campaignTransactionCount: rows.filter((row) => row.campaignId !== null).length,
      campaignBonusPoints: sum(rows, bonusPoints),
      memberCount: memberScope ? null : db.members.length,
    },
    pointsByMonth,
    pointsByTier: tiers.map((tier) => {
      const own = rows.filter((row) => row.tierCode === tier.code);
      return {
        tierCode: tier.code,
        tierName: tier.name,
        transactionCount: own.length,
        points: sum(own, (row) => row.points),
      };
    }),
    topMembers,
    recentTransactions: sortTransactions(rows).slice(0, DASHBOARD_RECENT_TRANSACTIONS_LIMIT),
    campaigns: db.campaigns.filter(
      (campaign) =>
        campaign.active && (!memberScope || campaign.tierCodes.includes(member?.tierCode ?? '')),
    ),
  };
}

export interface MockApiOptions {
  /** Demo username signed in at the start, or null for no session. Default: `admin`. */
  signedInAs?: string | null;
}

export interface MockApi {
  db: MockDb;
  requests: RecordedRequest[];
  /** The fake server's session; login and logout change it, tests may too. */
  session: { user: AuthUser | null };
}

/**
 * Installs the fake API for one test. Returns the live database, the request log and the
 * session; tests can add `server.use(...)` overrides on top (they take precedence).
 */
export function mockApi(db: MockDb = createMockDb(), options: MockApiOptions = {}): MockApi {
  const requests: RecordedRequest[] = [];
  const signedInAs = options.signedInAs === undefined ? 'admin' : options.signedInAs;
  const session: MockApi['session'] = {
    user: signedInAs === null ? null : authUser(signedInAs),
  };

  async function record(request: Request): Promise<unknown> {
    const text = await request.clone().text();
    const body: unknown = text === '' ? undefined : JSON.parse(text);
    requests.push({
      method: request.method,
      path: new URL(request.url).pathname,
      body,
      csrf: request.headers.get(CSRF_HEADER_NAME),
    });
    return body;
  }

  /**
   * The backend's check order (SPEC section 12): 401 without a session, 403 for a missing CSRF
   * header on a write, 403 for the wrong role. null = allowed.
   */
  function deny(request: Request, roles: readonly UserRole[]): HttpResponse<JsonBodyType> | null {
    if (session.user === null) return unauthenticated();
    if (request.method !== 'GET' && request.headers.get(CSRF_HEADER_NAME) !== CSRF_HEADER_VALUE) {
      return apiError(
        403,
        API_ERROR_CODES.FORBIDDEN,
        'This request needs the header X-Requested-With: aitdemo',
      );
    }
    if (!roles.includes(session.user.role)) return forbidden();
    return null;
  }

  function signedInUser(): AuthUser {
    if (session.user === null) throw new Error('deny() must run first');
    return session.user;
  }

  server.use(
    http.post(apiPath('/auth/login'), async ({ request }) => {
      const body = await record(request);
      if (request.headers.get(CSRF_HEADER_NAME) !== CSRF_HEADER_VALUE) return forbidden();
      const parsed = validate(loginRequestSchema, body);
      if (!parsed.ok) return validationError(parsed.error);
      const user = db.users.find(
        (candidate) =>
          candidate.username === parsed.value.username.toLowerCase() &&
          candidate.password === parsed.value.password,
      );
      if (user === undefined) {
        return apiError(401, API_ERROR_CODES.UNAUTHENTICATED, INVALID_LOGIN_MESSAGE);
      }
      session.user = authUser(user.username);
      return HttpResponse.json({ user: session.user });
    }),
    http.post(apiPath('/auth/logout'), async ({ request }) => {
      await record(request);
      if (request.headers.get(CSRF_HEADER_NAME) !== CSRF_HEADER_VALUE) return forbidden();
      session.user = null;
      return new HttpResponse(null, { status: 204 });
    }),
    http.get(apiPath('/auth/me'), () =>
      session.user === null ? unauthenticated() : HttpResponse.json({ user: session.user }),
    ),
    http.get(apiPath('/dashboard'), ({ request }) => {
      const denied = deny(request, ANY_ROLE);
      if (denied !== null) return denied;
      return HttpResponse.json(dashboardFor(db, signedInUser()));
    }),

    http.get(apiPath('/tiers'), ({ request }) => {
      const denied = deny(request, ANY_ROLE);
      if (denied !== null) return denied;
      return HttpResponse.json({ items: db.tiers });
    }),
    http.patch(apiPath('/tiers/:code'), async ({ request, params }) => {
      const body = await record(request);
      const denied = deny(request, ADMIN);
      if (denied !== null) return denied;
      const tier = db.tiers.find((candidate) => candidate.code === params['code']);
      if (tier === undefined) return notFound('Tier');
      const parsed = validate(updateTierRequestSchema, body);
      if (!parsed.ok) return validationError(parsed.error);
      Object.assign(tier, parsed.value);
      return HttpResponse.json(tier);
    }),
    // SPEC 20.4: sortOrder = highest + 1 (0 for the first); a taken code or a full list is a 409.
    http.post(apiPath('/tiers'), async ({ request }) => {
      const body = await record(request);
      const denied = deny(request, ADMIN);
      if (denied !== null) return denied;
      const parsed = validate(createTierRequestSchema, body);
      if (!parsed.ok) return validationError(parsed.error);
      const { code } = parsed.value;
      if (db.tiers.some((tier) => tier.code === code)) {
        return apiError(409, API_ERROR_CODES.CONFLICT, `Tier ${code} already exists`);
      }
      const sortOrder =
        db.tiers.length === 0 ? 0 : Math.max(...db.tiers.map((tier) => tier.sortOrder)) + 1;
      if (sortOrder > MAX_SORT_ORDER) {
        return apiError(
          409,
          API_ERROR_CODES.CONFLICT,
          `No room for another tier: sort order would exceed ${String(MAX_SORT_ORDER)}`,
        );
      }
      const tier: TierDto = { ...parsed.value, sortOrder };
      db.tiers.push(tier);
      return HttpResponse.json(tier, { status: 201 });
    }),

    http.get(apiPath('/members'), ({ request }) => {
      const denied = deny(request, ADMIN);
      if (denied !== null) return denied;
      return HttpResponse.json({ items: db.members });
    }),
    http.get(apiPath('/members/:id'), ({ request, params }) => {
      const denied = deny(request, ANY_ROLE);
      if (denied !== null) return denied;
      const user = signedInUser();
      const member = db.members.find((candidate) => candidate.id === params['id']);
      // A member user may read only their own member; anything else looks like it does not exist.
      if (member === undefined || (user.role === 'MEMBER' && member.id !== user.memberId)) {
        return notFound('Member');
      }
      return HttpResponse.json(member);
    }),
    http.post(apiPath('/members'), async ({ request }) => {
      const body = await record(request);
      const denied = deny(request, ADMIN);
      if (denied !== null) return denied;
      const parsed = validate(createMemberRequestSchema, body);
      if (!parsed.ok) return validationError(parsed.error);
      const member: MemberDto = {
        id: formatId('M', db.nextMember),
        name: parsed.value.name,
        tierCode: parsed.value.tierCode,
        tierName: tierName(db, parsed.value.tierCode),
        createdAt: CREATED_AT,
      };
      db.nextMember += 1;
      db.members.push(member);
      return HttpResponse.json(member, { status: 201 });
    }),
    http.patch(apiPath('/members/:id'), async ({ request, params }) => {
      const body = await record(request);
      const denied = deny(request, ADMIN);
      if (denied !== null) return denied;
      const member = db.members.find((candidate) => candidate.id === params['id']);
      if (member === undefined) return notFound('Member');
      const parsed = validate(updateMemberRequestSchema, body);
      if (!parsed.ok) return validationError(parsed.error);
      Object.assign(member, parsed.value, {
        tierName: tierName(db, parsed.value.tierCode ?? member.tierCode),
      });
      return HttpResponse.json(member);
    }),
    http.delete(apiPath('/members/:id'), async ({ request, params }) => {
      await record(request);
      const denied = deny(request, ADMIN);
      if (denied !== null) return denied;
      const id = params['id'];
      const index = db.members.findIndex((candidate) => candidate.id === id);
      if (index === -1) return notFound('Member');
      if (db.transactions.some((transaction) => transaction.memberId === id)) {
        return apiError(
          409,
          API_ERROR_CODES.CONFLICT,
          `Member ${String(id)} has transactions and cannot be deleted`,
        );
      }
      db.members.splice(index, 1);
      return new HttpResponse(null, { status: 204 });
    }),

    http.get(apiPath('/campaigns'), ({ request }) => {
      const denied = deny(request, ANY_ROLE);
      if (denied !== null) return denied;
      // A member user sees only active campaigns that list their tier (SPEC section 12).
      const user = signedInUser();
      const tierCode = db.members.find((member) => member.id === user.memberId)?.tierCode ?? '';
      const items =
        user.role === 'MEMBER'
          ? db.campaigns.filter(
              (campaign) => campaign.active && campaign.tierCodes.includes(tierCode),
            )
          : db.campaigns;
      return HttpResponse.json({ items });
    }),
    http.post(apiPath('/campaigns'), async ({ request }) => {
      const body = await record(request);
      const denied = deny(request, ADMIN);
      if (denied !== null) return denied;
      const parsed = validate(createCampaignRequestSchema, body);
      if (!parsed.ok) return validationError(parsed.error);
      const campaign: CampaignDto = {
        ...parsed.value,
        active: parsed.value.active ?? true,
        id: formatId('C', db.nextCampaign),
      };
      db.nextCampaign += 1;
      db.campaigns.push(campaign);
      return HttpResponse.json(campaign, { status: 201 });
    }),
    http.patch(apiPath('/campaigns/:id'), async ({ request, params }) => {
      const body = await record(request);
      const denied = deny(request, ADMIN);
      if (denied !== null) return denied;
      const campaign = db.campaigns.find((candidate) => candidate.id === params['id']);
      if (campaign === undefined) return notFound('Campaign');
      const parsed = validate(updateCampaignRequestSchema, body);
      if (!parsed.ok) return validationError(parsed.error);
      Object.assign(campaign, parsed.value);
      return HttpResponse.json(campaign);
    }),
    http.delete(apiPath('/campaigns/:id'), async ({ request, params }) => {
      await record(request);
      const denied = deny(request, ADMIN);
      if (denied !== null) return denied;
      const id = params['id'];
      const index = db.campaigns.findIndex((candidate) => candidate.id === id);
      if (index === -1) return notFound('Campaign');
      if (db.transactions.some((transaction) => transaction.campaignId === id)) {
        return apiError(
          409,
          API_ERROR_CODES.CONFLICT,
          `Campaign ${String(id)} is used by transactions. Deactivate it instead.`,
        );
      }
      db.campaigns.splice(index, 1);
      return new HttpResponse(null, { status: 204 });
    }),

    http.get(apiPath('/transactions'), ({ request }) => {
      const denied = deny(request, ANY_ROLE);
      if (denied !== null) return denied;
      const user = signedInUser();
      const requested = new URL(request.url).searchParams.get('memberId');
      // SPEC 12: a member user is always scoped to their own member; asking for another is 403.
      if (user.role === 'MEMBER' && requested !== null && requested !== user.memberId) {
        return forbidden();
      }
      const memberId = user.role === 'MEMBER' ? user.memberId : requested;
      const items = db.transactions.filter(
        (transaction) => memberId === null || transaction.memberId === memberId,
      );
      return HttpResponse.json({ items: sortTransactions(items) });
    }),
    http.post(apiPath('/transactions'), async ({ request }) => {
      const body = await record(request);
      const denied = deny(request, ADMIN);
      if (denied !== null) return denied;
      const parsed = validate(createTransactionRequestSchema, body);
      if (!parsed.ok) return validationError(parsed.error);
      const { id, memberId, transactionDate, amount } = parsed.value;
      if (!db.members.some((member) => member.id === memberId)) {
        return validationError({ memberId: ['Member does not exist'] });
      }
      const minor = parseSekToMinor(amount);
      if (!minor.ok) return validationError({ amount: [minor.error.message] });
      // SPEC 22: the transaction ID is the idempotency key, matched exactly (case sensitive).
      const existing = db.transactions.find((transaction) => transaction.id === id);
      if (existing !== undefined) {
        const sameDetails =
          existing.memberId === memberId &&
          existing.transactionDate === transactionDate &&
          existing.amountMinor === minor.value;
        if (!sameDetails) {
          return apiError(
            409,
            API_ERROR_CODES.TRANSACTION_ID_REUSED,
            `Transaction ID ${id} was already used for a different transaction`,
          );
        }
        return HttpResponse.json(existing, {
          status: 200,
          headers: { 'Idempotent-Replayed': 'true' },
        });
      }
      const created = toTransaction(
        db,
        { id, memberId, transactionDate, amountMinor: minor.value },
        registeredAt(db.transactions.length),
      );
      db.transactions.push(created);
      return HttpResponse.json(created, { status: 201 });
    }),

    http.post(apiPath('/points/preview'), async ({ request }) => {
      const body = await record(request);
      const denied = deny(request, ADMIN);
      if (denied !== null) return denied;
      const parsed = validate(pointsPreviewRequestSchema, body);
      if (!parsed.ok) return validationError(parsed.error);
      const minor = parseSekToMinor(parsed.value.amount);
      if (!minor.ok) return validationError({ amount: [minor.error.message] });
      const breakdown = breakdownFor(db, {
        memberId: parsed.value.memberId,
        transactionDate: parsed.value.transactionDate,
        amountMinor: minor.value,
      });
      if (breakdown === null) return validationError({ memberId: ['Member does not exist'] });
      return HttpResponse.json(breakdown);
    }),
  );

  return { db, requests, session };
}
