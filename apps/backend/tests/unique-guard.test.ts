import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import * as repository from '../src/modules/transactions/transactions.repository.ts';
import { API, createTestApp, errorBody, type TestContext } from './helpers.ts';

// Spy on the repository so a test can make one call fail or answer something the real database
// would not. With `spy: true` every function still runs the real code until a test overrides it.
// (The duplicate guard itself, INSERT ... ON CONFLICT DO NOTHING on the UNIQUE index, is tested
// against the real database, including concurrent requests: see transactions-rigid.test.ts and
// id-sequence.test.ts.)
vi.mock('../src/modules/transactions/transactions.repository.ts', { spy: true });

let ctx: TestContext;

beforeEach(async () => {
  ctx = await createTestApp();
});

afterEach(async () => {
  // Back to the real functions: a module mock from `spy: true` is reset, not restored.
  vi.resetAllMocks();
  vi.restoreAllMocks();
  await ctx.close();
});

describe('database failures are answered cleanly', () => {
  it('a known transaction ID reported by the insert is answered from the stored row', async () => {
    // The insert says "already there" for an ID the table really holds: a replay (200).
    vi.mocked(repository.insertTransaction).mockResolvedValue(false);
    const before = await repository.countTransactions(ctx.db);
    const same = await ctx.inject({
      method: 'POST',
      url: `${API}/transactions`,
      payload: { id: 'TX-002', transactionDate: '2026-02-15', memberId: 'M-002', amount: '100' },
    });
    expect(same.statusCode).toBe(200);
    expect(same.headers['idempotent-replayed']).toBe('true');
    const different = await ctx.inject({
      method: 'POST',
      url: `${API}/transactions`,
      payload: { id: 'TX-002', transactionDate: '2026-03-10', memberId: 'M-002', amount: '100' },
    });
    expect(different.statusCode).toBe(409);
    expect(errorBody(different).error.code).toBe('TRANSACTION_ID_REUSED');
    expect(await repository.countTransactions(ctx.db)).toBe(before);
  });

  it('maps a foreign key failure on delete to 409 CONFLICT', async () => {
    // Pretend the "has transactions" pre-check found none: the FK constraint still refuses.
    vi.mocked(repository.countTransactions).mockResolvedValue(0);
    const member = await ctx.inject({ method: 'DELETE', url: `${API}/members/M-001` });
    expect(member.statusCode).toBe(409);
    expect(errorBody(member).error).toEqual({
      code: 'CONFLICT',
      message: 'Member M-001 is still referenced and cannot be deleted',
    });
    const campaign = await ctx.inject({ method: 'DELETE', url: `${API}/campaigns/C-001` });
    expect(campaign.statusCode).toBe(409);
    expect(errorBody(campaign).error.code).toBe('CONFLICT');
  });

  it('turns other insert failures into a 500 without details', async () => {
    vi.mocked(repository.insertTransaction).mockRejectedValue(new Error('disk on fire'));
    const response = await ctx.inject({
      method: 'POST',
      url: `${API}/transactions`,
      payload: { id: 'TX-006', transactionDate: '2026-03-10', memberId: 'M-002', amount: '100' },
    });
    expect(response.statusCode).toBe(500);
    expect(errorBody(response)).toEqual({
      error: { code: 'INTERNAL', message: 'An unexpected error occurred' },
    });
    expect(response.body).not.toContain('disk on fire');
  });
});
