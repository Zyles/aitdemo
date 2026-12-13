import {
  apiErrorBodySchema,
  loginRequestSchema,
  loginResponseSchema,
  meResponseSchema,
  SESSION_COOKIE_NAME,
} from '@aitdemo/shared';
import type { CookieSerializeOptions } from '@fastify/cookie';
import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { Type } from 'typebox';
import {
  baseErrorResponses,
  COOKIE_AUTH_SECURITY,
  signedInResponses,
} from '../../http/responses.ts';
import { authOf, PUBLIC_WRITE_GUARDS, SIGNED_IN_GUARDS } from '../../http/route-guards.ts';
import { type AuthService, SESSION_TTL_MS } from './auth.service.ts';

const tags = ['Auth'];

export interface AuthRoutesOptions {
  readonly service: AuthService;
  /** Adds `Secure` to the session cookie (`COOKIE_SECURE=true`, needs https). */
  readonly cookieSecure: boolean;
}

/**
 * The session cookie: HTTP-only (scripts cannot read it), SameSite=Lax (not sent on cross-site
 * POSTs), path `/`, 8 hours. No signing: the value is a random ID with nothing to forge.
 */
export function sessionCookieOptions(secure: boolean): CookieSerializeOptions {
  return {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure,
    maxAge: SESSION_TTL_MS / 1000,
  };
}

export const authRoutes: FastifyPluginAsyncTypebox<AuthRoutesOptions> = (
  app,
  { service, cookieSecure },
) => {
  const cookieOptions = sessionCookieOptions(cookieSecure);

  app.post(
    '/auth/login',
    {
      onRequest: [...PUBLIC_WRITE_GUARDS],
      schema: {
        tags,
        summary: 'Sign in',
        description:
          'Checks the username (case-insensitive) and password and sets the `sid` session cookie ' +
          '(HttpOnly, SameSite=Lax, 8 hours). A wrong username and a wrong password give the same ' +
          '401 "Invalid username or password". Needs the header `X-Requested-With: aitdemo` like ' +
          'every other POST (403 without it).',
        body: loginRequestSchema,
        response: {
          200: loginResponseSchema,
          ...baseErrorResponses,
          401: apiErrorBodySchema,
          403: apiErrorBodySchema,
        },
      },
    },
    (request, reply) => {
      const previous = request.cookies[SESSION_COOKIE_NAME];
      return service.login(request.body).then(async (result) => {
        // A new login replaces the session this browser had, if any.
        await service.logout(previous);
        reply.setCookie(SESSION_COOKIE_NAME, result.sessionId, cookieOptions);
        return { user: result.user };
      });
    },
  );

  app.post(
    '/auth/logout',
    {
      onRequest: [...PUBLIC_WRITE_GUARDS],
      schema: {
        tags,
        summary: 'Sign out',
        description:
          'Deletes the session and clears the cookie. Always 204, also without a session. Needs ' +
          '`X-Requested-With: aitdemo` (403 without it).',
        response: { 204: Type.Null(), ...baseErrorResponses, 403: apiErrorBodySchema },
      },
    },
    (request, reply) =>
      service.logout(request.cookies[SESSION_COOKIE_NAME]).then(() => {
        reply.clearCookie(SESSION_COOKIE_NAME, cookieOptions);
        reply.code(204);
        return null;
      }),
  );

  app.get(
    '/auth/me',
    {
      onRequest: [...SIGNED_IN_GUARDS],
      schema: {
        tags,
        summary: 'The signed-in user',
        description: '401 UNAUTHENTICATED when there is no valid session.',
        security: COOKIE_AUTH_SECURITY,
        response: { 200: meResponseSchema, ...baseErrorResponses, ...signedInResponses },
      },
    },
    (request) => service.me(authOf(request).user.id).then((user) => ({ user })),
  );

  return Promise.resolve();
};
