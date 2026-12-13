import { describe, expect, it } from 'vite-plus/test';
import {
  CAMPAIGN_TIERS_REQUIRED_MESSAGE,
  DEMO_SEED,
  campaignDtoSchema,
  campaignListResponseSchema,
  campaignTierCodesSchema,
  createCampaignRequestSchema,
  createMemberRequestSchema,
  createTierRequestSchema,
  createTransactionRequestSchema,
  healthResponseSchema,
  idParamsSchema,
  isValidCampaignDateRange,
  memberDtoSchema,
  memberListResponseSchema,
  pointsBreakdownDtoSchema,
  pointsPreviewRequestSchema,
  tierCodeParamsSchema,
  tierListResponseSchema,
  parse,
  safeParse,
  transactionDtoSchema,
  transactionListQuerySchema,
  transactionListResponseSchema,
  transactionSchema,
  updateCampaignRequestSchema,
  updateMemberRequestSchema,
  updateTierRequestSchema,
  validate,
  type FieldErrors,
  type TransactionDto,
} from '../src/index.ts';
import type { TSchema } from 'typebox';

/** Parses and returns `fieldErrors` (empty object when valid). */
function fieldErrorsOf(schema: TSchema, input: unknown): FieldErrors {
  const result = validate(schema, input);
  return result.ok ? {} : result.error;
}

const VALID_TX = {
  id: 'TX-006',
  transactionDate: '2026-03-10',
  memberId: 'M-002',
  amount: '99.99',
};

describe('createTransactionRequestSchema', () => {
  it('accepts a valid body and keeps the amount as a string', () => {
    expect(parse(createTransactionRequestSchema, VALID_TX)).toEqual(VALID_TX);
  });

  it('strips unknown keys', () => {
    expect(parse(createTransactionRequestSchema, { ...VALID_TX, points: 1_000_000 })).toEqual(
      VALID_TX,
    );
  });

  it.each([
    ['missing id', { id: undefined }, 'id', 'Transaction ID is required'],
    ['blank id', { id: '' }, 'id', 'Transaction ID is required'],
    ['whitespace id', { id: '   ' }, 'id', undefined],
    [
      'id with a space',
      { id: 'TX 001' },
      'id',
      'Transaction ID may only use letters, digits and the characters . _ : / - (no spaces), and must start with a letter or digit',
    ],
    ['id starting with a dash', { id: '-001' }, 'id', undefined],
    ['id with a quote', { id: "TX'001" }, 'id', undefined],
    [
      'overlong id',
      { id: `TX-${'1'.repeat(62)}` },
      'id',
      'Transaction ID must be at most 64 characters',
    ],
    ['numeric id', { id: 6 }, 'id', 'Transaction ID must be a string'],
    ['missing date', { transactionDate: undefined }, 'transactionDate', 'Date is required'],
    ['bad date format', { transactionDate: '2026-3-1' }, 'transactionDate', undefined],
    [
      'impossible date',
      { transactionDate: '2026-02-30' },
      'transactionDate',
      'Date must be a real calendar date',
    ],
    ['not a leap year', { transactionDate: '2026-02-29' }, 'transactionDate', undefined],
    ['missing member', { memberId: undefined }, 'memberId', 'Member is required'],
    ['blank member', { memberId: '' }, 'memberId', 'Member is required'],
    ['bad member format', { memberId: 'X-1' }, 'memberId', undefined],
    ['missing amount', { amount: undefined }, 'amount', 'Amount is required'],
    ['empty amount', { amount: '' }, 'amount', 'Amount is required'],
    ['zero amount', { amount: '0' }, 'amount', 'Amount must be greater than 0'],
    ['negative amount', { amount: '-1' }, 'amount', 'Amount must be greater than 0'],
    ['3 decimals', { amount: '1.234' }, 'amount', undefined],
    ['non-numeric amount', { amount: 'abc' }, 'amount', undefined],
    ['comma decimal', { amount: '1,5' }, 'amount', undefined],
    ['numeric (non-string) amount', { amount: 99.99 }, 'amount', 'Amount must be a string'],
    ['too large amount', { amount: '10000000.01' }, 'amount', undefined],
  ] as const)('%s is a validation error on %s', (_name, patch, field, message) => {
    const errors = fieldErrorsOf(createTransactionRequestSchema, { ...VALID_TX, ...patch });
    expect(Object.keys(errors)).toEqual([field]);
    const messages = errors[field] ?? [];
    expect(messages.length).toBeGreaterThan(0);
    // Every message is non-blank; when the table names a message it is the only one.
    expect(messages).toEqual(
      message === undefined ? messages.filter((m) => m.trim() !== '') : [message],
    );
  });

  it.each(['TX-006', 'POS-17-88231', 'receipt/2026/0001', 'a.b_c:d-e/f', '7', 'A'.repeat(64)])(
    'accepts the transaction ID %j as sent by a shop',
    (id) => {
      expect(parse(createTransactionRequestSchema, { ...VALID_TX, id }).id).toBe(id);
    },
  );

  it('trims the transaction ID and matches it exactly (case sensitive, no padding rules)', () => {
    expect(parse(createTransactionRequestSchema, { ...VALID_TX, id: '  POS-1  ' }).id).toBe(
      'POS-1',
    );
    expect(parse(createTransactionRequestSchema, { ...VALID_TX, id: 'pos-1' }).id).toBe('pos-1');
    expect(parse(createTransactionRequestSchema, { ...VALID_TX, id: 'TX-0007' }).id).toBe(
      'TX-0007',
    );
  });

  it('reports every invalid field at once', () => {
    const errors = fieldErrorsOf(createTransactionRequestSchema, {});
    expect(Object.keys(errors).toSorted()).toEqual(['amount', 'id', 'memberId', 'transactionDate']);
  });

  it('rejects a non-object body', () => {
    expect(safeParse(createTransactionRequestSchema, null).success).toBe(false);
    expect(safeParse(createTransactionRequestSchema, 'TX-001').success).toBe(false);
  });

  it('accepts every seed transaction', () => {
    for (const tx of DEMO_SEED.transactions) {
      const result = safeParse(createTransactionRequestSchema, tx);
      expect(result.success).toBe(true);
    }
  });
});

