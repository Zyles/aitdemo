import {
  apiErrorBodySchema,
  CSRF_HEADER_NAME,
  CSRF_HEADER_VALUE,
  parse,
  SESSION_COOKIE_NAME,
  type ApiErrorBody,
} from '@aitdemo/shared';
import type { InjectOptions, LightMyRequestResponse } from 'fastify';
import { sql } from 'kysely';
import { type Static, type TSchema, Type } from 'typebox';
import { type App, buildApp, type BuildAppOptions } from '../src/app.ts';
import { TEST_SCRYPT_PARAMS } from '../src/auth/password.ts';
import { MEMORY_DB_PATH, openDatabase } from '../src/db/connection.ts';
import type { IdEntity } from '../src/db/id-mapping.ts';
import { migrateToLatest } from '../src/db/migrations.ts';
import type { AppDb, DbExecutor } from '../src/db/types.ts';
import { DEMO_USERS, seedDemoData } from '../src/demo-seed.ts';
import { createAuthService } from '../src/modules/auth/auth.service.ts';

export const FIXED_NOW = new Date('2026-12-06T10:00:00.000Z');
export const fixedClock = (): Date => FIXED_NOW;

export const API = '/api/v1';

/** The table that owns each entity's integer key (and its row in `sqlite_sequence`). */
const TABLE_OF = {
  member: 'members',
  campaign: 'campaigns',
  user: 'users',
  transaction: 'transactions',
} as const satisfies Record<IdEntity | 'transaction', string>;

/**
 * The highest key SQLite has handed out or seen for `entity` (`sqlite_sequence.seq`), or 0 when
 * the table has never had a row. Deleted rows do not lower it. Tests use it to prove that a
 * failed request did not consume a key.
 */
export async function readHighWaterMark(
  db: DbExecutor,
  entity: IdEntity | 'transaction',
): Promise<number> {
  const table = TABLE_OF[entity];
  const { rows } = await sql<{ seq: number }>`
    select seq from sqlite_sequence where name = ${table}`.execute(db);
  return rows[0]?.seq ?? 0;
}

/** The CSRF header every state-changing request needs. */
export const CSRF_HEADERS = { [CSRF_HEADER_NAME]: CSRF_HEADER_VALUE };

/** A fresh in-memory database with the real migrations applied. */
export async function createTestDb(path: string = MEMORY_DB_PATH): Promise<AppDb> {
  const db = openDatabase(path);
  await migrateToLatest(db);
  return db;
}

/** The seeded demo accounts. `admin` also exists in unseeded test apps. */
export type TestUser = 'admin' | 'anna' | 'erik';

export interface TestInjectOptions extends InjectOptions {
  /** Who sends the request (default `admin`); `null` sends no session cookie. */
  readonly as?: TestUser | null;
  /** Send `X-Requested-With: aitdemo` (default true). */
  readonly csrf?: boolean;
}

export interface TestContext {
  readonly app: App;
  readonly db: AppDb;
  /**
   * `app.inject` signed in as `options.as` (admin by default) with the CSRF header. Sessions are
   * opened through `POST /auth/login` once per user and reused.
   */
  inject(options: TestInjectOptions): Promise<LightMyRequestResponse>;
  /** The `Cookie` header value of a fresh login. */
  login(user: TestUser): Promise<string>;
  close(): Promise<void>;
}

export interface TestAppOptions extends Partial<Omit<BuildAppOptions, 'db'>> {
  /** Insert the demo data first, including the three demo users (default true). */
  readonly seed?: boolean;
  /** Use this database instead of a fresh in-memory one. */
  readonly db?: AppDb;
}

function passwordOf(user: TestUser): string {
  const demo = DEMO_USERS.find((candidate) => candidate.username === user);
  if (demo === undefined) {
    throw new Error(`No demo user ${user}`);
  }
  return demo.password;
}

/** Opens a session through the real login route; returns the `Cookie` header value. */
export async function loginCookie(app: App, username: string, password: string): Promise<string> {
  const response = await app.inject({
    method: 'POST',
    url: `${API}/auth/login`,
    headers: CSRF_HEADERS,
    payload: { username, password },
  });
  const cookie = response.cookies.find((c) => c.name === SESSION_COOKIE_NAME);
  if (response.statusCode !== 200 || cookie === undefined) {
    throw new Error(`Login as ${username} failed: ${String(response.statusCode)} ${response.body}`);
  }
  return `${SESSION_COOKIE_NAME}=${cookie.value}`;
}

/**
 * Builds the app on an in-memory database (seeded by default). Unseeded apps still get the
 * `admin` user, so admin requests work on an empty shop. Passwords use cheap scrypt parameters.
 */
export async function createTestApp(options: TestAppOptions = {}): Promise<TestContext> {
  const { seed = true, db: givenDb, ...appOptions } = options;
  const db = givenDb ?? (await createTestDb());
  if (seed) {
    await seedDemoData(db, { now: fixedClock, passwordParams: TEST_SCRYPT_PARAMS });
  } else {
    const admin = await db
      .selectFrom('users')
      .select('id')
      .where('username', '=', 'admin')
      .execute();
    if (admin.length === 0) {
      const auth = createAuthService(db, { now: fixedClock, passwordParams: TEST_SCRYPT_PARAMS });
      await auth.createUser({
        username: 'admin',
        displayName: 'Admin',
        password: passwordOf('admin'),
        role: 'ADMIN',
        memberId: null,
      });
    }
  }
  const app = await buildApp({ now: fixedClock, ...appOptions, db });
  await app.ready();

  const sessions = new Map<TestUser, string>();
  async function login(user: TestUser): Promise<string> {
    return loginCookie(app, user, passwordOf(user));
  }
  async function sessionOf(user: TestUser): Promise<string> {
    const existing = sessions.get(user);
    if (existing !== undefined) {
      return existing;
    }
    const cookie = await login(user);
    sessions.set(user, cookie);
    return cookie;
  }

  return {
    app,
    db,
    login,
    async inject({ as = 'admin', csrf = true, headers, ...rest }) {
      const cookie = as === null ? {} : { cookie: await sessionOf(as) };
      return app.inject({
        ...rest,
        headers: { ...(csrf ? CSRF_HEADERS : {}), ...cookie, ...headers },
      });
    },
    async close() {
      await app.close();
      await db.destroy();
    },
  };
}

/** The response body as `unknown` JSON (never `any`). */
export function jsonBody(response: { body: string }): unknown {
  const value: unknown = JSON.parse(response.body);
  return value;
}

/**
 * Parses the response body with a TypeBox schema (the shared `parse`: throws on a mismatch, drops
 * properties the schema does not list).
 */
export function parseBody<S extends TSchema>(schema: S, response: { body: string }): Static<S> {
  return parse(schema, jsonBody(response));
}

/** Parses an error envelope body. */
export function errorBody(response: { body: string }): ApiErrorBody {
  return parse(apiErrorBodySchema, jsonBody(response));
}

/**
 * `{ [key: string]: T }` for test-only parsing. Written with `additionalProperties`, because the
 * shared `parse` keeps only the properties a schema lists or `additionalProperties` describes:
 * `Type.Record` (`patternProperties`) would come back empty.
 */
export function recordOf<T extends TSchema>(item: T) {
  return Type.Unsafe<Record<string, Static<T>>>({ type: 'object', additionalProperties: item });
}

/** Field names that carry errors in an error envelope, sorted. */
export function fieldErrorKeys(response: { body: string }): string[] {
  return Object.keys(errorBody(response).error.fieldErrors ?? {}).toSorted();
}
