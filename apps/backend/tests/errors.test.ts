import { SchemaValidationError, tierDtoSchema } from '@aitdemo/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import type { FastifyTypeProviderDefault, InjectOptions } from 'fastify';
import { buildApp, type App } from '../src/app.ts';
import { TEST_SCRYPT_PARAMS } from '../src/auth/password.ts';
import type { AppDb } from '../src/db/types.ts';
import {
  RequestValidationError,
  toErrorResponse,
  VALIDATION_FAILED_MESSAGE,
} from '../src/http/error-handler.ts';
import { createAuthService } from '../src/modules/auth/auth.service.ts';
import { API, CSRF_HEADERS, createTestDb, errorBody, jsonBody, loginCookie } from './helpers.ts';

const GOLD = { code: 'GOLD', name: 'Gold', earnRateMilli: 1500, sortOrder: 1 };

describe('error envelope over HTTP', () => {
  let db: AppDb;
  let app: App;
  let adminHeaders: Record<string, string>;

  /** Requests as the admin, with the CSRF header. */
  function inject(options: InjectOptions) {
    return app.inject({ ...options, headers: { ...adminHeaders, ...options.headers } });
  }

  beforeEach(async () => {
    db = await createTestDb();
    app = await buildApp({ db });
    app.get('/boom', () => {
      throw new Error('secret internal detail');
    });
    // Responses are serialized from the schema (fast-json-stringify), not validated. The default
    // type provider lets these routes return values the TypeBox types would refuse.
    const untyped = app.withTypeProvider<FastifyTypeProviderDefault>();
    const tierResponse = { schema: { response: { 200: tierDtoSchema } } };
    untyped.get('/leaky-tier', tierResponse, () => ({ ...GOLD, secret: 'x' }));
    untyped.get('/broken-tier', tierResponse, () => ({ code: 'GOLD', name: 'Gold' }));
    untyped.get('/wrong-type-tier', tierResponse, () => ({ ...GOLD, earnRateMilli: 'many' }));
    await createAuthService(db, { passwordParams: TEST_SCRYPT_PARAMS }).createUser({
      username: 'admin',
      displayName: 'Admin',
      password: 'admin123',
      role: 'ADMIN',
      memberId: null,
    });
    await app.ready();
    adminHeaders = { ...CSRF_HEADERS, cookie: await loginCookie(app, 'admin', 'admin123') };
  });

  afterEach(async () => {
    await app.close();
    await db.destroy();
  });

  it('returns 500 INTERNAL with no stack or internal message', async () => {
    const response = await inject({ method: 'GET', url: '/boom' });
    expect(response.statusCode).toBe(500);
    expect(jsonBody(response)).toEqual({
      error: { code: 'INTERNAL', message: 'An unexpected error occurred' },
    });
    expect(response.body).not.toContain('secret');
    expect(response.body).not.toContain('stack');
  });

  it('drops properties a response schema does not list (nothing internal leaks)', async () => {
    const response = await inject({ method: 'GET', url: '/leaky-tier' });
    expect(response.statusCode).toBe(200);
    expect(jsonBody(response)).toEqual(GOLD);
  });

  it('answers 500 INTERNAL, not a partial body, when a response misses a required field', async () => {
    const response = await inject({ method: 'GET', url: '/broken-tier' });
    expect(response.statusCode).toBe(500);
    expect(jsonBody(response)).toEqual({
      error: { code: 'INTERNAL', message: 'An unexpected error occurred' },
    });
  });

  it('answers 500 INTERNAL when a response number field holds text', async () => {
    const response = await inject({ method: 'GET', url: '/wrong-type-tier' });
    expect(response.statusCode).toBe(500);
    expect(errorBody(response).error.code).toBe('INTERNAL');
  });

  it('returns 404 NOT_FOUND for an unknown API route', async () => {
    const response = await inject({ method: 'GET', url: `${API}/nope` });
    expect(response.statusCode).toBe(404);
    expect(jsonBody(response)).toEqual({
      error: { code: 'NOT_FOUND', message: 'Route GET /api/v1/nope was not found' },
    });
  });

  it('returns 404 NOT_FOUND for unknown pages when no frontend is served', async () => {
    const response = await inject({ method: 'GET', url: '/members' });
    expect(response.statusCode).toBe(404);
    expect(errorBody(response).error.code).toBe('NOT_FOUND');
  });

  it('returns 400 VALIDATION_ERROR for malformed JSON', async () => {
    const response = await inject({
      method: 'POST',
      url: `${API}/transactions`,
      payload: '{"id": "TX-001",',
      headers: { 'content-type': 'application/json' },
    });
    expect(response.statusCode).toBe(400);
    const body = errorBody(response);
    expect(body.error.code).toBe('VALIDATION_ERROR');
    expect(body.error.fieldErrors).toBeUndefined();
  });

  it('returns 400 VALIDATION_ERROR for an unsupported content type', async () => {
    const response = await inject({
      method: 'POST',
      url: `${API}/transactions`,
      payload: 'id=TX-001',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    });
    expect(response.statusCode).toBe(400);
    expect(errorBody(response).error.code).toBe('VALIDATION_ERROR');
  });

  it('uses the envelope shape for every error (code, message, optional fieldErrors only)', async () => {
    const responses = [
      await inject({ method: 'GET', url: '/boom' }),
      await inject({ method: 'GET', url: `${API}/transactions/TX-404` }),
      await inject({ method: 'POST', url: `${API}/members`, payload: {} }),
    ];
    for (const response of responses) {
      const body = jsonBody(response);
      expect(Object.keys(errorBody(response))).toEqual(['error']);
      const keys =
        typeof body === 'object' &&
        body !== null &&
        'error' in body &&
        typeof body.error === 'object'
          ? Object.keys(body.error ?? {})
          : [];
      expect(keys.every((key) => ['code', 'message', 'fieldErrors'].includes(key))).toBe(true);
    }
  });
});