describe('pointsPreviewRequestSchema', () => {
  it('is the create body without id', () => {
    const { id: _id, ...preview } = VALID_TX;
    expect(parse(pointsPreviewRequestSchema, preview)).toEqual(preview);
    expect(parse(pointsPreviewRequestSchema, VALID_TX)).toEqual(preview);
    expect(
      Object.keys(fieldErrorsOf(pointsPreviewRequestSchema, { ...preview, amount: '0' })),
    ).toEqual(['amount']);
  });
});

describe('transactionListQuerySchema', () => {
  it('accepts an empty query and every filter', () => {
    expect(parse(transactionListQuerySchema, {})).toEqual({});
    const full = { memberId: 'M-001', dateFrom: '2026-02-01', dateTo: '2026-03-31' };
    expect(parse(transactionListQuerySchema, full)).toEqual(full);
    expect(parse(transactionListQuerySchema, { dateFrom: '2026-02-01' })).toEqual({
      dateFrom: '2026-02-01',
    });
    expect(parse(transactionListQuerySchema, { dateTo: '2026-02-01' })).toEqual({
      dateTo: '2026-02-01',
    });
    expect(
      parse(transactionListQuerySchema, { dateFrom: '2026-02-01', dateTo: '2026-02-01' }),
    ).toEqual({ dateFrom: '2026-02-01', dateTo: '2026-02-01' });
  });

  it('rejects bad dates and an inverted range', () => {
    expect(
      Object.keys(fieldErrorsOf(transactionListQuerySchema, { dateFrom: '2026-02-30' })),
    ).toEqual(['dateFrom']);
    expect(
      fieldErrorsOf(transactionListQuerySchema, { dateFrom: '2026-03-02', dateTo: '2026-03-01' }),
    ).toEqual({ dateTo: ['The "to" date must be on or after the "from" date'] });
  });
});

