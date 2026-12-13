import { type AuthUser, parse, type UserRole, userRoleSchema } from '@aitdemo/shared';
import { toDisplayId, toDisplayIdOrNull } from '../../db/id-mapping.ts';
import type { DbExecutor } from '../../db/types.ts';

/** A user without the password hash: what the rest of the app may see. */
export interface UserRecord {
  readonly id: number;
  readonly username: string;
  readonly displayName: string;
  readonly role: UserRole;
  /** Set for MEMBER users. */
  readonly memberId: number | null;
}

/** A user with the hash, only for checking a password at login. */
export interface UserWithHash extends UserRecord {
  readonly passwordHash: string;
}

interface UserRow {
  id: number;
  username: string;
  display_name: string;
  role: string;
  member_id: number | null;
}

function toUserRecord(row: UserRow): UserRecord {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    // The CHECK constraint allows only the two roles; parsing keeps the type honest.
    role: parse(userRoleSchema, row.role),
    memberId: row.member_id,
  };
}

/** Record to the API shape. Integer IDs become `U-001` / `M-001` here. */
export function toAuthUser(user: UserRecord): AuthUser {
  return {
    id: toDisplayId('user', user.id),
    username: user.username,
    displayName: user.displayName,
    role: user.role,
    memberId: toDisplayIdOrNull('member', user.memberId),
  };
}

/** Looks a user up by the stored (lower-case) username. */
export async function findUserByUsername(
  db: DbExecutor,
  username: string,
): Promise<UserWithHash | undefined> {
  const row = await db
    .selectFrom('users')
    .select(['id', 'username', 'display_name', 'role', 'member_id', 'password_hash'])
    .where('username', '=', username)
    .executeTakeFirst();
  return row === undefined ? undefined : { ...toUserRecord(row), passwordHash: row.password_hash };
}

export async function findUser(db: DbExecutor, id: number): Promise<UserRecord | undefined> {
  const row = await db
    .selectFrom('users')
    .select(['id', 'username', 'display_name', 'role', 'member_id'])
    .where('id', '=', id)
    .executeTakeFirst();
  return row === undefined ? undefined : toUserRecord(row);
}

export interface NewUser {
  readonly username: string;
  readonly displayName: string;
  readonly passwordHash: string;
  readonly role: UserRole;
  readonly memberId: number | null;
  readonly createdAt: string;
}

/** Inserts a user; SQLite assigns the number (AUTOINCREMENT). Returns it. */
export async function insertUser(db: DbExecutor, user: NewUser): Promise<number> {
  const row = await db
    .insertInto('users')
    .values({
      username: user.username,
      display_name: user.displayName,
      password_hash: user.passwordHash,
      role: user.role,
      member_id: user.memberId,
      created_at: user.createdAt,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return row.id;
}

export interface NewSession {
  readonly id: string;
  readonly userId: number;
  readonly createdAt: string;
  readonly expiresAt: string;
}

export async function insertSession(db: DbExecutor, session: NewSession): Promise<void> {
  await db
    .insertInto('sessions')
    .values({
      id: session.id,
      user_id: session.userId,
      created_at: session.createdAt,
      expires_at: session.expiresAt,
    })
    .execute();
}

/**
 * The user of a session that has not expired at `nowIso`. Timestamps are ISO strings from
 * `toISOString()`, so comparing them as text compares them in time.
 */
export async function findSessionUser(
  db: DbExecutor,
  sessionId: string,
  nowIso: string,
): Promise<UserRecord | undefined> {
  const row = await db
    .selectFrom('sessions')
    .innerJoin('users', 'users.id', 'sessions.user_id')
    .select(['users.id', 'users.username', 'users.display_name', 'users.role', 'users.member_id'])
    .where('sessions.id', '=', sessionId)
    .where('sessions.expires_at', '>', nowIso)
    .executeTakeFirst();
  return row === undefined ? undefined : toUserRecord(row);
}

export async function deleteSession(db: DbExecutor, sessionId: string): Promise<void> {
  await db.deleteFrom('sessions').where('id', '=', sessionId).execute();
}

/** Purges sessions that expired at or before `nowIso`. Returns how many were removed. */
export async function deleteExpiredSessions(db: DbExecutor, nowIso: string): Promise<number> {
  const result = await db
    .deleteFrom('sessions')
    .where('expires_at', '<=', nowIso)
    .executeTakeFirst();
  return Number(result.numDeletedRows);
}
