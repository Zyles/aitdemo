import {
  campaignListResponseSchema,
  INVALID_LOGIN_MESSAGE,
  loginResponseSchema,
  meResponseSchema,
  parse,
  SESSION_COOKIE_NAME,
  transactionDtoSchema,
  transactionListResponseSchema,
} from '@aitdemo/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { Type } from 'typebox';
import {
  hashPassword,
  parsePasswordHash,
  TEST_SCRYPT_PARAMS,
  verifyAgainstDummy,
  verifyPassword,
} from '../src/auth/password.ts';
import { ADMIN_ONLY_MESSAGE, AppError, SIGN_IN_REQUIRED_MESSAGE } from '../src/errors.ts';
import { CSRF_MESSAGE } from '../src/http/route-guards.ts';
import { createAuthService, SESSION_TTL_MS } from '../src/modules/auth/auth.service.ts';
import { OWN_TRANSACTIONS_ONLY_MESSAGE } from '../src/modules/transactions/transactions.service.ts';
import {
  API,
  CSRF_HEADERS,
  createTestApp,
  errorBody,
  FIXED_NOW,
  jsonBody,
  parseBody,
  recordOf,
  type TestContext,
} from './helpers.ts';

/** SPEC section 12 (login and roles) and the 401/403/405 order of SPEC section 15. */

// Table-driven checks send one request at a time, in order, so a failure names its row.
/* oxlint-disable no-await-in-loop */

const LOGIN = `${API}/auth/login`;
const LOGOUT = `${API}/auth/logout`;
const ME = `${API}/auth/me`;

/** The single `Set-Cookie` header of a response, as text. */
function setCookieHeader(response: { headers: Record<string, unknown> }): string {
  const header = response.headers['set-cookie'];
  const value = Array.isArray(header) ? header.join('\n') : header;
  if (typeof value !== 'string') {
    throw new Error('No Set-Cookie header');
  }
  return value;
}

function sidCookieOf(response: { headers: Record<string, unknown> }): string {
  const match = /(?:^|\n)sid=([^;]*)/.exec(setCookieHeader(response));
  if (match?.[1] === undefined) {
    throw new Error('No sid cookie');
  }
  return `${SESSION_COOKIE_NAME}=${match[1]}`;
}

