import { Type, type TSchema } from 'typebox';
import { describe, expect, expectTypeOf, it } from 'vite-plus/test';
import { rulesOf } from '../src/schema-rules.ts';
import {
  AT_LEAST_ONE_FIELD_MESSAGE,
  FORM_ERROR_KEY,
  SchemaValidationError,
  configureAjv,
  createCampaignRequestSchema,
  createTierRequestSchema,
  datesInOrder,
  dateStringSchema,
  fieldErrorsSchema,
  formatSek,
  hasAtLeastOneField,
  loginRequestSchema,
  messages,
  normalize,
  nullable,
  parse,
  receivedType,
  safeParse,
  sekAmountMessage,
  sekAmountStringSchema,
  toFieldErrors,
  transactionListQuerySchema,
  updateCampaignRequestSchema,
  updateTierRequestSchema,
  validate,
  withRules,
  MAX_AMOUNT_MINOR,
  type AjvLike,
  type FieldErrors,
  type Infer,
  type UpdateTierRequest,
} from '../src/index.ts';

function fieldErrorsOf(schema: TSchema, input: unknown): FieldErrors {
  const result = validate(schema, input);
  return result.ok ? {} : result.error;
}

describe('validate', () => {
  it('returns the normalized value: unknown keys dropped, names trimmed', () => {
    const result = validate(createTierRequestSchema, {
      code: 'PLATINUM',
      name: '  Platinum ',
      earnRateMilli: 2000,
      sortOrder: 5,
    });
    expect(result).toEqual({
      ok: true,
      value: { code: 'PLATINUM', name: 'Platinum', earnRateMilli: 2000 },
    });
  });

  it('does not modify its input', () => {
    const input = { name: '  Platinum ', extra: 1 };
    validate(updateTierRequestSchema, input);
    expect(input).toEqual({ name: '  Platinum ', extra: 1 });
  });

  it('reports a missing body (Fastify passes null) on _form', () => {
    expect(fieldErrorsOf(createTierRequestSchema, null)).toEqual({
      [FORM_ERROR_KEY]: ['Invalid input: expected object, received null'],
    });
  });

  it('compiles each schema once and gives the same answer every time', () => {
    for (let i = 0; i < 3; i += 1) {
      expect(validate(dateStringSchema, '2026-02-30').ok).toBe(false);
      expect(validate(dateStringSchema, '2026-02-28').ok).toBe(true);
    }
  });

  it('falls back to the compiled check for keywords it does not model', () => {
    const multipleOfFive = Type.Number({ multipleOf: 5 });
    expect(validate(multipleOfFive, 10)).toEqual({ ok: true, value: 10 });
    const errors = fieldErrorsOf(multipleOfFive, 7);
    expect(Object.keys(errors)).toEqual([FORM_ERROR_KEY]);
    expect(errors[FORM_ERROR_KEY]?.[0]).toMatch(/5/);
    // A union that is not `T | null` is left to the compiled check as well.
    const stringOrNumber = Type.Union([Type.String(), Type.Number()]);
    expect(validate(stringOrNumber, 1).ok).toBe(true);
    expect(validate(stringOrNumber, true).ok).toBe(false);
    // So is an untyped schema, and an `email` format.
    expect(validate(Type.Unknown(), { any: 'thing' }).ok).toBe(true);
    expect(validate(Type.String({ format: 'email' }), 'not an email').ok).toBe(false);
  });

  it('runs object refinements only when no field has a stopping error (as before)', () => {
    const inverted = { startDate: '2026-02-01', endDate: '2026-01-31' };
    expect(
      fieldErrorsOf(updateCampaignRequestSchema, {
        ...inverted,
        multiplierMilli: 1,
      }),
    ).toEqual({
      multiplierMilli: ['Multiplier must be at least 1'],
      endDate: ['End date must be on or after the start date'],
    });
    expect(fieldErrorsOf(updateCampaignRequestSchema, { ...inverted, name: '' })).toEqual({
      name: ['Campaign name is required'],
    });
    expect(
      fieldErrorsOf(updateCampaignRequestSchema, {
        ...inverted,
        tierCodes: [5],
      }),
    ).toEqual({
      'tierCodes.0': ['Tier must be a string'],
    });
    expect(
      fieldErrorsOf(createCampaignRequestSchema, {
        name: 'Summer',
        startDate: '2026-06-01',
        endDate: '2026-08-31',
        multiplierMilli: 1500,
        tierCodes: ['GOLD', 'GOLD', 'x'.repeat(40)],
      }),
    ).toEqual({
      'tierCodes.2': [
        'Tier code must be at most 32 characters',
        'Tier code must be upper case letters, digits or _',
      ],
      tierCodes: ['Each tier may only be listed once'],
    });
  });

  it('checks the list filter dates only when both are valid strings', () => {
    expect(
      fieldErrorsOf(transactionListQuerySchema, {
        dateFrom: '2026-02-30',
        dateTo: '2026-01-01',
      }),
    ).toEqual({
      dateFrom: ['Date must be a real calendar date'],
      dateTo: ['The "to" date must be on or after the "from" date'],
    });
    expect(fieldErrorsOf(transactionListQuerySchema, { memberId: '' })).toEqual({
      memberId: ['Too small: expected string to have >=1 characters'],
    });
  });

  it('reports both the type and the length message for a wrong-typed value that has a length', () => {
    expect(fieldErrorsOf(loginRequestSchema, { username: [], password: 'x' })).toEqual({
      username: ['Username must be a string', 'Username is required'],
    });
    expect(fieldErrorsOf(transactionListQuerySchema, { memberId: [] })).toEqual({
      memberId: [
        'Invalid input: expected string, received array',
        'Too small: expected array to have >=1 items',
      ],
    });
    expect(fieldErrorsOf(createCampaignRequestSchema, { tierCodes: '' }).tierCodes).toEqual([
      'Tiers must be a list of tier codes',
      'Select at least one tier',
    ]);
    // Defaults name what was received; a long value reports the maximum too.
    const shortText = Type.String({ minLength: 2, maxLength: 3 });
    expect(fieldErrorsOf(shortText, [1, 2, 3, 4])).toEqual({
      _form: [
        'Invalid input: expected string, received array',
        'Too big: expected array to have <=3 items',
      ],
    });
    const shortList = Type.Array(Type.String(), { minItems: 2, maxItems: 3 });
    expect(fieldErrorsOf(shortList, 'a')).toEqual({
      _form: [
        'Invalid input: expected array, received string',
        'Too small: expected string to have >=2 characters',
      ],
    });
    expect(fieldErrorsOf(shortList, 'abcd')).toEqual({
      _form: [
        'Invalid input: expected array, received string',
        'Too big: expected string to have <=3 characters',
      ],
    });
    expect(fieldErrorsOf(shortList, 5)).toEqual({
      _form: ['Invalid input: expected array, received number'],
    });
  });

  it('stops at a fraction but reports an unsafe integer together with the range', () => {
    const amount = { exclusiveMinimum: 0, maximum: 10 };
    const labelled = withRules(Type.Integer(amount), {
      keywords: {
        integer: 'Whole',
        exclusiveMinimum: 'Positive',
        maximum: 'Large',
      },
    });
    expect(fieldErrorsOf(labelled, -1.5)).toEqual({ _form: ['Whole'] });
    expect(fieldErrorsOf(labelled, 1e20)).toEqual({
      _form: ['Whole', 'Large'],
    });
    expect(fieldErrorsOf(Type.Integer(), 2 ** 53)).toEqual({
      _form: ['Invalid input: expected int, received number'],
    });
  });

  it('uses the generic defaults for fields without a label', () => {
    const cases: [TSchema, unknown, string[]][] = [
      [Type.Number({ minimum: 0 }), -1, ['Too small: expected number to be >=0']],
      [Type.Number({ exclusiveMinimum: 0 }), 0, ['Too small: expected number to be >0']],
      [Type.Number({ maximum: 1 }), 2, ['Too big: expected number to be <=1']],
      [Type.Number({ exclusiveMaximum: 1 }), 1, ['Too big: expected number to be <1']],
      [Type.Number(), Number.NaN, ['Invalid input: expected number, received NaN']],
      [Type.Number(), Infinity, ['Invalid input: expected number, received number']],
      [Type.Integer(), 1.5, ['Invalid input: expected int, received number']],
      [Type.String({ pattern: '^a$' }), 'b', ['Invalid string: must match pattern /^a$/']],
      [Type.String({ maxLength: 1 }), 'ab', ['Too big: expected string to have <=1 characters']],
      [Type.String({ format: 'date' }), '2026-02-30', ['Invalid string: must be a valid date']],
      [Type.Boolean(), 'yes', ['Invalid input: expected boolean, received string']],
      [Type.Boolean(), undefined, ['Invalid input: expected boolean, received undefined']],
      [
        Type.Array(Type.String(), { minItems: 1 }),
        [],
        ['Too small: expected array to have >=1 items'],
      ],
      [
        Type.Array(Type.String(), { maxItems: 1 }),
        ['a', 'b'],
        ['Too big: expected array to have <=1 items'],
      ],
      [
        Type.Array(Type.String(), { uniqueItems: true }),
        ['a', 'a'],
        ['Invalid input: expected unique items'],
      ],
      [
        Type.Object({}, { minProperties: 1 }),
        {},
        ['Too small: expected object to have >=1 properties'],
      ],
      [Type.Enum(['A', 'B']), 'C', ['Invalid option: expected one of "A"|"B"']],
      [Type.Enum(['ok']), 'down', ['Invalid input: expected "ok"']],
    ];
    for (const [schema, value, expected] of cases) {
      expect(fieldErrorsOf(schema, value)).toEqual({ _form: expected });
    }
  });

  it('accepts null on a nullable field and checks the inner type otherwise', () => {
    const name = nullable(Type.String({ minLength: 1 }));
    expect(validate(name, null)).toEqual({ ok: true, value: null });
    expect(fieldErrorsOf(name, '')).toEqual({
      _form: ['Too small: expected string to have >=1 characters'],
    });
  });

  it('walks records and arrays without an items schema', () => {
    expect(validate(fieldErrorsSchema, { a: ['x'] })).toEqual({
      ok: true,
      value: { a: ['x'] },
    });
    expect(fieldErrorsOf(fieldErrorsSchema, { a: 'x', b: [1] })).toEqual({
      a: ['Invalid input: expected array, received string'],
      'b.0': ['Invalid input: expected string, received number'],
    });
    expect(fieldErrorsOf(fieldErrorsSchema, [])).toEqual({
      _form: ['Invalid input: expected record, received array'],
    });
    const anyList = Type.Unsafe<unknown[]>({ type: 'array' });
    expect(validate(anyList, [1, 'a'])).toEqual({ ok: true, value: [1, 'a'] });
  });

  it('runs a refinement that stops further refinements', () => {
    const schema = withRules(Type.String(), {
      refine: [
        { check: (value) => value !== 'a', message: 'Not a', abort: true },
        { check: () => false, message: 'Never reached for a' },
      ],
    });
    expect(fieldErrorsOf(schema, 'a')).toEqual({ _form: ['Not a'] });
    expect(fieldErrorsOf(schema, 'b')).toEqual({
      _form: ['Never reached for a'],
    });
  });
});

