import { err, ok } from '@aitdemo/shared';
import { describe, expect, it } from 'vite-plus/test';
import { formResolver, preCheck, withFormChecks } from '@/lib/form-resolver';

type Values = { name: string; tierCodes: string[] };

const OPTIONS = { fields: {}, shouldUseNativeValidation: false };

describe('formResolver', () => {
  it('passes the validated request to onSubmit', async () => {
    const resolver = formResolver((values: Values) => ok({ ...values, extra: 1 }));
    expect(await resolver({ name: 'A', tierCodes: [] }, undefined, OPTIONS)).toEqual({
      values: { name: 'A', tierCodes: [], extra: 1 },
      errors: {},
    });
  });

  it('shows the first message of each field, nested keys on their list and _form on root', async () => {
    const resolver = formResolver((_values: Values) =>
      err({
        name: ['Name is required', 'Second'],
        'tierCodes.1': ['Tier code must be upper case letters, digits or _'],
        _form: ['Provide at least one field to update'],
      }),
    );
    expect(await resolver({ name: '', tierCodes: [] }, undefined, OPTIONS)).toEqual({
      values: {},
      errors: {
        name: { type: 'validate', message: 'Name is required' },
        tierCodes: {
          type: 'validate',
          message: 'Tier code must be upper case letters, digits or _',
        },
        root: { type: 'validate', message: 'Provide at least one field to update' },
      },
    });
  });
});

describe('withFormChecks', () => {
  it('renames request keys and lets a pre-check replace the messages of its field', () => {
    expect(
      withFormChecks(
        err({ multiplierMilli: ['Multiplier is required'], endDate: ['Date must use the format'] }),
        { ...preCheck('endDate', true, 'Date is required'), ...preCheck('name', false, 'x') },
        { multiplierMilli: 'multiplier' },
      ),
    ).toEqual(err({ multiplier: ['Multiplier is required'], endDate: ['Date is required'] }));
  });

  it('keeps a valid request when no pre-check failed', () => {
    expect(withFormChecks(ok({ code: 'GOLD' }), {})).toEqual(ok({ code: 'GOLD' }));
  });
});
