import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { transactionDtoSchema, transactionListResponseSchema } from '@aitdemo/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { migrateToLatest } from '../src/db/migrations.ts';
import { API, createTestApp, createTestDb, parseBody } from './helpers.ts';

describe('persistence with a file database', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'aitdemo-persist-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('keeps transactions and ID counters across closing and reopening the app', async () => {
    const path = join(dir, 'data', 'test.sqlite');

    const first = await createTestApp({ db: await createTestDb(path) });
    const created = await first.inject({
      method: 'POST',
      url: `${API}/transactions`,
      payload: { id: 'TX-006', transactionDate: '2026-03-31', memberId: 'M-002', amount: '10' },
    });
    expect(created.statusCode).toBe(201);
    await first.close();

    const reopenedDb = await createTestDb(path);
    expect(await migrateToLatest(reopenedDb)).toEqual([]);
    const second = await createTestApp({ db: reopenedDb, seed: false });
    try {
      const { items } = parseBody(
        transactionListResponseSchema,
        await second.inject({ method: 'GET', url: `${API}/transactions` }),
      );
      expect(items.map((tx) => tx.id)).toEqual([
        'TX-006',
        'TX-005',
        'TX-004',
        'TX-003',
        'TX-002',
        'TX-001',
      ]);
      expect(items[0]).toMatchObject({ campaignId: 'C-001', points: 30 });
      // The idempotency survives a restart: the same ID answers with the stored transaction.
      const replay = await second.inject({
        method: 'POST',
        url: `${API}/transactions`,
        payload: { id: 'TX-006', transactionDate: '2026-03-31', memberId: 'M-002', amount: '10' },
      });
      expect(replay.statusCode).toBe(200);
      expect(replay.headers['idempotent-replayed']).toBe('true');
      expect(parseBody(transactionDtoSchema, replay)).toEqual(items[0]);
      const reused = await second.inject({
        method: 'POST',
        url: `${API}/transactions`,
        payload: { id: 'TX-006', transactionDate: '2026-03-31', memberId: 'M-002', amount: '11' },
      });
      expect(reused.statusCode).toBe(409);
      // The key sequence also continues: a new transaction is the seventh row (the replay above
      // used up one internal number, so its key may be a little higher than 7).
      const seventh = await second.inject({
        method: 'POST',
        url: `${API}/transactions`,
        payload: { id: 'TX-007', transactionDate: '2026-03-31', memberId: 'M-002', amount: '10' },
      });
      expect(seventh.statusCode).toBe(201);
      const keys = await second.db.selectFrom('transactions').select('id').orderBy('id').execute();
      const ids = keys.map((key) => key.id);
      expect(ids).toHaveLength(7);
      expect(ids.slice(0, 6)).toEqual([1, 2, 3, 4, 5, 6]);
      expect(ids[6]).toBeGreaterThan(6);
    } finally {
      await second.close();
    }
  });
});