describe('login, me and logout', () => {
  let ctx: TestContext;

  beforeEach(async () => {
    ctx = await createTestApp();
  });

  afterEach(async () => {
    await ctx.close();
  });

  function login(username: string, password: string, headers: Record<string, string> = {}) {
    return ctx.app.inject({
      method: 'POST',
      url: LOGIN,
      headers: { ...CSRF_HEADERS, ...headers },
      payload: { username, password },
    });
  }

  function me(cookie: string) {
    return ctx.app.inject({ method: 'GET', url: ME, headers: { cookie } });
  }

  it('sets an HttpOnly, SameSite=Lax session cookie for 8 hours on success', async () => {
    const response = await login('anna', 'anna123');
    expect(response.statusCode).toBe(200);
    expect(parseBody(loginResponseSchema, response)).toEqual({
      user: {
        id: 'U-002',
        username: 'anna',
        displayName: 'Anna Svensson',
        role: 'MEMBER',
        memberId: 'M-001',
      },
    });
    const header = setCookieHeader(response);
    expect(header).toMatch(/^sid=[0-9a-f]{64};/);
    expect(header).toContain('HttpOnly');
    expect(header).toContain('SameSite=Lax');
    expect(header).toContain('Path=/');
    expect(header).toContain(`Max-Age=${String(SESSION_TTL_MS / 1000)}`);
    expect(header).toContain('Max-Age=28800');
    expect(header).not.toContain('Secure');
  });

  it('adds Secure when COOKIE_SECURE is on', async () => {
    const secure = await createTestApp({ cookieSecure: true });
    try {
      const response = await secure.app.inject({
        method: 'POST',
        url: LOGIN,
        headers: CSRF_HEADERS,
        payload: { username: 'admin', password: 'admin123' },
      });
      expect(response.statusCode).toBe(200);
      expect(setCookieHeader(response)).toContain('Secure');
    } finally {
      await secure.close();
    }
  });

  it('gives a wrong password and an unknown user the identical 401 body, and no cookie', async () => {
    const wrongPassword = await login('admin', 'admin124');
    const unknownUser = await login('nobody', 'admin123');
    for (const response of [wrongPassword, unknownUser]) {
      expect(response.statusCode).toBe(401);
      expect(response.headers['set-cookie']).toBeUndefined();
    }
    expect(wrongPassword.body).toBe(unknownUser.body);
    expect(jsonBody(wrongPassword)).toEqual({
      error: { code: 'UNAUTHENTICATED', message: INVALID_LOGIN_MESSAGE },
    });
  });

  it('matches the username case-insensitively, after trimming, but not the password', async () => {
    const response = await login('  ADMIN ', 'admin123');
    expect(response.statusCode).toBe(200);
    expect(parseBody(loginResponseSchema, response).user.username).toBe('admin');
    expect((await login('admin', 'ADMIN123')).statusCode).toBe(401);
    expect((await login('admin', ' admin123')).statusCode).toBe(401);
  });

  it('rejects an empty login body with 400 field errors', async () => {
    const response = await login('', '');
    expect(response.statusCode).toBe(400);
    expect(errorBody(response).error.fieldErrors).toEqual({
      username: ['Username is required'],
      password: ['Password is required'],
    });
  });

  it('needs the CSRF header on login and logout (403)', async () => {
    const noHeader = await ctx.app.inject({
      method: 'POST',
      url: LOGIN,
      payload: { username: 'admin', password: 'admin123' },
    });
    expect(noHeader.statusCode).toBe(403);
    expect(jsonBody(noHeader)).toEqual({ error: { code: 'FORBIDDEN', message: CSRF_MESSAGE } });
    expect(noHeader.headers['set-cookie']).toBeUndefined();

    const wrongValue = await login('admin', 'admin123', { 'x-requested-with': 'XMLHttpRequest' });
    expect(wrongValue.statusCode).toBe(403);

    const logout = await ctx.app.inject({ method: 'POST', url: LOGOUT });
    expect(logout.statusCode).toBe(403);
  });

  it('GET /auth/me returns the user with a session and 401 without one', async () => {
    const cookie = await ctx.login('erik');
    const response = await me(cookie);
    expect(response.statusCode).toBe(200);
    expect(parseBody(meResponseSchema, response).user).toEqual({
      id: 'U-003',
      username: 'erik',
      displayName: 'Erik Lindqvist',
      role: 'MEMBER',
      memberId: 'M-002',
    });
    const anonymous = await ctx.app.inject({ method: 'GET', url: ME });
    expect(anonymous.statusCode).toBe(401);
    expect(jsonBody(anonymous)).toEqual({
      error: { code: 'UNAUTHENTICATED', message: SIGN_IN_REQUIRED_MESSAGE },
    });
  });

  it('treats a malformed or unknown session cookie as no session', async () => {
    for (const cookie of ['sid=abc', `sid=${'0'.repeat(64)}`, `sid=${'G'.repeat(64)}`, 'sid=']) {
      expect((await me(cookie)).statusCode).toBe(401);
    }
  });

  it('logout deletes the session (the old cookie then gets 401) and clears the cookie', async () => {
    const cookie = await ctx.login('admin');
    expect((await me(cookie)).statusCode).toBe(200);
    const response = await ctx.app.inject({
      method: 'POST',
      url: LOGOUT,
      headers: { ...CSRF_HEADERS, cookie },
    });
    expect(response.statusCode).toBe(204);
    expect(response.body).toBe('');
    const cleared = setCookieHeader(response);
    expect(cleared).toMatch(/^sid=;/);
    expect(cleared).toMatch(/Expires=Thu, 01 Jan 1970/);
    expect((await me(cookie)).statusCode).toBe(401);
    // Another session of the same user is not affected.
    expect((await me(await ctx.login('admin'))).statusCode).toBe(200);
  });

  it('logout is always 204, also without a session or with an unknown one', async () => {
    for (const headers of [CSRF_HEADERS, { ...CSRF_HEADERS, cookie: 'sid=nonsense' }]) {
      const response = await ctx.app.inject({ method: 'POST', url: LOGOUT, headers });
      expect(response.statusCode).toBe(204);
    }
  });

  it('a new login from the same browser replaces its previous session', async () => {
    const first = await ctx.login('anna');
    const response = await login('erik', 'erik123', { cookie: first });
    expect(response.statusCode).toBe(200);
    expect((await me(first)).statusCode).toBe(401);
    const second = sidCookieOf(response);
    expect(parseBody(meResponseSchema, await me(second)).user.username).toBe('erik');
  });

  it('stores only a scrypt hash, never the password', async () => {
    const users = await ctx.db
      .selectFrom('users')
      .select(['id', 'username', 'role', 'member_id', 'password_hash'])
      .orderBy('id')
      .execute();
    expect(users.map(({ password_hash: _hash, ...rest }) => rest)).toEqual([
      { id: 1, username: 'admin', role: 'ADMIN', member_id: null },
      { id: 2, username: 'anna', role: 'MEMBER', member_id: 1 },
      { id: 3, username: 'erik', role: 'MEMBER', member_id: 2 },
    ]);
    for (const user of users) {
      expect(user.password_hash).toMatch(/^scrypt\$1024\$8\$1\$[0-9a-f]{32}\$[0-9a-f]{64}$/);
      // The demo passwords are `<username>123`. (Not just '123': a random hex hash can contain it.)
      expect(user.password_hash).not.toContain(`${user.username}123`);
    }
  });
});

