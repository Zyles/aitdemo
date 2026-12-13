import { describe, expect, it } from 'vite-plus/test';
import {
  API_BASE_PATH,
  API_ERROR_CODES,
  API_ERROR_HTTP_STATUS,
  CSRF_HEADER_NAME,
  CSRF_HEADER_VALUE,
  FORM_ERROR_KEY,
  SESSION_COOKIE_NAME,
  apiErrorBodySchema,
  apiErrorCodeSchema,
  createApiErrorBody,
  isApiErrorBody,
  parse,
  safeParse,
  toFieldErrors,
} from '../src/index.ts';

describe('API error codes', () => {
  it('lists exactly the SPEC codes', () => {
    expect(Object.values(API_ERROR_CODES)).toEqual([
      'VALIDATION_ERROR',
      'NOT_FOUND',
      'TRANSACTION_ID_REUSED',
      'CONFLICT',
      'INTERNAL',
      'IMMUTABLE_TRANSACTION',
      'UNAUTHENTICATED',
      'FORBIDDEN',
    ]);
    expect(apiErrorCodeSchema.enum).toEqual(Object.values(API_ERROR_CODES));
  });

  it('maps codes to HTTP statuses', () => {
    expect(API_ERROR_HTTP_STATUS).toEqual({
      VALIDATION_ERROR: 400,
      NOT_FOUND: 404,
      TRANSACTION_ID_REUSED: 409,
      CONFLICT: 409,
      INTERNAL: 500,
      IMMUTABLE_TRANSACTION: 405,
      UNAUTHENTICATED: 401,
      FORBIDDEN: 403,
    });
  });

  it('exposes the API base path', () => {
    expect(API_BASE_PATH).toBe('/api/v1');
  });

  it('exposes the session cookie and CSRF header names', () => {
    expect(SESSION_COOKIE_NAME).toBe('sid');
    expect(CSRF_HEADER_NAME).toBe('x-requested-with');
    expect(CSRF_HEADER_VALUE).toBe('aitdemo');
  });
});

describe('ApiErrorBody', () => {
  it('createApiErrorBody omits fieldErrors unless given', () => {
    expect(createApiErrorBody('NOT_FOUND', 'Member M-009 not found')).toEqual({
      error: { code: 'NOT_FOUND', message: 'Member M-009 not found' },
    });
    expect(
      createApiErrorBody('VALIDATION_ERROR', 'Invalid request', { amount: ['Amount is required'] }),
    ).toEqual({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid request',
        fieldErrors: { amount: ['Amount is required'] },
      },
    });
  });

  it('isApiErrorBody narrows unknown JSON', () => {
    const body: unknown = JSON.parse(
      '{"error":{"code":"TRANSACTION_ID_REUSED","message":"Transaction ID TX-003 was already used for a different transaction"}}',
    );
    expect(isApiErrorBody(body)).toBe(true);
    expect(parse(apiErrorBodySchema, body).error.code).toBe('TRANSACTION_ID_REUSED');
    expect(isApiErrorBody({ error: { code: 'TEAPOT', message: 'x' } })).toBe(false);
    expect(isApiErrorBody({ message: 'x' })).toBe(false);
    expect(isApiErrorBody(null)).toBe(false);
    expect(
      safeParse(apiErrorBodySchema, {
        error: { code: 'VALIDATION_ERROR', message: 'x', fieldErrors: { id: 'not an array' } },
      }).success,
    ).toBe(false);
  });
});

describe('toFieldErrors', () => {
  it('groups messages by path, joins nested paths, de-duplicates, and uses _form for the root', () => {
    expect(
      toFieldErrors([
        { path: ['amount'], message: 'Amount is required' },
        { path: ['amount'], message: 'Amount is required' },
        { path: ['amount'], message: 'Second message' },
        { path: ['tierCodes', 0], message: 'Bad tier' },
        { path: [], message: 'Provide at least one field' },
      ]),
    ).toEqual({
      amount: ['Amount is required', 'Second message'],
      'tierCodes.0': ['Bad tier'],
      [FORM_ERROR_KEY]: ['Provide at least one field'],
    });
  });

  it('returns an empty object for no issues', () => {
    expect(toFieldErrors([])).toEqual({});
  });
});