describe('normalize', () => {
  it('trims only the fields whose rules say so and drops unknown keys', () => {
    expect(
      normalize(loginRequestSchema, {
        username: ' anna ',
        password: ' pw ',
        x: 1,
      }),
    ).toEqual({
      username: 'anna',
      password: ' pw ',
    });
  });

  it('keeps values of the wrong type for validate to report', () => {
    expect(normalize(loginRequestSchema, 'text')).toBe('text');
    expect(normalize(createCampaignRequestSchema, { tierCodes: 'GOLD' })).toEqual({
      tierCodes: 'GOLD',
    });
  });

  it('follows nullable fields, arrays and records', () => {
    const schema = Type.Object({
      name: nullable(withRules(Type.String(), { trim: true })),
      list: Type.Array(withRules(Type.String(), { trim: true })),
      any: Type.Unsafe<unknown[]>({ type: 'array' }),
      either: Type.Union([Type.String(), Type.Number()]),
    });
    expect(
      normalize(schema, {
        name: ' a ',
        list: [' b '],
        any: [' c '],
        either: ' d ',
      }),
    ).toEqual({
      name: 'a',
      list: ['b'],
      any: [' c '],
      either: ' d ',
    });
    expect(normalize(schema, { name: null })).toEqual({ name: null });
    expect(normalize(fieldErrorsSchema, { a: ['x'] })).toEqual({ a: ['x'] });
  });
});

