import { randomBytes } from 'node:crypto';
import {
  type AuthUser,
  INVALID_LOGIN_MESSAGE,
  type LoginRequest,
  type UserRole,
} from '@aitdemo/shared';
import {
  DEFAULT_SCRYPT_PARAMS,
  hashPassword,
  type ScryptParams,
  verifyAgainstDummy,
  verifyPassword,
} from '../../auth/password.ts';
import { isUniqueViolation } from '../../db/sqlite-errors.ts';
import type { AppDb } from '../../db/types.ts';
import { conflict, fieldError, unauthenticated } from '../../errors.ts';
import { findMember } from '../members/members.repository.ts';
import {
  deleteExpiredSessions,
  deleteSession,
  findSessionUser,
  findUser,
  findUserByUsername,
  insertSession,
  insertUser,
  toAuthUser,
  type UserRecord,
} from './auth.repository.ts';

/** Sessions last 8 hours from login (SPEC section 12). */
export const SESSION_TTL_MS = 8 * 60 * 60 * 1000;

/** 32 random bytes as 64 lower-case hex characters. */
const SESSION_ID_PATTERN = /^[0-9a-f]{64}$/;

export function newSessionId(): string {
  return randomBytes(32).toString('hex');
}

/** A signed-in request: the session and its user. */
export interface AuthContext {
  readonly sessionId: string;
  readonly user: UserRecord;
}

export interface LoginResult {
  readonly sessionId: string;
  /** When the session (and the cookie) expires. */
  readonly expiresAt: Date;
  readonly user: AuthUser;
}

export interface CreateUserInput {
  readonly username: string;
  readonly displayName: string;
  readonly password: string;
  readonly role: UserRole;
  /** Integer member ID; required for MEMBER, must be null for ADMIN. */
  readonly memberId: number | null;
}

export interface AuthService {
  /** Checks the password and opens a session. Any failure is the same 401. */
  login(input: LoginRequest): Promise<LoginResult>;
  /** Deletes the session if it exists. Never fails for an unknown or missing session. */
  logout(sessionId: string | undefined): Promise<void>;
  /** The signed-in user for a cookie value, or `null` (missing, malformed, unknown, expired). */
  resolveSession(sessionId: string | undefined): Promise<AuthContext | null>;
  /** `GET /auth/me`. */
  me(userId: number): Promise<AuthUser>;
  /** Creates a user (seed command). Uses the same hashing as everything else. */
  createUser(input: CreateUserInput): Promise<AuthUser>;
}

export interface AuthServiceOptions {
  readonly now?: () => Date;
  /** scrypt cost for new passwords. Tests pass cheap parameters. */
  readonly passwordParams?: ScryptParams;
}

/** Usernames are case-insensitive: stored and matched in lower case, trimmed. */
export function normalizeUsername(username: string): string {
  return username.trim().toLowerCase();
}

export function createAuthService(db: AppDb, options: AuthServiceOptions = {}): AuthService {
  const now = options.now ?? (() => new Date());
  const passwordParams = options.passwordParams ?? DEFAULT_SCRYPT_PARAMS;

  return {
    async login(input) {
      const user = await findUserByUsername(db, normalizeUsername(input.username));
      // An unknown user costs the same hash as a wrong password, and gets the same answer.
      const valid =
        user === undefined
          ? await verifyAgainstDummy(input.password)
          : await verifyPassword(input.password, user.passwordHash);
      if (user === undefined || !valid) {
        throw unauthenticated(INVALID_LOGIN_MESSAGE);
      }
      const createdAt = now();
      const expiresAt = new Date(createdAt.getTime() + SESSION_TTL_MS);
      const sessionId = newSessionId();
      await db.transaction().execute(async (trx) => {
        // Opportunistic clean-up: logins are rare, so this keeps the table small for free.
        await deleteExpiredSessions(trx, createdAt.toISOString());
        await insertSession(trx, {
          id: sessionId,
          userId: user.id,
          createdAt: createdAt.toISOString(),
          expiresAt: expiresAt.toISOString(),
        });
      });
      return { sessionId, expiresAt, user: toAuthUser(user) };
    },

    async logout(sessionId) {
      if (sessionId !== undefined && SESSION_ID_PATTERN.test(sessionId)) {
        await deleteSession(db, sessionId);
      }
    },

    async resolveSession(sessionId) {
      if (sessionId === undefined || !SESSION_ID_PATTERN.test(sessionId)) {
        return null;
      }
      const user = await findSessionUser(db, sessionId, now().toISOString());
      return user === undefined ? null : { sessionId, user };
    },

    async me(userId) {
      const user = await findUser(db, userId);
      if (user === undefined) {
        throw unauthenticated();
      }
      return toAuthUser(user);
    },

    async createUser(input) {
      const username = normalizeUsername(input.username);
      if (input.role === 'MEMBER' && input.memberId === null) {
        throw fieldError('memberId', 'A member user needs a member');
      }
      if (input.role === 'ADMIN' && input.memberId !== null) {
        throw fieldError('memberId', 'An admin is not linked to a member');
      }
      // Hash outside the DB transaction: it is the slow part and touches no data.
      const passwordHash = await hashPassword(input.password, passwordParams);
      return db.transaction().execute(async (trx) => {
        if (input.memberId !== null && (await findMember(trx, input.memberId)) === undefined) {
          throw fieldError('memberId', 'Member does not exist');
        }
        let id: number;
        try {
          id = await insertUser(trx, {
            username,
            displayName: input.displayName,
            passwordHash,
            role: input.role,
            memberId: input.memberId,
            createdAt: now().toISOString(),
          });
        } catch (error) {
          if (isUniqueViolation(error)) {
            throw conflict(`Username ${username} is already taken`);
          }
          throw error;
        }
        return toAuthUser({
          id,
          username,
          displayName: input.displayName,
          role: input.role,
          memberId: input.memberId,
        });
      });
    },
  };
}
