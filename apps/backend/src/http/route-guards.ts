import { CSRF_HEADER_NAME, CSRF_HEADER_VALUE, SESSION_COOKIE_NAME } from '@aitdemo/shared';
import type { FastifyInstance, FastifyRequest, onRequestHookHandler } from 'fastify';
import { type DataScope, scopeOf } from '../auth/scope.ts';
import { forbidden, unauthenticated } from '../errors.ts';
import type { AuthContext, AuthService } from '../modules/auth/auth.service.ts';

/**
 * Authentication and authorization for the REST API (SPEC section 12).
 *
 * 1. `registerSessionResolution` adds an `onRequest` hook that reads the `sid` cookie and sets
 *    `request.auth` (the session and its user, or `null`). It never rejects anything itself.
 * 2. Routes then list guards in their own `onRequest` option. Route hooks run after the
 *    instance hook above and **before body validation**, so a caller without a session gets
 *    401, not a 400 about a body they were never allowed to send. The order inside a list is the
 *    order of the checks: 401 (no session), then 403 (CSRF header, then role).
 */

declare module 'fastify' {
  interface FastifyRequest {
    /** The signed-in session, or `null`. Set for every request under `/api/v1`. */
    auth: AuthContext | null;
  }
}

/** Methods that change state and therefore need the CSRF header. */
const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export const CSRF_MESSAGE = `This request needs the header X-Requested-With: ${CSRF_HEADER_VALUE}`;

/** Sets `request.auth` from the session cookie on every request of `app` (the API scope). */
export function registerSessionResolution(app: FastifyInstance, auth: AuthService): void {
  app.decorateRequest('auth', null);
  app.addHook('onRequest', async (request) => {
    request.auth = await auth.resolveSession(request.cookies[SESSION_COOKIE_NAME]);
  });
}

/** 401 `UNAUTHENTICATED` without a valid session. */
export const requireAuth: onRequestHookHandler = (request, _reply, done) => {
  if (request.auth === null) {
    done(unauthenticated());
    return;
  }
  done();
};

/**
 * 403 `FORBIDDEN` for a POST/PUT/PATCH/DELETE without `X-Requested-With: aitdemo`. A cross-site
 * form or link cannot set a custom header, so a forged request from another site fails here even
 * though the browser sends the cookie. Reads pass.
 */
export const requireCsrfHeader: onRequestHookHandler = (request, _reply, done) => {
  if (
    STATE_CHANGING_METHODS.has(request.method) &&
    request.headers[CSRF_HEADER_NAME] !== CSRF_HEADER_VALUE
  ) {
    done(forbidden(CSRF_MESSAGE));
    return;
  }
  done();
};

/** 403 `FORBIDDEN` unless the signed-in user is an ADMIN. Must come after `requireAuth`. */
export const requireAdmin: onRequestHookHandler = (request, _reply, done) => {
  if (request.auth?.user.role !== 'ADMIN') {
    done(forbidden());
    return;
  }
  done();
};

/** Public routes that change state (login, logout): only the CSRF header. */
export const PUBLIC_WRITE_GUARDS: readonly onRequestHookHandler[] = [requireCsrfHeader];

/** Any signed-in user (ADMIN or MEMBER). Writes also need the CSRF header. */
export const SIGNED_IN_GUARDS: readonly onRequestHookHandler[] = [requireAuth, requireCsrfHeader];

/** ADMIN only: 401, then 403 for a missing CSRF header, then 403 for a MEMBER. */
export const ADMIN_GUARDS: readonly onRequestHookHandler[] = [
  requireAuth,
  requireCsrfHeader,
  requireAdmin,
];

/**
 * Guards for the routes that refuse to change a transaction (`PUT`, `PATCH`, `DELETE` on
 * `/transactions` and `/transactions/:id`, SPEC section 15). The handler itself answers 405, so
 * the order is 401 without a session, 403 for a MEMBER (or a missing CSRF header), then 405 for
 * an ADMIN.
 */
export const IMMUTABLE_TRANSACTION_ROUTE_GUARDS: readonly onRequestHookHandler[] = ADMIN_GUARDS;

/** The signed-in session of a guarded route. Throws 401 if a route forgot `requireAuth`. */
export function authOf(request: FastifyRequest): AuthContext {
  if (request.auth === null) {
    throw unauthenticated();
  }
  return request.auth;
}

/** The data scope of a guarded route's caller. */
export function scopeOfRequest(request: FastifyRequest): DataScope {
  return scopeOf(authOf(request).user);
}