function at(offsetMs: number): Date {
  return new Date(FIXED_NOW.getTime() + offsetMs);
}

describe('session expiry', () => {
  let current = FIXED_NOW;
  let ctx: TestContext;

  beforeEach(async () => {
    current = FIXED_NOW;
    ctx = await createTestApp({ now: () => current });
  });

  afterEach(async () => {
    await ctx.close();
  });

  function meStatus(cookie: string) {
    return ctx.app
      .inject({ method: 'GET', url: ME, headers: { cookie } })
      .then((response) => response.statusCode);
  }

  it('accepts a session until 8 hours after login and rejects it from then on', async () => {
    const cookie = await ctx.login('anna');
    current = at(SESSION_TTL_MS - 1);
    expect(await meStatus(cookie)).toBe(200);
    current = at(SESSION_TTL_MS);
    expect(await meStatus(cookie)).toBe(401);
    current = at(SESSION_TTL_MS + 60_000);
    expect(await meStatus(cookie)).toBe(401);
  });

  it('stores the expiry 8 hours after login and purges expired sessions at the next login', async () => {
    await ctx.login('anna');
    await ctx.login('erik');
    const stored = await ctx.db.selectFrom('sessions').select(['expires_at']).execute();
    expect(stored).toEqual([
      { expires_at: at(SESSION_TTL_MS).toISOString() },
      { expires_at: at(SESSION_TTL_MS).toISOString() },
    ]);
    current = at(SESSION_TTL_MS + 1);
    await ctx.login('admin');
    const remaining = await ctx.db.selectFrom('sessions').select(['user_id']).execute();
    expect(remaining).toEqual([{ user_id: 1 }]);
  });
});

/** An example value for each path parameter. */
function concretePath(path: string): string {
  return path
    .replace('/members/{id}', '/members/M-001')
    .replace('/campaigns/{id}', '/campaigns/C-001')
    .replace('/transactions/{id}', '/transactions/TX-001')
    .replace('{code}', 'GOLD');
}

const openApiOperationsSchema = Type.Object({
  paths: recordOf(recordOf(Type.Object({ security: Type.Optional(Type.Array(Type.Unknown())) }))),
});

interface Operation {
  readonly method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  readonly url: string;
}

const methodSchema = Type.Enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);

/** Every documented operation that needs a session (has the `cookieAuth` security scheme). */
async function protectedOperations(ctx: TestContext): Promise<Operation[]> {
  const response = await ctx.inject({ method: 'GET', url: '/docs/json', as: null });
  const doc = parseBody(openApiOperationsSchema, response);
  return Object.entries(doc.paths).flatMap(([path, operations]) =>
    Object.entries(operations)
      .filter(([, operation]) => operation.security !== undefined)
      .map(([method, operation]) => {
        expect(operation.security).toEqual([{ cookieAuth: [] }]);
        return { method: parse(methodSchema, method.toUpperCase()), url: concretePath(path) };
      }),
  );
}

function payloadFor(method: Operation['method']) {
  return method === 'GET' || method === 'DELETE' ? {} : { payload: {} };
}