describe('toErrorResponse', () => {
  it('maps a plain 404 status to NOT_FOUND', () => {
    expect(toErrorResponse({ statusCode: 404 })).toEqual({
      statusCode: 404,
      body: { error: { code: 'NOT_FOUND', message: 'Not found' } },
      unexpected: false,
    });
  });

  it('maps other client errors to VALIDATION_ERROR', () => {
    expect(toErrorResponse({ statusCode: 413 }).body).toEqual({
      error: { code: 'VALIDATION_ERROR', message: 'Bad request' },
    });
    const error = Object.assign(new Error('Body is too large'), { statusCode: 413 });
    expect(toErrorResponse(error).body.error.message).toBe('Body is too large');
  });

  it('maps everything else to INTERNAL', () => {
    for (const value of [
      'text',
      null,
      { statusCode: '400' },
      { statusCode: 503 },
      new Error('x'),
    ]) {
      const response = toErrorResponse(value);
      expect(response.statusCode).toBe(500);
      expect(response.unexpected).toBe(true);
    }
  });
});

describe('validation issue mapping', () => {
  it('answers a rejected request with 400 and its fieldErrors as they are', () => {
    const fieldErrors = { amount: ['Amount must be greater than 0'], 'tierCodes.0': ['x'] };
    expect(toErrorResponse(new RequestValidationError(fieldErrors))).toEqual({
      statusCode: 400,
      body: {
        error: { code: 'VALIDATION_ERROR', message: VALIDATION_FAILED_MESSAGE, fieldErrors },
      },
      unexpected: false,
    });
  });

  it('turns Ajv instance paths into request field names', () => {
    const response = toErrorResponse({
      statusCode: 400,
      validation: [
        { instancePath: '/amount', message: 'A' },
        { instancePath: '/tierCodes/0', message: 'B' },
        { instancePath: '', message: 'C' },
        { instancePath: '', keyword: 'required', params: { missingProperty: 'id' } },
      ],
    });
    expect(response.statusCode).toBe(400);
    expect(response.body.error.fieldErrors).toEqual({
      amount: ['A'],
      'tierCodes.0': ['B'],
      _form: ['C'],
      id: ['Invalid value'],
    });
  });

  it('groups messages per field without duplicates', () => {
    const response = toErrorResponse({
      statusCode: 400,
      validation: [
        { instancePath: '/amount', message: 'A' },
        { instancePath: '/amount', message: 'A' },
        { instancePath: '/amount', message: 'B' },
        { instancePath: '/id' },
      ],
    });
    expect(response.body.error.fieldErrors).toEqual({ amount: ['A', 'B'], id: ['Invalid value'] });
  });

  it('keeps a validation list it cannot read, and a corrupt stored value, out of the 400', () => {
    // Not Ajv issues: a generic client error, without fieldErrors.
    const odd = toErrorResponse({ statusCode: 400, validation: [{ path: 'x' }] });
    expect(odd.body).toEqual({ error: { code: 'VALIDATION_ERROR', message: 'Bad request' } });
    // `parse` on stored data (a corrupt row) is a server fault: 500, not the caller's 400.
    const stored = toErrorResponse(new SchemaValidationError({ _form: ['corrupt'] }));
    expect(stored.statusCode).toBe(500);
    expect(stored.unexpected).toBe(true);
  });
});
