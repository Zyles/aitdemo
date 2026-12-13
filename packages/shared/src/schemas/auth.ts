import { Type, type Static } from 'typebox';
import { messages } from '../messages.ts';
import { memberIdSchema, nameSchema, nullable, requiredString, userIdSchema } from './common.ts';

/** Account roles (SPEC section 12). Shown in the UI as "Admin" and "User". */
export const USER_ROLES = ['ADMIN', 'MEMBER'] as const;

/** `{ type: 'string', enum: ['ADMIN', 'MEMBER'] }`. */
export const userRoleSchema = Type.Enum(USER_ROLES, { type: 'string' });
export type UserRole = Static<typeof userRoleSchema>;

/** Longest accepted username and password (requests only; stored usernames are lower case). */
export const USERNAME_MAX_LENGTH = 64;
export const PASSWORD_MAX_LENGTH = 200;

/** A required string of 1 to `max` characters: "X is required", "X must be at most N characters". */
function credentialSchema(label: string, max: number, trim: boolean) {
  return requiredString(
    label,
    { minLength: 1, maxLength: max },
    {
      trim,
      abort: ['minLength'],
      keywords: {
        minLength: messages.field.required(label),
        maxLength: messages.field.tooLong(label, max),
      },
    },
  );
}

/**
 * The signed-in user, as `POST /auth/login` and `GET /auth/me` return it. `memberId` is set for
 * `MEMBER` (their own member) and `null` for `ADMIN`. Never contains the password hash.
 */
export const authUserSchema = Type.Object(
  {
    id: userIdSchema,
    username: credentialSchema('Username', USERNAME_MAX_LENGTH, false),
    displayName: nameSchema('Display name'),
    role: userRoleSchema,
    memberId: nullable(memberIdSchema),
  },
  { additionalProperties: false },
);
export type AuthUser = Static<typeof authUserSchema>;

/**
 * `POST /auth/login` body. The username is trimmed (matching is case-insensitive on the server);
 * the password is taken exactly as typed.
 */
export const loginRequestSchema = Type.Object({
  username: credentialSchema('Username', USERNAME_MAX_LENGTH, true),
  password: credentialSchema('Password', PASSWORD_MAX_LENGTH, false),
});
export type LoginRequest = Static<typeof loginRequestSchema>;

/** `POST /auth/login` response (the session cookie is set alongside). */
export const loginResponseSchema = Type.Object(
  { user: authUserSchema },
  { additionalProperties: false },
);
export type LoginResponse = Static<typeof loginResponseSchema>;

/** `GET /auth/me` response. */
export const meResponseSchema = Type.Object(
  { user: authUserSchema },
  { additionalProperties: false },
);
export type MeResponse = Static<typeof meResponseSchema>;

/** The one message for every failed login: wrong username and wrong password look the same. */
export const INVALID_LOGIN_MESSAGE = messages.auth.invalidLogin;