describe('authorization matrix', () => {
  let ctx: TestContext;

  beforeEach(async () => {
    ctx = await createTestApp();
  });

  afterEach(async () => {
    await ctx.close();
  });

  it('documents exactly the expected set of protected operations', async () => {
    const operations = await protectedOperations(ctx);
    expect(operations.map((op) => `${op.method} ${op.url}`).toSorted()).toEqual(
      [
        'GET /api/v1/auth/me',
        'GET /api/v1/dashboard',
        'GET /api/v1/tiers',
        'POST /api/v1/tiers',
        'PATCH /api/v1/tiers/GOLD',
        'GET /api/v1/members',
        'POST /api/v1/members',
        'GET /api/v1/members/M-001',
        'PATCH /api/v1/members/M-001',
        'DELETE /api/v1/members/M-001',
        'GET /api/v1/campaigns',
        'POST /api/v1/campaigns',
        'GET /api/v1/campaigns/C-001',
        'PATCH /api/v1/campaigns/C-001',
        'DELETE /api/v1/campaigns/C-001',
        'GET /api/v1/transactions',
        'POST /api/v1/transactions',
        'PUT /api/v1/transactions',
        'PATCH /api/v1/transactions',
        'DELETE /api/v1/transactions',
        'GET /api/v1/transactions/TX-001',
        'PUT /api/v1/transactions/TX-001',
        'PATCH /api/v1/transactions/TX-001',
        'DELETE /api/v1/transactions/TX-001',
        'POST /api/v1/points/preview',
      ].toSorted(),
    );
  });

  it('answers 401 on every protected route without a session (also without the CSRF header)', async () => {
    const operations = await protectedOperations(ctx);
    for (const op of operations) {
      for (const csrf of [true, false]) {
        const response = await ctx.inject({ ...op, ...payloadFor(op.method), as: null, csrf });
        expect({ op, csrf, status: response.statusCode, body: jsonBody(response) }).toEqual({
          op,
          csrf,
          status: 401,
          body: { error: { code: 'UNAUTHENTICATED', message: SIGN_IN_REQUIRED_MESSAGE } },
        });
      }
    }
  });

  it('answers 401 before validating the body', async () => {
    const response = await ctx.inject({
      method: 'POST',
      url: `${API}/transactions`,
      payload: { id: 'nonsense' },
      as: null,
    });
    expect(response.statusCode).toBe(401);
  });

  it('gives a MEMBER 403 on every write route and on the admin-only reads', async () => {
    const operations = await protectedOperations(ctx);
    const adminOnlyReads = new Set([`${API}/members`]);
    const forbiddenOps = operations.filter(
      (op) => op.method !== 'GET' || adminOnlyReads.has(op.url),
    );
    // 25 protected operations minus the 8 reads every signed-in user may make.
    expect(forbiddenOps).toHaveLength(operations.length - 8);
    const before = await ctx.db.selectFrom('transactions').select('id').execute();
    for (const op of forbiddenOps) {
      const response = await ctx.inject({ ...op, ...payloadFor(op.method), as: 'anna' });
      expect({ op, status: response.statusCode, body: jsonBody(response) }).toEqual({
        op,
        status: 403,
        body: { error: { code: 'FORBIDDEN', message: ADMIN_ONLY_MESSAGE } },
      });
    }
    expect(await ctx.db.selectFrom('transactions').select('id').execute()).toEqual(before);
  });

  it('lets a MEMBER use every signed-in read', async () => {
    for (const url of [
      ME,
      `${API}/dashboard`,
      `${API}/tiers`,
      `${API}/members/M-001`,
      `${API}/campaigns`,
      `${API}/transactions`,
      `${API}/transactions/TX-001`,
    ]) {
      const response = await ctx.inject({ method: 'GET', url, as: 'anna' });
      expect({ url, status: response.statusCode }).toEqual({ url, status: 200 });
    }
  });

  it('needs the CSRF header on writes (403 for an admin too), but not on reads', async () => {
    const write = await ctx.inject({
      method: 'POST',
      url: `${API}/members`,
      payload: { name: 'Nils', tierCode: 'GOLD' },
      csrf: false,
    });
    expect(write.statusCode).toBe(403);
    expect(errorBody(write).error.message).toBe(CSRF_MESSAGE);
    expect(await ctx.db.selectFrom('members').select('id').execute()).toHaveLength(2);

    const read = await ctx.inject({ method: 'GET', url: `${API}/members`, csrf: false });
    expect(read.statusCode).toBe(200);
  });

  it('orders the immutable transaction routes 401, then 403, then 405', async () => {
    for (const method of ['PUT', 'PATCH', 'DELETE'] as const) {
      for (const url of [`${API}/transactions`, `${API}/transactions/TX-001`]) {
        const payload = method === 'DELETE' ? {} : { payload: { amount: '1.00' } };
        const anonymous = await ctx.inject({ method, url, ...payload, as: null });
        const member = await ctx.inject({ method, url, ...payload, as: 'erik' });
        const adminWithoutCsrf = await ctx.inject({ method, url, ...payload, csrf: false });
        const admin = await ctx.inject({ method, url, ...payload });
        expect({
          method,
          url,
          statuses: [anonymous, member, adminWithoutCsrf, admin].map((r) => r.statusCode),
        }).toEqual({ method, url, statuses: [401, 403, 403, 405] });
        expect(errorBody(member).error.code).toBe('FORBIDDEN');
        expect(errorBody(admin).error.code).toBe('IMMUTABLE_TRANSACTION');
      }
    }
  });
});

