import { describe, expect, it } from 'vite-plus/test';
import {
  CAMPAIGN_ID_PATTERN,
  ID_PREFIXES,
  MEMBER_ID_PATTERN,
  USER_ID_PATTERN,
  compareIds,
  formatId,
  parseId,
} from '../src/index.ts';

describe('formatId', () => {
  it.each([
    ['M', 1, 'M-001'],
    ['M', 3, 'M-003'],
    ['M', 1000, 'M-1000'],
    ['C', 2, 'C-002'],
    ['C', 123456, 'C-123456'],
  ] as const)('formatId(%s, %i) is %s', (prefix, n, expected) => {
    expect(formatId(prefix, n)).toBe(expected);
  });

  it('uses the prefixes from ID_PREFIXES', () => {
    expect(formatId(ID_PREFIXES.member, 7)).toBe('M-007');
    expect(formatId(ID_PREFIXES.campaign, 7)).toBe('C-007');
    expect(formatId(ID_PREFIXES.user, 7)).toBe('U-007');
    expect(ID_PREFIXES).toEqual({ member: 'M', campaign: 'C', user: 'U' });
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1])(
    'rejects %d',
    (n) => {
      expect(() => formatId('M', n)).toThrow(RangeError);
    },
  );
});

describe('parseId', () => {
  it('parses every prefix', () => {
    expect(parseId('M-001')).toEqual({ prefix: 'M', value: 1 });
    expect(parseId('M-1000')).toEqual({ prefix: 'M', value: 1000 });
    expect(parseId('M-002')).toEqual({ prefix: 'M', value: 2 });
    expect(parseId('C-010')).toEqual({ prefix: 'C', value: 10 });
    expect(parseId('U-003')).toEqual({ prefix: 'U', value: 3 });
    expect(parseId('U-003', 'U')).toEqual({ prefix: 'U', value: 3 });
    expect(parseId('U-003', 'M')).toBeNull();
    expect(parseId('U-03')).toBeNull();
    expect(parseId('M-0007')).toEqual({ prefix: 'M', value: 7 });
    expect(parseId('TX-001')).toBeNull();
  });

  it('round-trips with formatId', () => {
    for (const n of [1, 9, 10, 99, 100, 999, 1000, 65536]) {
      expect(parseId(formatId('M', n))).toEqual({ prefix: 'M', value: n });
    }
  });

  it('checks the expected prefix', () => {
    expect(parseId('M-001', 'M')).toEqual({ prefix: 'M', value: 1 });
    expect(parseId('M-001', 'C')).toBeNull();
    expect(parseId('C-001', 'M')).toBeNull();
  });

  it.each([
    '',
    'M',
    'M-',
    'M-1',
    'M-01',
    'm-001',
    'M_001',
    'M-00a',
    ' M-001',
    'M-001 ',
    'X-001',
    'MX-001',
    'TX-001',
    'M-000',
    'M-99999999999999999999',
    'M-9007199254740992',
  ])('rejects %j', (value) => {
    expect(parseId(value)).toBeNull();
  });
});

describe('ID patterns', () => {
  it('member and campaign patterns', () => {
    expect(MEMBER_ID_PATTERN.test('M-001')).toBe(true);
    expect(MEMBER_ID_PATTERN.test('M-01')).toBe(false);
    expect(CAMPAIGN_ID_PATTERN.test('C-001')).toBe(true);
    expect(CAMPAIGN_ID_PATTERN.test('M-001')).toBe(false);
    expect(USER_ID_PATTERN.test('U-001')).toBe(true);
    expect(USER_ID_PATTERN.test('U-1')).toBe(false);
    expect(USER_ID_PATTERN.test('M-001')).toBe(false);
  });
});

describe('compareIds', () => {
  it('orders by the numeric part, not string order', () => {
    expect(['C-1000', 'C-010', 'C-999', 'C-002'].toSorted(compareIds)).toEqual([
      'C-002',
      'C-010',
      'C-999',
      'C-1000',
    ]);
  });

  it('treats equal IDs as equal', () => {
    expect(compareIds('M-001', 'M-001')).toBe(0);
  });

  it('uses string order for equal numbers written differently and for other prefixes', () => {
    expect(compareIds('M-0007', 'M-007')).toBeLessThan(0);
    expect(compareIds('M-005', 'C-009')).toBeGreaterThan(0);
  });

  it('puts unparseable IDs after parseable ones and orders them as strings', () => {
    expect(compareIds('C-001', 'zzz')).toBeLessThan(0);
    expect(compareIds('zzz', 'C-001')).toBeGreaterThan(0);
    expect(compareIds('abc', 'abd')).toBeLessThan(0);
    expect(compareIds('abd', 'abc')).toBeGreaterThan(0);
    expect(compareIds('abc', 'abc')).toBe(0);
  });
});