const VALID_TX_DTO: TransactionDto = {
  id: 'TX-004',
  transactionDate: '2026-03-10',
  memberId: 'M-002',
  memberName: 'Erik Lindqvist',
  tierCode: 'GOLD',
  tierName: 'Gold',
  amountMinor: 9999,
  earnRateMilli: 1500,
  campaignId: 'C-001',
  campaignName: 'Gold double points, March 2026',
  multiplierMilli: 2000,
  points: 299,
  createdAt: '2026-03-10T12:00:00.000Z',
};

describe('transaction response schemas', () => {
  it('accept a DTO with and without a campaign', () => {
    expect(parse(transactionDtoSchema, VALID_TX_DTO)).toEqual(VALID_TX_DTO);
    const noCampaign = {
      ...VALID_TX_DTO,
      campaignId: null,
      campaignName: null,
      multiplierMilli: 1000,
    };
    expect(parse(transactionDtoSchema, noCampaign)).toEqual(noCampaign);
    expect(
      parse(transactionListResponseSchema, { items: [VALID_TX_DTO, noCampaign] }).items,
    ).toHaveLength(2);
  });

  it('the domain transaction is the DTO without the joined names', () => {
    const { memberName: _m, tierName: _t, campaignName: _c, ...row } = VALID_TX_DTO;
    expect(parse(transactionSchema, row)).toEqual(row);
    expect(safeParse(transactionSchema, { ...row, points: -1 }).success).toBe(false);
    expect(safeParse(transactionSchema, { ...row, amountMinor: 1.5 }).success).toBe(false);
  });

  it('rejects float amounts and missing fields', () => {
    expect(safeParse(transactionDtoSchema, { ...VALID_TX_DTO, amountMinor: 99.99 }).success).toBe(
      false,
    );
    expect(
      safeParse(transactionDtoSchema, { ...VALID_TX_DTO, campaignId: undefined }).success,
    ).toBe(false);
  });
});

describe('pointsBreakdownDtoSchema', () => {
  it('accepts a breakdown with and without a campaign', () => {
    const withCampaign = {
      amountMinor: 9999,
      earnRateMilli: 1500,
      campaignId: 'C-001',
      campaignName: 'March',
      multiplierMilli: 2000,
      points: 299,
    };
    expect(parse(pointsBreakdownDtoSchema, withCampaign)).toEqual(withCampaign);
    const without = {
      ...withCampaign,
      campaignId: null,
      campaignName: null,
      multiplierMilli: 1000,
    };
    expect(parse(pointsBreakdownDtoSchema, without)).toEqual(without);
  });

  it('rejects a multiplier below 1x', () => {
    expect(
      safeParse(pointsBreakdownDtoSchema, {
        amountMinor: 1,
        earnRateMilli: 1,
        campaignId: null,
        campaignName: null,
        multiplierMilli: 999,
        points: 0,
      }).success,
    ).toBe(false);
  });
});

