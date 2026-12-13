import {
  API_ERROR_CODES,
  CSRF_HEADER_NAME,
  CSRF_HEADER_VALUE,
  tierListResponseSchema,
} from '@aitdemo/shared';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import {
  ApiError,
  apiUrl,
  errorMessage,
  requestJson,
  requestVoid,
  setUnauthorizedHandler,
} from '@/api/client';
import {
  createTransaction,
  getCurrentUser,
  listTiers,
  listTransactions,
  login,
} from '@/api/endpoints';
import { apiError, apiPath, authUser, createMockDb, mockApi } from '@/test/mock-api';
import { server } from '@/test/server';

async function captureError(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ApiError) return error;
    throw error;
  }
  throw new Error('Expected the request to fail');
}

describe('api client', () => {
  it('builds absolute /api/v1 URLs and skips empty query values', () => {
    const url = apiUrl('/transactions', { memberId: 'M-001', dateFrom: '', dateTo: undefined });
    expect(url.pathname).toBe('/api/v1/transactions');
    expect(url.search).toBe('?memberId=M-001');
    expect(url.origin).toBe(window.location.origin);
  });

  it('parses a successful response with the shared schema', async () => {
    mockApi();
    const body = await requestJson('/tiers', tierListResponseSchema);
    expect(body.items.map((tier) => tier.code)).toEqual(['SILVER', 'GOLD']);
  });

  it('sends the memberId filter as a query parameter', async () => {
    mockApi();
    const items = await listTransactions({ memberId: 'M-001' });
    expect(items.map((item) => item.id)).toEqual(['TX-005', 'TX-001']);
  });

  it('createTransaction: 201 for a new ID, then a replay (200 + header) for the same details', async () => {
    const { db } = mockApi();
    const request = {
      id: 'POS-1',
      memberId: 'M-002',
      transactionDate: '2026-03-10',
      amount: '99.99',
    };
    const first = await createTransaction(request);
    expect(first.replayed).toBe(false);
    expect(first.transaction.id).toBe('POS-1');
    expect(first.transaction.points).toBe(299);

    const again = await createTransaction({ ...request });
    expect(again.replayed).toBe(true);
    expect(again.transaction).toEqual(first.transaction);
    expect(db.transactions).toHaveLength(6);
  });

  it('createTransaction: a 200 without the replay header is not a replay', async () => {
    server.use(
      http.post(apiPath('/transactions'), () =>
        HttpResponse.json(createMockDb().transactions[0], { status: 200 }),
      ),
    );
    const result = await createTransaction({
      id: 'TX-001',
      memberId: 'M-001',
      transactionDate: '2026-02-15',
      amount: '100',
    });
    expect(result.replayed).toBe(false);
  });

  it('throws an ApiError carrying the 409 TRANSACTION_ID_REUSED envelope', async () => {
    mockApi();
    const error = await captureError(
      createTransaction({
        id: 'TX-003',
        memberId: 'M-001',
        transactionDate: '2026-02-15',
        amount: '10',
      }),
    );
    expect(error.status).toBe(409);
    expect(error.code).toBe(API_ERROR_CODES.TRANSACTION_ID_REUSED);
    expect(error.message).toBe(
      'Transaction ID TX-003 was already used for a different transaction',
    );
    expect(error.fieldErrors).toEqual({});
  });

  it('matches transaction IDs exactly: tx-003 is not TX-003', async () => {
    const { db } = mockApi();
    const result = await createTransaction({
      id: 'tx-003',
      memberId: 'M-001',
      transactionDate: '2026-02-15',
      amount: '10',
    });
    expect(result.replayed).toBe(false);
    expect(db.transactions).toHaveLength(6);
  });

  it('keeps fieldErrors from a 400 VALIDATION_ERROR', async () => {
    server.use(
      http.post(apiPath('/transactions'), () =>
        apiError(400, API_ERROR_CODES.VALIDATION_ERROR, 'Request validation failed', {
          amount: ['Amount must be greater than 0'],
          transactionDate: ['Date must be a real calendar date'],
        }),
      ),
    );
    const error = await captureError(
      createTransaction({ id: 'TX-010', memberId: 'M-001', transactionDate: 'x', amount: '0' }),
    );
    expect(error.status).toBe(400);
    expect(error.code).toBe(API_ERROR_CODES.VALIDATION_ERROR);
    expect(error.fieldErrors).toEqual({
      amount: ['Amount must be greater than 0'],
      transactionDate: ['Date must be a real calendar date'],
    });
  });

  it('falls back to a code from the status when the body is not an error envelope', async () => {
    server.use(
      http.get(
        apiPath('/tiers'),
        () => new HttpResponse('<html>Bad gateway</html>', { status: 502 }),
      ),
      http.delete(apiPath('/members/:id'), () =>
        HttpResponse.json({ nope: true }, { status: 409 }),
      ),
    );
    const gateway = await captureError(requestJson('/tiers', tierListResponseSchema));
    expect(gateway.status).toBe(502);
    expect(gateway.code).toBe(API_ERROR_CODES.INTERNAL);
    expect(gateway.message).toBe('The server answered with status 502.');

    const conflict = await captureError(requestVoid('/members/M-001', { method: 'DELETE' }));
    expect(conflict.code).toBe(API_ERROR_CODES.CONFLICT);
  });

  it('rejects a 2xx response that does not match the schema', async () => {
    server.use(http.get(apiPath('/tiers'), () => HttpResponse.json({ items: [{ code: 1 }] })));
    const error = await captureError(requestJson('/tiers', tierListResponseSchema));
    expect(error.code).toBe(API_ERROR_CODES.INTERNAL);
    expect(error.message).toBe('The server sent a response in an unexpected format.');
  });

  it('reports a network failure with status 0', async () => {
    server.use(http.get(apiPath('/tiers'), () => HttpResponse.error()));
    const error = await captureError(requestJson('/tiers', tierListResponseSchema));
    expect(error.status).toBe(0);
    expect(error.message).toMatch(/Could not reach the server/);
  });

  it('turns any thrown value into a readable message', () => {
    expect(errorMessage(new Error('Boom'))).toBe('Boom');
    expect(errorMessage('nope')).toBe('Something went wrong. Please try again.');
  });
});