describe('MEMBER data scope', () => {
  let ctx: TestContext;

  beforeEach(async () => {
    ctx = await createTestApp();
  });

  afterEach(async () => {
    await ctx.close();
  });

  async function transactionIds(as: 'anna' | 'erik' | 'admin', query = ''): Promise<string[]> {
    const response = await ctx.inject({ method: 'GET', url: `${API}/transactions${query}`, as });
    expect(response.statusCode).toBe(200);
    return parseBody(transactionListResponseSchema, response).items.map((tx) => tx.id);
  }

  it('lists only the member’s own transactions', async () => {
    expect(await transactionIds('anna')).toEqual(['TX-005', 'TX-001']);
    expect(await transactionIds('erik')).toEqual(['TX-004', 'TX-003', 'TX-002']);
    expect(await transactionIds('anna', '?memberId=M-001')).toEqual(['TX-005', 'TX-001']);
    expect(await transactionIds('anna', '?dateFrom=2026-03-01')).toEqual(['TX-005']);
    expect(await transactionIds('admin')).toHaveLength(5);
  });

  it('answers 403 when a member filters on another member', async () => {
    const response = await ctx.inject({
      method: 'GET',
      url: `${API}/transactions?memberId=M-002`,
      as: 'anna',
    });
    expect(response.statusCode).toBe(403);
    expect(jsonBody(response)).toEqual({
      error: { code: 'FORBIDDEN', message: OWN_TRANSACTIONS_ONLY_MESSAGE },
    });
  });

  it('answers 404 for another member’s transaction, exactly like a missing one', async () => {
    const own = await ctx.inject({ method: 'GET', url: `${API}/transactions/TX-001`, as: 'anna' });
    expect(parseBody(transactionDtoSchema, own).memberId).toBe('M-001');
    const other = await ctx.inject({
      method: 'GET',
      url: `${API}/transactions/TX-002`,
      as: 'anna',
    });
    const missing = await ctx.inject({
      method: 'GET',
      url: `${API}/transactions/TX-999`,
      as: 'anna',
    });
    expect(other.statusCode).toBe(404);
    expect(missing.statusCode).toBe(404);
    expect(jsonBody(other)).toEqual({
      error: { code: 'NOT_FOUND', message: 'Transaction TX-002 was not found' },
    });
    expect(errorBody(missing).error.code).toBe('NOT_FOUND');
  });

  it('answers 404 for another member’s record', async () => {
    const own = await ctx.inject({ method: 'GET', url: `${API}/members/M-002`, as: 'erik' });
    expect(own.statusCode).toBe(200);
    const other = await ctx.inject({ method: 'GET', url: `${API}/members/M-002`, as: 'anna' });
    expect(other.statusCode).toBe(404);
    expect(errorBody(other).error.code).toBe('NOT_FOUND');
  });

  it('shows a member only active campaigns that list their tier', async () => {
    const inactive = await ctx.inject({
      method: 'POST',
      url: `${API}/campaigns`,
      payload: {
        name: 'Paused Gold weekend',
        startDate: '2026-04-01',
        endDate: '2026-04-02',
        multiplierMilli: 3000,
        tierCodes: ['GOLD'],
        active: false,
      },
    });
    expect(inactive.statusCode).toBe(201);
    const bothTiers = await ctx.inject({
      method: 'POST',
      url: `${API}/campaigns`,
      payload: {
        name: 'Everyone in May',
        startDate: '2026-05-01',
        endDate: '2026-05-31',
        multiplierMilli: 1500,
        tierCodes: ['SILVER', 'GOLD'],
      },
    });
    expect(bothTiers.statusCode).toBe(201);

    async function campaignIds(as: 'anna' | 'erik' | 'admin'): Promise<string[]> {
      const response = await ctx.inject({ method: 'GET', url: `${API}/campaigns`, as });
      return parseBody(campaignListResponseSchema, response)
        .items.map((c) => c.id)
        .toSorted();
    }
    expect(await campaignIds('admin')).toEqual(['C-001', 'C-002', 'C-003']);
    expect(await campaignIds('erik')).toEqual(['C-001', 'C-003']);
    expect(await campaignIds('anna')).toEqual(['C-003']);

    const statuses = async (as: 'anna' | 'erik') =>
      Promise.all(
        ['C-001', 'C-002', 'C-003'].map(async (id) => {
          const response = await ctx.inject({ method: 'GET', url: `${API}/campaigns/${id}`, as });
          return response.statusCode;
        }),
      );
    expect(await statuses('erik')).toEqual([200, 404, 200]);
    expect(await statuses('anna')).toEqual([404, 404, 200]);
  });
});