describe('tier schemas', () => {
  it('accept the seed tiers', () => {
    expect(parse(tierListResponseSchema, { items: DEMO_SEED.tiers }).items).toHaveLength(2);
  });

  it('update needs at least one valid field', () => {
    expect(parse(updateTierRequestSchema, { earnRateMilli: 1250 })).toEqual({
      earnRateMilli: 1250,
    });
    expect(parse(updateTierRequestSchema, { name: '  Platinum  ' })).toEqual({ name: 'Platinum' });
    expect(fieldErrorsOf(updateTierRequestSchema, {})).toEqual({
      _form: ['Provide at least one field to update'],
    });
    expect(fieldErrorsOf(updateTierRequestSchema, { earnRateMilli: 0 })).toEqual({
      earnRateMilli: ['Earn rate must be greater than 0'],
    });
    expect(fieldErrorsOf(updateTierRequestSchema, { earnRateMilli: 1.5 })).toEqual({
      earnRateMilli: ['Earn rate must be a whole number'],
    });
    expect(fieldErrorsOf(updateTierRequestSchema, { earnRateMilli: '1500' })).toEqual({
      earnRateMilli: ['Earn rate must be a number'],
    });
    expect(fieldErrorsOf(updateTierRequestSchema, { earnRateMilli: 1_000_001 })).toEqual({
      earnRateMilli: ['Earn rate must be at most 1000 points per SEK'],
    });
    expect(fieldErrorsOf(updateTierRequestSchema, { name: '   ' })).toEqual({
      name: ['Tier name is required'],
    });
    expect(fieldErrorsOf(updateTierRequestSchema, { name: 'x'.repeat(101) })).toEqual({
      name: ['Tier name must be at most 100 characters'],
    });
  });

  it('create needs a code, a name and an earn rate', () => {
    expect(
      parse(createTierRequestSchema, { code: 'PLATINUM', name: ' Platinum ', earnRateMilli: 2000 }),
    ).toEqual({ code: 'PLATINUM', name: 'Platinum', earnRateMilli: 2000 });
    expect(fieldErrorsOf(createTierRequestSchema, {})).toEqual({
      code: ['Tier is required'],
      name: ['Tier name is required'],
      earnRateMilli: ['Earn rate is required'],
    });
    expect(
      fieldErrorsOf(createTierRequestSchema, { code: 'platinum', name: 'P', earnRateMilli: 0 }),
    ).toEqual({
      code: ['Tier code must be upper case letters, digits or _'],
      earnRateMilli: ['Earn rate must be greater than 0'],
    });
  });

  it('path params', () => {
    expect(parse(tierCodeParamsSchema, { code: 'GOLD' })).toEqual({ code: 'GOLD' });
    expect(parse(idParamsSchema, { id: 'TX-001' })).toEqual({ id: 'TX-001' });
    expect(safeParse(idParamsSchema, { id: '' }).success).toBe(false);
  });
});

describe('member schemas', () => {
  const member = {
    id: 'M-001',
    name: 'Anna Svensson',
    tierCode: 'SILVER',
    tierName: 'Silver',
    createdAt: '2026-01-01T00:00:00.000Z',
  };

  it('DTO and list', () => {
    expect(parse(memberDtoSchema, member)).toEqual(member);
    expect(parse(memberListResponseSchema, { items: [member] }).items).toEqual([member]);
  });

  it('create trims the name and validates the tier code', () => {
    expect(parse(createMemberRequestSchema, { name: '  Ny Medlem ', tierCode: 'GOLD' })).toEqual({
      name: 'Ny Medlem',
      tierCode: 'GOLD',
    });
    expect(fieldErrorsOf(createMemberRequestSchema, { name: '', tierCode: 'gold' })).toEqual({
      name: ['Name is required'],
      tierCode: ['Tier code must be upper case letters, digits or _'],
    });
    expect(fieldErrorsOf(createMemberRequestSchema, {})).toEqual({
      name: ['Name is required'],
      tierCode: ['Tier is required'],
    });
    expect(
      Object.keys(
        fieldErrorsOf(createMemberRequestSchema, { name: 'A', tierCode: 'X'.repeat(33) }),
      ),
    ).toEqual(['tierCode']);
  });

  it('update needs at least one field', () => {
    expect(parse(updateMemberRequestSchema, { tierCode: 'GOLD' })).toEqual({ tierCode: 'GOLD' });
    expect(safeParse(updateMemberRequestSchema, {}).success).toBe(false);
    expect(safeParse(updateMemberRequestSchema, { name: undefined }).success).toBe(false);
  });
});

