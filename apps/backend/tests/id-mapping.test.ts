import { describe, expect, it } from 'vite-plus/test';
import {
  IncomingIds,
  invalidIdMessage,
  parseDisplayId,
  parseFieldId,
  parsePathId,
  toDisplayId,
  toDisplayIdOrNull,
} from '../src/db/id-mapping.ts';
import { AppError } from '../src/errors.ts';

function thrown(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  throw new Error('Expected a throw');
}

describe('toDisplayId', () => {
  it('formats integers with the entity prefix and at least three digits', () => {
    expect(toDisplayId('user', 7)).toBe('U-007');
    expect(toDisplayId('member', 1)).toBe('M-001');
    expect(toDisplayId('campaign', 1234)).toBe('C-1234');
    expect(toDisplayIdOrNull('campaign', null)).toBeNull();
    expect(toDisplayIdOrNull('campaign', 2)).toBe('C-002');
  });
});

describe('parseDisplayId', () => {
  it('accepts the canonical and the zero-padded form as the same number', () => {
    expect(parseDisplayId('member', 'M-007')).toBe(7);
    expect(parseDisplayId('member', 'M-0007')).toBe(7);
    // There is no upper cap: the ID only gets longer.
    expect(parseDisplayId('member', 'M-1000000000')).toBe(1_000_000_000);
  });

  it('rejects other prefixes, short numbers, zero and numbers too large for a safe integer', () => {
    const rejected = [
      parseDisplayId('campaign', 'M-007'),
      parseDisplayId('member', 'M-07'),
      parseDisplayId('member', 'M-000'),
      parseDisplayId('member', 'M-99999999999999999999'),
      // A transaction ID is not a display ID: it is whatever the caller sent.
      parseDisplayId('member', 'TX-007'),
      parseDisplayId('member', 'm-001'),
      parseDisplayId('member', ' M-001'),
      parseDisplayId('campaign', 'C-001x'),
    ];
    expect(rejected).toEqual(rejected.map(() => null));
  });
});

describe('IncomingIds', () => {
  it('collects every bad field before throwing one 400', () => {
    const ids = new IncomingIds();
    expect(ids.parse('id', 'user', 'U-x')).toBe(0);
    expect(ids.parse('memberId', 'member', 'M-001')).toBe(1);
    expect(ids.parse('campaignId', 'campaign', 'nope')).toBe(0);
    const error = thrown(() => {
      ids.assertValid();
    });
    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({
      code: 'VALIDATION_ERROR',
      fieldErrors: {
        id: [invalidIdMessage('user')],
        campaignId: ['Campaign ID must look like C-001'],
      },
    });
  });

  it('does not throw when every ID parsed', () => {
    const ids = new IncomingIds();
    ids.parse('id', 'user', 'U-001');
    expect(() => {
      ids.assertValid();
    }).not.toThrow();
    expect(parseFieldId('memberId', 'member', 'M-0002')).toBe(2);
  });
});

describe('parsePathId', () => {
  it('returns the number, or throws a 404 for an ID that cannot exist', () => {
    expect(parsePathId('member', 'M-003')).toBe(3);
    expect(thrown(() => parsePathId('member', 'M-0'))).toMatchObject({
      code: 'NOT_FOUND',
      message: 'Member M-0 was not found',
    });
  });
});