/** Changes the first hex digit (a different but well-formed value). */
function flip(hex: string): string {
  return hex.startsWith('0') ? `1${hex.slice(1)}` : `0${hex.slice(1)}`;
}

describe('password hashing', () => {
  it('round-trips and uses a fresh salt every time', async () => {
    const first = await hashPassword('correct horse', TEST_SCRYPT_PARAMS);
    const second = await hashPassword('correct horse', TEST_SCRYPT_PARAMS);
    expect(first).not.toBe(second);
    expect(await verifyPassword('correct horse', first)).toBe(true);
    expect(await verifyPassword('correct horse', second)).toBe(true);
    expect(await verifyPassword('correct horsE', first)).toBe(false);
    expect(await verifyPassword('', first)).toBe(false);
  });

  it('defaults to N=16384, r=8, p=1', async () => {
    const stored = await hashPassword('pw');
    expect(parsePasswordHash(stored)?.params).toEqual({ N: 16_384, r: 8, p: 1 });
    expect(await verifyPassword('pw', stored)).toBe(true);
  });

  it('rejects a tampered hash, salt or cost', async () => {
    const stored = await hashPassword('secret', TEST_SCRYPT_PARAMS);
    const parts = stored.split('$');
    const tampered = [
      [...parts.slice(0, 5), flip(parts[5] ?? '')].join('$'),
      [...parts.slice(0, 4), flip(parts[4] ?? ''), parts[5]].join('$'),
      ['scrypt', '2048', ...parts.slice(2)].join('$'),
    ];
    for (const value of tampered) {
      expect(parsePasswordHash(value)).not.toBeNull();
      expect(await verifyPassword('secret', value)).toBe(false);
    }
  });

  it('never matches (and never throws on) a malformed stored value', async () => {
    const key = 'a'.repeat(64);
    const salt = 'b'.repeat(32);
    const malformed = [
      '',
      'secret',
      `bcrypt$1024$8$1$${salt}$${key}`,
      `scrypt$1000$8$1$${salt}$${key}`,
      `scrypt$2097152$8$1$${salt}$${key}`,
      `scrypt$1$8$1$${salt}$${key}`,
      `scrypt$1024$0$1$${salt}$${key}`,
      `scrypt$1024$33$1$${salt}$${key}`,
      `scrypt$1024$8$17$${salt}$${key}`,
      `scrypt$1024$8$x$${salt}$${key}`,
      `scrypt$1024$8$1$${salt.slice(2)}$${key}`,
      `scrypt$1024$8$1$${salt}$${key.toUpperCase()}`,
      `scrypt$1024$8$1$${salt}$${key}$extra`,
    ];
    for (const value of malformed) {
      expect({ value, parsed: parsePasswordHash(value) }).toEqual({ value, parsed: null });
      expect(await verifyPassword('secret', value)).toBe(false);
    }
  });

  it('refuses invalid cost parameters when hashing', async () => {
    await expect(hashPassword('pw', { N: 1000, r: 8, p: 1 })).rejects.toThrow(RangeError);
    await expect(hashPassword('pw', { N: 1024, r: 0, p: 1 })).rejects.toThrow(RangeError);
  });

  it('the unknown-user check always fails', async () => {
    expect(await verifyAgainstDummy('anything')).toBe(false);
  });
});