describe('campaign schemas', () => {
  const create = {
    name: 'Summer',
    startDate: '2026-06-01',
    endDate: '2026-08-31',
    multiplierMilli: 1500,
    tierCodes: ['GOLD'],
  };

  it('create accepts a valid body, with or without active', () => {
    expect(parse(createCampaignRequestSchema, create)).toEqual(create);
    expect(parse(createCampaignRequestSchema, { ...create, active: false })).toEqual({
      ...create,
      active: false,
    });
    expect(
      parse(createCampaignRequestSchema, { ...create, endDate: create.startDate }).endDate,
    ).toBe('2026-06-01');
  });

  it('create rejects inverted dates on endDate', () => {
    expect(
      fieldErrorsOf(createCampaignRequestSchema, { ...create, endDate: '2026-05-31' }),
    ).toEqual({
      endDate: ['End date must be on or after the start date'],
    });
  });

  it('create validates multiplier, tiers and dates', () => {
    expect(fieldErrorsOf(createCampaignRequestSchema, { ...create, multiplierMilli: 999 })).toEqual(
      {
        multiplierMilli: ['Multiplier must be at least 1'],
      },
    );
    expect(
      fieldErrorsOf(createCampaignRequestSchema, { ...create, multiplierMilli: 100_001 }),
    ).toEqual({
      multiplierMilli: ['Multiplier must be at most 100'],
    });
    expect(
      fieldErrorsOf(createCampaignRequestSchema, { ...create, multiplierMilli: undefined }),
    ).toEqual({
      multiplierMilli: ['Multiplier is required'],
    });
    expect(
      fieldErrorsOf(createCampaignRequestSchema, { ...create, tierCodes: ['GOLD', 'GOLD'] }),
    ).toEqual({
      tierCodes: ['Each tier may only be listed once'],
    });
    expect(fieldErrorsOf(createCampaignRequestSchema, { ...create, tierCodes: [] })).toEqual({
      tierCodes: [CAMPAIGN_TIERS_REQUIRED_MESSAGE],
    });
    expect(CAMPAIGN_TIERS_REQUIRED_MESSAGE).toBe('Select at least one tier');
    expect(fieldErrorsOf(updateCampaignRequestSchema, { tierCodes: [] })).toEqual({
      tierCodes: ['Select at least one tier'],
    });
    expect(parse(updateCampaignRequestSchema, { tierCodes: ['SILVER', 'GOLD'] })).toEqual({
      tierCodes: ['SILVER', 'GOLD'],
    });
    expect(safeParse(campaignTierCodesSchema, []).success).toBe(false);
    expect(parse(campaignTierCodesSchema, ['GOLD'])).toEqual(['GOLD']);
    expect(fieldErrorsOf(createCampaignRequestSchema, { ...create, tierCodes: undefined })).toEqual(
      {
        tierCodes: ['Tiers are required'],
      },
    );
    expect(fieldErrorsOf(createCampaignRequestSchema, { ...create, tierCodes: 'GOLD' })).toEqual({
      tierCodes: ['Tiers must be a list of tier codes'],
    });
    expect(fieldErrorsOf(createCampaignRequestSchema, { ...create, tierCodes: ['gold'] })).toEqual({
      'tierCodes.0': ['Tier code must be upper case letters, digits or _'],
    });
    expect(
      Object.keys(
        fieldErrorsOf(createCampaignRequestSchema, { ...create, startDate: '2026-02-30' }),
      ),
    ).toEqual(['startDate']);
  });

  it('update needs at least one field and checks dates only when both are sent', () => {
    expect(parse(updateCampaignRequestSchema, { active: false })).toEqual({ active: false });
    expect(parse(updateCampaignRequestSchema, { startDate: '2026-12-01' })).toEqual({
      startDate: '2026-12-01',
    });
    expect(parse(updateCampaignRequestSchema, { endDate: '2026-01-01' })).toEqual({
      endDate: '2026-01-01',
    });
    expect(
      parse(updateCampaignRequestSchema, { startDate: '2026-01-01', endDate: '2026-01-31' }),
    ).toEqual({ startDate: '2026-01-01', endDate: '2026-01-31' });
    expect(fieldErrorsOf(updateCampaignRequestSchema, {})).toEqual({
      _form: ['Provide at least one field to update'],
    });
    expect(
      fieldErrorsOf(updateCampaignRequestSchema, {
        startDate: '2026-02-01',
        endDate: '2026-01-31',
      }),
    ).toEqual({ endDate: ['End date must be on or after the start date'] });
  });

  it('isValidCampaignDateRange checks a merged campaign', () => {
    expect(isValidCampaignDateRange({ startDate: '2026-03-01', endDate: '2026-03-31' })).toBe(true);
    expect(isValidCampaignDateRange({ startDate: '2026-03-01', endDate: '2026-03-01' })).toBe(true);
    expect(isValidCampaignDateRange({ startDate: '2026-03-02', endDate: '2026-03-01' })).toBe(
      false,
    );
  });

  it('DTO and list accept the seed campaign', () => {
    expect(parse(campaignListResponseSchema, { items: DEMO_SEED.campaigns }).items).toHaveLength(1);
    expect(safeParse(campaignDtoSchema, { ...DEMO_SEED.campaigns[0], active: 1 }).success).toBe(
      false,
    );
  });
});

