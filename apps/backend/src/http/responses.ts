import { apiErrorBodySchema } from '@aitdemo/shared';

/**
 * Error envelope response schemas for the OpenAPI document and response serialization. Every
 * route lists 400 (validation, malformed JSON) and 500 (unexpected); routes add 404 and 409 where
 * they can happen.
 */
export const baseErrorResponses = {
  400: apiErrorBodySchema,
  500: apiErrorBodySchema,
} as const;

export const notFoundResponses = {
  ...baseErrorResponses,
  404: apiErrorBodySchema,
} as const;

export const conflictResponses = {
  ...baseErrorResponses,
  409: apiErrorBodySchema,
} as const;

export const notFoundOrConflictResponses = {
  ...baseErrorResponses,
  404: apiErrorBodySchema,
  409: apiErrorBodySchema,
} as const;

/** 401 `UNAUTHENTICATED`: every protected route. */
export const signedInResponses = { 401: apiErrorBodySchema } as const;

/** 401, plus 403 `FORBIDDEN` (role, scope or missing CSRF header). */
export const restrictedResponses = {
  401: apiErrorBodySchema,
  403: apiErrorBodySchema,
} as const;

/** OpenAPI security requirement of the protected routes: the `sid` session cookie. */
export const COOKIE_AUTH_SECURITY = [{ cookieAuth: [] }];

/** Name of the security scheme in `components.securitySchemes`. */
export const COOKIE_AUTH_SCHEME = 'cookieAuth';