async function failure(run: () => Promise<unknown>): Promise<AppError> {
  try {
    await run();
  } catch (error) {
    if (error instanceof AppError) {
      return error;
    }
    throw error;
  }
  throw new Error('Expected an AppError');
}

describe('creating users', () => {
  let ctx: TestContext;

  beforeEach(async () => {
    ctx = await createTestApp();
  });

  afterEach(async () => {
    await ctx.close();
  });

  function auth() {
    return createAuthService(ctx.db, { passwordParams: TEST_SCRYPT_PARAMS });
  }

  const base = { displayName: 'Someone', password: 'pw123456' };

  it('the seed created the three demo users', async () => {
    const users = await ctx.db.selectFrom('users').select('username').orderBy('id').execute();
    expect(users.map((u) => u.username)).toEqual(['admin', 'anna', 'erik']);
  });

  it('validates the member link', async () => {
    const memberless = await failure(() =>
      auth().createUser({ ...base, username: 'x', role: 'MEMBER', memberId: null }),
    );
    expect(memberless.toBody()).toEqual({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Validation failed',
        fieldErrors: { memberId: ['A member user needs a member'] },
      },
    });
    const linkedAdmin = await failure(() =>
      auth().createUser({ ...base, username: 'x', role: 'ADMIN', memberId: 1 }),
    );
    expect(linkedAdmin.fieldErrors).toEqual({ memberId: ['An admin is not linked to a member'] });
    const missingMember = await failure(() =>
      auth().createUser({ ...base, username: 'x', role: 'MEMBER', memberId: 99 }),
    );
    expect(missingMember.fieldErrors).toEqual({ memberId: ['Member does not exist'] });
  });

  it('rejects a taken username case-insensitively with 409', async () => {
    const error = await failure(() =>
      auth().createUser({ ...base, username: ' Anna ', role: 'ADMIN', memberId: null }),
    );
    expect(error.statusCode).toBe(409);
    expect(error.message).toBe('Username anna is already taken');
  });

  it('creates a user who can sign in, with the next U- ID', async () => {
    const created = await auth().createUser({
      ...base,
      username: 'Nils',
      role: 'MEMBER',
      memberId: 2,
    });
    expect(created).toEqual({
      id: 'U-004',
      username: 'nils',
      displayName: 'Someone',
      role: 'MEMBER',
      memberId: 'M-002',
    });
    const response = await ctx.app.inject({
      method: 'POST',
      url: LOGIN,
      headers: CSRF_HEADERS,
      payload: { username: 'nils', password: 'pw123456' },
    });
    expect(response.statusCode).toBe(200);
  });

  it('a member with a user account cannot be deleted (409)', async () => {
    const response = await ctx.inject({
      method: 'POST',
      url: `${API}/members`,
      payload: {
        name: 'Nils',
        tierCode: 'GOLD',
      },
    });
    expect(response.statusCode).toBe(201);
    await auth().createUser({ ...base, username: 'nils', role: 'MEMBER', memberId: 3 });
    const deleted = await ctx.inject({ method: 'DELETE', url: `${API}/members/M-003` });
    expect(deleted.statusCode).toBe(409);
    expect(errorBody(deleted).error.code).toBe('CONFLICT');
  });

  it('the users table refuses a broken role/member link and a plain-text password', async () => {
    const row = {
      username: 'raw',
      display_name: 'Raw',
      password_hash: 'scrypt$x',
      created_at: FIXED_NOW.toISOString(),
    };
    await expect(
      ctx.db
        .insertInto('users')
        .values({ ...row, id: 50, role: 'MEMBER', member_id: null })
        .execute(),
    ).rejects.toThrow('CHECK constraint failed');
    await expect(
      ctx.db
        .insertInto('users')
        .values({ ...row, id: 51, role: 'ADMIN', member_id: 1 })
        .execute(),
    ).rejects.toThrow('CHECK constraint failed');
    await expect(
      ctx.db
        .insertInto('users')
        .values({ ...row, id: 52, role: 'ADMIN', member_id: null, password_hash: 'admin123' })
        .execute(),
    ).rejects.toThrow('CHECK constraint failed');
    await expect(
      ctx.db
        .insertInto('users')
        .values({ ...row, id: 53, role: 'ADMIN', member_id: null, username: 'Upper' })
        .execute(),
    ).rejects.toThrow('CHECK constraint failed');
  });
});
