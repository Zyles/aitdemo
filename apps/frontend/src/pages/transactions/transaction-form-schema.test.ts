import { describe, expect, it } from 'vite-plus/test';
import { validateTransactionForm } from '@/pages/transactions/transaction-form-schema';

/** The register form's validation, as a pure function: every rule with an accept and a reject. */

const OK = { id: 'TX-006', memberId: 'M-001', transactionDate: '2026-03-10', amount: '99.99' };

function errorsOf(values: Partial<typeof OK>): Record<string, string[]> {
  const result = validateTransactionForm({ ...OK, ...values });
  return result.ok ? {} : { ...result.error };
}

describe('validateTransactionForm: amount', () => {
  it.each([
    '0.01',
    '0.5',
    '1',
    '1.0',
    '1.00',
    '1.5',
    '99.99',
    '100',
    '1234.56',
    '10000000',
    '10000000.00',
  ])('accepts %s', (amount) => {
    const result = validateTransactionForm({ ...OK, amount });
    expect(result.ok).toBe(true);
    expect(result.ok && result.value.amount).toBe(amount);
  });

  it.each([
    ['', 'Amount is required'],
    ['0', 'Amount must be greater than 0'],
    ['0.00', 'Amount must be greater than 0'],
    ['-1', 'Amount must be greater than 0'],
    ['-0.01', 'Amount must be greater than 0'],
    ['10000000.01', 'Amount must be at most 10,000,000 SEK'],
    ['20000000', 'Amount must be at most 10,000,000 SEK'],
    ['99999999999999999999', 'Amount must be at most 10,000,000 SEK'],
  ])('refuses %j with "%s"', (amount, message) => {
    expect(errorsOf({ amount })).toEqual({ amount: [message] });
  });

  it.each(['1.234', '1,5', '1e3', 'abc', '+5', ' 5', '5 ', '.5', '5.', '1 000', '0x10', '1..5'])(
    'refuses the format %j with the format hint',
    (amount) => {
      expect(errorsOf({ amount })).toEqual({
        amount: ['Enter an amount in SEK using digits and at most 2 decimals, for example 99.99'],
      });
    },
  );
});

describe('validateTransactionForm: id, member and date', () => {
  // The ID is the shop's own (SPEC 22): 1 to 64 characters, letters, digits and . _ : / -
  it.each([
    'TX-001',
    'TX-0007',
    'tx-001',
    'POS-17-88231',
    'receipt/2026/0001',
    'a.b_c:d-e/f',
    '7',
    'A'.repeat(64),
  ])('accepts the ID %s', (id) => {
    const result = validateTransactionForm({ ...OK, id });
    expect(result.ok && result.value.id).toBe(id);
  });

  it('trims the ID, and keeps case and zero padding as typed (matching is exact)', () => {
    const trimmed = validateTransactionForm({ ...OK, id: '  POS-1  ' });
    expect(trimmed.ok && trimmed.value.id).toBe('POS-1');
    const padded = validateTransactionForm({ ...OK, id: 'TX-0007' });
    expect(padded.ok && padded.value.id).toBe('TX-0007');
  });

  const ID_FORMAT =
    'Transaction ID may only use letters, digits and the characters . _ : / - (no spaces), and must start with a letter or digit';

  it.each([
    ['', 'Transaction ID is required'],
    ['   ', 'Transaction ID is required'],
    ['TX 001', ID_FORMAT],
    ['-TX-001', ID_FORMAT],
    ['.TX', ID_FORMAT],
    ['TX#001', ID_FORMAT],
    ['TX-001å', ID_FORMAT],
    ["TX'001", ID_FORMAT],
    ['A'.repeat(65), 'Transaction ID must be at most 64 characters'],
  ])('refuses the ID %j with "%s"', (id, message) => {
    expect(errorsOf({ id })).toEqual({ id: [message] });
  });

  it.each(['', 'M-1', 'm-001', 'TX-001', 'M-000'])('refuses the member %j', (memberId) => {
    expect(Object.keys(errorsOf({ memberId }))).toEqual(['memberId']);
  });

  it('an empty date says "Date is required", a malformed one names the format', () => {
    expect(errorsOf({ transactionDate: '' })).toEqual({ transactionDate: ['Date is required'] });
    expect(errorsOf({ transactionDate: '10/03/2026' })).toEqual({
      transactionDate: ['Date must use the format YYYY-MM-DD'],
    });
    expect(errorsOf({ transactionDate: '2026-02-30' })).toEqual({
      transactionDate: ['Date must be a real calendar date'],
    });
  });

  it.each(['2028-02-29', '2026-01-01', '2026-12-31'])('accepts the date %s', (transactionDate) => {
    expect(validateTransactionForm({ ...OK, transactionDate }).ok).toBe(true);
  });

  it('reports every bad field at once', () => {
    expect(
      Object.keys(
        errorsOf({ id: 'a b', memberId: 'x', transactionDate: 'x', amount: 'x' }),
      ).toSorted((a, b) => a.localeCompare(b)),
    ).toEqual(['amount', 'id', 'memberId', 'transactionDate']);
  });
});