describe('healthResponseSchema', () => {
  it('only accepts ok', () => {
    expect(parse(healthResponseSchema, { status: 'ok' })).toEqual({ status: 'ok' });
    expect(safeParse(healthResponseSchema, { status: 'down' }).success).toBe(false);
  });
});

/** The schema as the OpenAPI document sees it: plain JSON (no symbols, no TypeBox internals). */
function toJson(schema: TSchema): Record<string, unknown> {
  const json: unknown = JSON.parse(JSON.stringify(schema));
  return typeof json === 'object' && json !== null ? { ...json } : {};
}

describe('JSON Schema generation (used for OpenAPI)', () => {
  it.each([
    ['createTransactionRequest', createTransactionRequestSchema],
    ['pointsPreviewRequest', pointsPreviewRequestSchema],
    ['transactionListQuery', transactionListQuerySchema],
    ['createCampaignRequest', createCampaignRequestSchema],
    ['updateCampaignRequest', updateCampaignRequestSchema],
    ['createMemberRequest', createMemberRequestSchema],
    ['updateMemberRequest', updateMemberRequestSchema],
    ['updateTierRequest', updateTierRequestSchema],
  ] as const)(
    '%s is a plain JSON Schema object that accepts unknown keys (input)',
    (_name, schema) => {
      const json = toJson(schema);
      expect(json).toMatchObject({ type: 'object' });
      // Requests drop unknown keys (validate strips them); the document never says "rejected".
      expect(json).not.toHaveProperty('additionalProperties');
    },
  );

  it.each([
    ['transactionListResponse', transactionListResponseSchema],
    ['transactionDto', transactionDtoSchema],
    ['pointsBreakdownDto', pointsBreakdownDtoSchema],
    ['memberListResponse', memberListResponseSchema],
    ['campaignListResponse', campaignListResponseSchema],
    ['tierListResponse', tierListResponseSchema],
    ['healthResponse', healthResponseSchema],
  ] as const)('%s is a closed JSON Schema object (output)', (_name, schema) => {
    expect(toJson(schema)).toMatchObject({ type: 'object', additionalProperties: false });
  });

  it('documents the amount as a string and the date pattern', () => {
    const json = toJson(createTransactionRequestSchema);
    expect(json).toMatchObject({
      type: 'object',
      required: ['id', 'transactionDate', 'memberId', 'amount'],
      properties: {
        amount: { type: 'string' },
        transactionDate: { type: 'string' },
        id: { type: 'string' },
      },
    });
  });
});
