import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import SqliteDatabase from 'better-sqlite3';
import { Kysely, SqliteDialect } from 'kysely';
import type { AppDb, Database } from './types.ts';

export const MEMORY_DB_PATH = ':memory:';

/** How long a connection waits for a lock held by another process before failing. */
export const BUSY_TIMEOUT_MS = 5000;

/**
 * Opens a SQLite database (a file path or `:memory:`) and wraps it in Kysely.
 *
 * - `foreign_keys = ON` on every connection (SQLite defaults to off).
 * - `journal_mode = WAL` for file databases (readers never block the writer).
 * - `busy_timeout` so a second process (for example `pnpm seed` while the server runs) waits
 *   instead of failing at once.
 *
 * The parent directory of a file database is created when missing. Kysely's SQLite driver uses a
 * single connection and runs one DB transaction at a time, which is what makes the in-memory
 * database (one connection, one database) safe for the concurrency tests.
 */
export function openDatabase(path: string): AppDb {
  const isMemory = path === MEMORY_DB_PATH;
  if (!isMemory) {
    mkdirSync(dirname(path), { recursive: true });
  }
  const sqlite = new SqliteDatabase(path);
  sqlite.pragma('foreign_keys = ON');
  sqlite.pragma(`busy_timeout = ${String(BUSY_TIMEOUT_MS)}`);
  if (!isMemory) {
    sqlite.pragma('journal_mode = WAL');
  }
  return new Kysely<Database>({ dialect: new SqliteDialect({ database: sqlite }) });
}