describe('api client: session and CSRF (SPEC 12)', () => {
  afterEach(() => {
    setUnauthorizedHandler(null);
  });

  it('sends the CSRF header on every non-GET request, never on GET', async () => {
    const seen: { method: string; csrf: string | null }[] = [];
    server.use(
      http.all(apiPath('/probe'), ({ request }) => {
        seen.push({ method: request.method, csrf: request.headers.get(CSRF_HEADER_NAME) });
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const methods = ['GET', 'POST', 'PATCH', 'DELETE'] as const;
    await Promise.all(methods.map((method) => requestVoid('/probe', { method })));
    const order: readonly string[] = methods;
    const byMethod = seen.toSorted((a, b) => order.indexOf(a.method) - order.indexOf(b.method));
    expect(byMethod).toEqual([
      { method: 'GET', csrf: null },
      { method: 'POST', csrf: CSRF_HEADER_VALUE },
      { method: 'PATCH', csrf: CSRF_HEADER_VALUE },
      { method: 'DELETE', csrf: CSRF_HEADER_VALUE },
    ]);
  });

  it('reports a 401 to the unauthorized handler', async () => {
    mockApi(undefined, { signedInAs: null });
    const onUnauthorized = vi.fn<() => void>();
    setUnauthorizedHandler(onUnauthorized);
    const error = await captureError(listTiers());
    expect(error.status).toBe(401);
    expect(error.code).toBe(API_ERROR_CODES.UNAUTHENTICATED);
    expect(onUnauthorized).toHaveBeenCalledOnce();
  });

  it('does not report the 401 of a wrong login or of /auth/me', async () => {
    mockApi(undefined, { signedInAs: null });
    const onUnauthorized = vi.fn<() => void>();
    setUnauthorizedHandler(onUnauthorized);
    const error = await captureError(login({ username: 'admin', password: 'nope' }));
    expect(error.status).toBe(401);
    await expect(getCurrentUser()).resolves.toBeNull();
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('returns the user from /auth/me and after login', async () => {
    mockApi(undefined, { signedInAs: null });
    await expect(login({ username: ' Erik ', password: 'erik123' })).resolves.toEqual(
      authUser('erik'),
    );
    await expect(getCurrentUser()).resolves.toEqual(authUser('erik'));
  });

  it('maps 401 and 403 without an error envelope to UNAUTHENTICATED and FORBIDDEN', async () => {
    server.use(
      http.get(apiPath('/tiers'), () => new HttpResponse(null, { status: 403 })),
      http.get(apiPath('/members'), () => new HttpResponse(null, { status: 401 })),
    );
    expect((await captureError(requestJson('/tiers', tierListResponseSchema))).code).toBe(
      API_ERROR_CODES.FORBIDDEN,
    );
    expect((await captureError(requestVoid('/members'))).code).toBe(
      API_ERROR_CODES.UNAUTHENTICATED,
    );
  });
});
