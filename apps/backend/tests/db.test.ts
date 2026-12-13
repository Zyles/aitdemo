import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Kysely, sql } from 'kysely';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { MEMORY_DB_PATH, openDatabase } from '../src/db/connection.ts';
import { migrateToLatest, migrations } from '../src/db/migrations.ts';
import { constraintKind, isUniqueViolation } from '../src/db/sqlite-errors.ts';
import type { AppDb } from '../src/db/types.ts';
import { createTestDb } from './helpers.ts';

async function captureError(action: () => Promise<unknown>): Promise<unknown> {
  try {
    await action();
  } catch (error) {
    return error;
  }
  throw new Error('Expected the action to fail');
}

function insertTier(db: AppDb, code: string, sortOrder: number) {
  return db
    .insertInto('tiers')
    .values({ code, name: code, earn_rate_milli: 1000, sort_order: sortOrder })
    .execute();
}

async function pragma(db: AppDb, name: string): Promise<unknown> {
  const result = await sql.raw(`pragma ${name}`).execute(db);
  return result.rows[0];
}

describe('migrations', () => {
  it('applies the initial migration once', async () => {
    const db = openDatabase(MEMORY_DB_PATH);
    try {
      expect(await migrateToLatest(db)).toEqual(['0001_initial']);
      expect(await migrateToLatest(db)).toEqual([]);
      const tables = await sql<{ name: string }>`
        select name from sqlite_master where type = 'table' and name not like 'kysely_%'
        and name not like 'sqlite_%' order by name`.execute(db);
      expect(tables.rows.map((row) => row.name)).toEqual([
        'campaigns',
        'kpi_member_month',
        'kpi_member_total',
        'kpi_month_tier',
        'members',
        'sessions',
        'tiers',
        'transactions',
        'users',
      ]);
    } finally {
      await db.destroy();
    }
  });

  it('throws with the failing migration name', async () => {
    const db = openDatabase(MEMORY_DB_PATH);
    try {
      const broken = {
        ...migrations,
        '9999_broken': {
          async up(target: Kysely<unknown>): Promise<void> {
            await sql`select * from no_such_table`.execute(target);
          },
        },
      };
      await expect(migrateToLatest(db, broken)).rejects.toThrow(
        /Database migration failed at 9999_broken/,
      );
    } finally {
      await db.destroy();
    }
  });

  it('has a working down migration', async () => {
    const db = await createTestDb();
    try {
      const initial = migrations['0001_initial'];
      await initial?.down?.(db);
      const tables = await sql<{ name: string }>`
        select name from sqlite_master where type = 'table' and name = 'transactions'`.execute(db);
      expect(tables.rows).toEqual([]);
    } finally {
      await db.destroy();
    }
  });
});

describe('schema constraints', () => {
  let db: AppDb;

  beforeEach(async () => {
    db = await createTestDb();
    await db
      .insertInto('tiers')
      .values({ code: 'GOLD', name: 'Gold', earn_rate_milli: 1500, sort_order: 1 })
      .execute();
  });

  afterEach(async () => {
    await db.destroy();
  });

  it('enforces foreign keys', async () => {
    const error = await captureError(() =>
      db
        .insertInto('members')
        .values({ id: 1, name: 'X', tier_code: 'NOPE', created_at: 'now' })
        .execute(),
    );
    expect(constraintKind(error)).toBe('foreignKey');
  });

  it('rejects a tier earn rate of 0', async () => {
    const error = await captureError(() =>
      db
        .insertInto('tiers')
        .values({ code: 'ZERO', name: 'Zero', earn_rate_milli: 0, sort_order: 2 })
        .execute(),
    );
    expect(constraintKind(error)).toBe('check');
  });

  it('rejects a negative or oversized tier sort order', async () => {
    expect(constraintKind(await captureError(() => insertTier(db, 'NEG', -1)))).toBe('check');
    expect(constraintKind(await captureError(() => insertTier(db, 'BIG', 1000)))).toBe('check');
    await insertTier(db, 'OK', 0);
    await insertTier(db, 'LAST', 999);
  });

  it('rejects a campaign that ends before it starts or has a multiplier below 1x', async () => {
    const base = {
      id: 1,
      name: 'Bad',
      start_date: '2026-03-01',
      end_date: '2026-03-31',
      multiplier_milli: 2000,
      tier_codes: '["GOLD"]',
      active: 1,
    };
    const inverted = await captureError(() =>
      db
        .insertInto('campaigns')
        .values({ ...base, start_date: '2026-04-01' })
        .execute(),
    );
    expect(constraintKind(inverted)).toBe('check');
    const lowMultiplier = await captureError(() =>
      db
        .insertInto('campaigns')
        .values({ ...base, multiplier_milli: 999 })
        .execute(),
    );
    expect(constraintKind(lowMultiplier)).toBe('check');
    await db.insertInto('campaigns').values(base).execute();
    expect(await db.selectFrom('campaigns').select('tier_codes').executeTakeFirst()).toEqual({
      tier_codes: '["GOLD"]',
    });
  });

  it('rejects a campaign whose tier list is empty or not a JSON array (no "every tier")', async () => {
    const base = {
      name: 'No tiers',
      start_date: '2026-03-01',
      end_date: '2026-03-31',
      multiplier_milli: 2000,
      active: 1,
    };
    const results = await Promise.all(
      ['[]', 'not json', '{}', '"GOLD"'].map(async (tierCodes, index) =>
        constraintKind(
          await captureError(() =>
            db
              .insertInto('campaigns')
              .values({ ...base, id: index + 1, tier_codes: tierCodes })
              .execute(),
          ),
        ),
      ),
    );
    expect(results).toEqual(['check', 'check', 'check', 'check']);
    expect(await db.selectFrom('campaigns').selectAll().execute()).toEqual([]);
  });

  it('rejects a transaction amount of 0 and a duplicate transaction ID', async () => {
    await db
      .insertInto('members')
      .values({ id: 1, name: 'A', tier_code: 'GOLD', created_at: 'now' })
      .execute();
    const row = {
      transaction_id: 'TX-001',
      transaction_date: '2026-01-01',
      member_id: 1,
      tier_code: 'GOLD',
      amount_minor: 100,
      earn_rate_milli: 1500,
      campaign_id: null,
      multiplier_milli: 1000,
      points: 1,
      created_at: 'now',
    };
    const zero = await captureError(() =>
      db
        .insertInto('transactions')
        .values({ ...row, amount_minor: 0 })
        .execute(),
    );
    expect(constraintKind(zero)).toBe('check');
    await db.insertInto('transactions').values(row).execute();
    const duplicate = await captureError(() => db.insertInto('transactions').values(row).execute());
    expect(isUniqueViolation(duplicate)).toBe(true);
  });
});

