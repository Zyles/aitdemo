import { describe, expect, it } from 'vite-plus/test';
import { splitFieldErrors } from '@/lib/form-errors';

describe('splitFieldErrors', () => {
  it('maps known fields, renames aliases and collects the rest', () => {
    const result = splitFieldErrors(
      {
        amount: ['Amount must be greater than 0', 'Amount is too large'],
        multiplierMilli: ['Multiplier must be at least 1'],
        _form: ['Provide at least one field to update'],
        unknown: ['Something odd'],
      },
      ['amount', 'multiplier'] as const,
      { multiplierMilli: 'multiplier' },
    );
    expect(result.fields).toEqual([
      ['amount', 'Amount must be greater than 0 Amount is too large'],
      ['multiplier', 'Multiplier must be at least 1'],
    ]);
    expect(result.other).toEqual(['Provide at least one field to update', 'Something odd']);
  });
});