describe('parse and safeParse', () => {
  it('parse returns the value or throws SchemaValidationError with fieldErrors', () => {
    expect(parse(dateStringSchema, '2026-03-01')).toBe('2026-03-01');
    expect(() => parse(dateStringSchema, '2026-3-1')).toThrow(SchemaValidationError);
    expect(() => parse(updateTierRequestSchema, {})).toThrow(
      expect.objectContaining({
        name: 'SchemaValidationError',
        fieldErrors: { _form: [AT_LEAST_ONE_FIELD_MESSAGE] },
        message: `Validation failed: {"_form":["${AT_LEAST_ONE_FIELD_MESSAGE}"]}`,
      }),
    );
  });

  it('keeps record-like additionalProperties next to listed properties', () => {
    const schema = Type.Object({ a: Type.String() }, { additionalProperties: Type.Number() });
    expect(validate(schema, { a: 'x', b: 1 })).toEqual({
      ok: true,
      value: { a: 'x', b: 1 },
    });
    expect(validate(schema, { a: 'x', b: 'y' })).toEqual({
      ok: false,
      error: { b: ['Invalid input: expected number, received string'] },
    });
  });

  it('safeParse has the success / data / error shape', () => {
    expect(safeParse(dateStringSchema, '2026-03-01')).toEqual({
      success: true,
      data: '2026-03-01',
    });
    expect(safeParse(dateStringSchema, '')).toEqual({
      success: false,
      error: { _form: ['Date must use the format YYYY-MM-DD'] },
    });
  });
});