/** A driver error as better-sqlite3 reports a trigger or RESTRICT failure. */
function trigger(message: string): unknown {
  return { code: 'SQLITE_CONSTRAINT_TRIGGER', message };
}

describe('constraintKind', () => {
  it('classifies SQLite constraint codes', () => {
    expect(constraintKind({ code: 'SQLITE_CONSTRAINT_UNIQUE' })).toBe('unique');
    expect(constraintKind({ code: 'SQLITE_CONSTRAINT_PRIMARYKEY' })).toBe('unique');
    expect(constraintKind({ code: 'SQLITE_CONSTRAINT_FOREIGNKEY' })).toBe('foreignKey');
    expect(constraintKind({ code: 'SQLITE_CONSTRAINT_CHECK' })).toBe('check');
    expect(constraintKind({ code: 'SQLITE_CONSTRAINT_NOTNULL' })).toBe('notNull');
    expect(constraintKind({ code: 'SQLITE_CONSTRAINT_TRIGGER' })).toBe('other');
    expect(constraintKind({ code: 'SQLITE_CONSTRAINT' })).toBe('other');
  });

  it('tells RESTRICT foreign keys and the immutability triggers apart by message', () => {
    expect(constraintKind(trigger('FOREIGN KEY constraint failed'))).toBe('foreignKey');
    expect(constraintKind(trigger('transactions are immutable'))).toBe('immutable');
    expect(constraintKind(trigger('something else'))).toBe('other');
    expect(constraintKind({ code: 'SQLITE_CONSTRAINT_TRIGGER', message: 7 })).toBe('other');
  });

  it('returns null for anything else', () => {
    expect(constraintKind({ code: 'SQLITE_BUSY' })).toBeNull();
    expect(constraintKind({ code: 42 })).toBeNull();
    expect(constraintKind(new Error('plain'))).toBeNull();
    expect(constraintKind(null)).toBeNull();
    expect(constraintKind('SQLITE_CONSTRAINT_UNIQUE')).toBeNull();
    expect(isUniqueViolation(undefined)).toBe(false);
  });
});

describe('openDatabase', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'aitdemo-db-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('creates missing directories and enables WAL, foreign keys and a busy timeout', async () => {
    const db = openDatabase(join(dir, 'nested', 'deeper', 'test.sqlite'));
    try {
      expect(await pragma(db, 'journal_mode')).toEqual({ journal_mode: 'wal' });
      expect(await pragma(db, 'foreign_keys')).toEqual({ foreign_keys: 1 });
      expect(await pragma(db, 'busy_timeout')).toEqual({ timeout: 5000 });
    } finally {
      await db.destroy();
    }
  });

  it('keeps the default journal mode for in-memory databases', async () => {
    const db = openDatabase(MEMORY_DB_PATH);
    try {
      expect(await pragma(db, 'journal_mode')).toEqual({ journal_mode: 'memory' });
      expect(await pragma(db, 'foreign_keys')).toEqual({ foreign_keys: 1 });
    } finally {
      await db.destroy();
    }
  });
});