describe('toFieldErrors from TypeBox and Ajv errors', () => {
  it('maps instance paths, JSON Pointer escapes and required errors', () => {
    expect(
      toFieldErrors([
        {
          instancePath: '/amount',
          keyword: 'type',
          params: {},
          message: 'must be string',
        },
        { instancePath: '/a~1b/c~0d', message: 'escaped' },
        {
          instancePath: '',
          keyword: 'required',
          params: { requiredProperties: ['id', 'name'] },
          message: 'missing',
        },
        {
          instancePath: '/user',
          keyword: 'required',
          params: { missingProperty: 'role' },
          message: 'gone',
        },
        { instancePath: '/x', keyword: 'required', message: 'no params' },
        { instancePath: '' },
      ]),
    ).toEqual({
      amount: ['must be string'],
      'a/b.c~d': ['escaped'],
      id: ['missing'],
      name: ['missing'],
      'user.role': ['gone'],
      x: ['no params'],
      _form: [messages.defaults.invalid],
    });
  });
});

describe('messages', () => {
  it('holds the user-visible texts word for word', () => {
    expect(messages.field.required('Amount')).toBe('Amount is required');
    expect(messages.field.tooLong('Name', 100)).toBe('Name must be at most 100 characters');
    expect(messages.id.invalid('Member', 'M-001')).toBe('Member ID must look like M-001');
    expect(messages.sek.tooLarge(formatSek(MAX_AMOUNT_MINOR))).toBe(
      'Amount must be at most 10,000,000 SEK',
    );
    expect(messages.sortOrder.tooLarge(999)).toBe('Sort order must be at most 999');
    expect(messages.update.atLeastOneField).toBe('Provide at least one field to update');
    expect(messages.defaults.type('record', null)).toBe(
      'Invalid input: expected record, received null',
    );
  });

  it('names the received type of a value', () => {
    expect([null, [], Number.NaN, 1, 'a', undefined, {}, true].map(receivedType)).toEqual([
      'null',
      'array',
      'NaN',
      'number',
      'string',
      'undefined',
      'object',
      'boolean',
    ]);
  });
});

describe('rule helpers', () => {
  it('sekAmountMessage explains exactly what is wrong', () => {
    expect(sekAmountMessage('')).toBe('Amount is required');
    expect(sekAmountMessage('-5')).toBe('Amount must be greater than 0');
    expect(sekAmountMessage('10000000.01')).toBe('Amount must be at most 10,000,000 SEK');
    // Never called with these by validate; a defensive answer, not a crash.
    expect(sekAmountMessage(5)).toBe(messages.sek.format);
    expect(sekAmountMessage('1.00')).toBe(messages.sek.format);
    expect(rulesOf(sekAmountStringSchema)?.keywords.pattern).toBe(sekAmountMessage);
  });

  it('datesInOrder ignores a missing date', () => {
    expect(datesInOrder(undefined, '2026-01-01')).toBe(true);
    expect(datesInOrder('2026-01-01', undefined)).toBe(true);
    expect(datesInOrder('2026-01-01', '2026-01-01')).toBe(true);
    expect(datesInOrder('2026-01-02', '2026-01-01')).toBe(false);
  });

  it('hasAtLeastOneField ignores undefined values', () => {
    expect(hasAtLeastOneField({})).toBe(false);
    expect(hasAtLeastOneField({ name: undefined })).toBe(false);
    expect(hasAtLeastOneField({ name: 'x' })).toBe(true);
  });

  it('rulesOf is undefined for a schema without rules', () => {
    expect(rulesOf(Type.String())).toBeUndefined();
  });
});

function fakeAjv(known: boolean) {
  const calls: string[] = [];
  const formats = new Map<string, (value: string) => boolean>();
  const ajv: AjvLike = {
    getKeyword: () => known,
    addKeyword: (keyword) => calls.push(keyword),
    addFormat: (name, format) => formats.set(name, format),
  };
  return { ajv, calls, formats };
}

describe('configureAjv', () => {
  it('adds the example keyword once and the shared date format', () => {
    const fresh = fakeAjv(false);
    expect(configureAjv(fresh.ajv)).toBe(fresh.ajv);
    expect(fresh.calls).toEqual(['example']);
    const date = fresh.formats.get('date');
    expect(date?.('2028-02-29')).toBe(true);
    expect(date?.('0000-01-01')).toBe(false);

    const configured = fakeAjv(true);
    configureAjv(configured.ajv);
    expect(configured.calls).toEqual([]);
  });
});

describe('types', () => {
  it('optional properties also accept undefined', () => {
    expectTypeOf<UpdateTierRequest>().toEqualTypeOf<Infer<typeof updateTierRequestSchema>>();
    const patch: UpdateTierRequest = { name: undefined, earnRateMilli: 1500 };
    expect(validate(updateTierRequestSchema, patch).ok).toBe(true);
  });
});
