import {
  Type,
  type Static,
  type TInteger,
  type TNumberOptions,
  type TSchema,
  type TString,
  type TStringOptions,
} from 'typebox';
import {
  MAX_AMOUNT_MINOR,
  MAX_EARN_RATE_MILLI,
  MAX_MULTIPLIER_MILLI,
  MIN_MULTIPLIER_MILLI,
  TRANSACTION_ID_MAX_LENGTH,
  TRANSACTION_ID_PATTERN,
} from '../constants.ts';
import { DATE_STRING_PATTERN } from '../dates.ts';
import { CAMPAIGN_ID_PATTERN, MEMBER_ID_PATTERN, parseId, USER_ID_PATTERN } from '../ids.ts';
import { messages } from '../messages.ts';
import { parseSekToMinor, SEK_AMOUNT_PATTERN } from '../money.ts';
import { withRules, type SchemaRulesInit } from '../schema-rules.ts';

/** Rules a builder adds on top of the "required" and "wrong type" messages it sets itself. */
export type FieldRules = Omit<SchemaRulesInit, 'required' | 'type'>;

/**
 * A string schema whose "missing" and "wrong type" errors name the field:
 * `"Amount is required"`, `"Amount must be a string"`. `options` are the JSON Schema keywords
 * (`minLength`, `pattern`, `description`, `example`, ...); `rules` the messages for them.
 */
export function requiredString(
  label: string,
  options: TStringOptions = {},
  rules: FieldRules = {},
): TString {
  return withRules(Type.String(options), {
    ...rules,
    required: messages.field.required(label),
    type: messages.field.notString(label),
  });
}

/**
 * A required integer schema with readable messages: `"Amount is required"`, `"Amount must be a
 * number"`, `"Amount must be a whole number"`.
 */
export function requiredInt(
  label: string,
  options: TNumberOptions = {},
  rules: FieldRules = {},
): TInteger {
  return withRules(Type.Integer(options), {
    ...rules,
    required: messages.field.required(label),
    type: messages.field.notNumber(label),
    keywords: { integer: messages.field.notWholeNumber(label), ...rules.keywords },
  });
}

/** `T | null` as `anyOf: [T, { type: 'null' }]` (how the OpenAPI document shows nullable fields). */
export function nullable<T extends TSchema>(schema: T) {
  return Type.Union([schema, Type.Null()]);
}

/** What the Swagger UI shows for each kind of name, instead of the word "string". */
const NAME_EXAMPLES: Readonly<Record<string, string>> = {
  'Tier name': 'Gold',
  'Member name': 'Anna Svensson',
  Name: 'Anna Svensson',
  'Display name': 'Anna Svensson',
  'Campaign name': 'Gold double points, March 2026',
};

/** Longest display name (members, tiers, campaigns, users). */
export const NAME_MAX_LENGTH = 100;

/** Non-blank display name, trimmed, at most 100 characters. */
export function nameSchema(label: string): TString {
  const example = NAME_EXAMPLES[label];
  return requiredString(
    label,
    {
      minLength: 1,
      maxLength: NAME_MAX_LENGTH,
      ...(example === undefined ? {} : { example }),
    },
    {
      trim: true,
      abort: ['minLength'],
      keywords: {
        minLength: messages.field.required(label),
        maxLength: messages.field.tooLong(label, NAME_MAX_LENGTH),
      },
    },
  );
}

/**
 * A real calendar date as `YYYY-MM-DD` (rejects `2026-02-30` and `2026-3-1`). The `example` is
 * what the Swagger UI shows; without it the UI invents a string from the pattern ("6724-63-78").
 * `format: 'date'` documents (and, in Ajv, checks) the calendar rule.
 */
export const dateStringSchema = requiredString(
  'Date',
  {
    pattern: DATE_STRING_PATTERN.source,
    format: 'date',
    description: 'Calendar date, YYYY-MM-DD',
    example: '2026-03-01',
  },
  {
    abort: ['pattern'],
    keywords: { pattern: messages.date.format, format: messages.date.calendar },
  },
);

/** Tier codes: an upper case letter, then upper case letters, digits or `_`. */
export const TIER_CODE_PATTERN = /^[A-Z][A-Z0-9_]*$/;

/** Longest tier code. */
export const TIER_CODE_MAX_LENGTH = 32;

/** Tier code such as `SILVER` or `GOLD`. */
export const tierCodeSchema = requiredString(
  'Tier',
  {
    minLength: 1,
    maxLength: TIER_CODE_MAX_LENGTH,
    pattern: TIER_CODE_PATTERN.source,
    example: 'GOLD',
  },
  {
    abort: ['minLength'],
    keywords: {
      minLength: messages.field.required('Tier'),
      maxLength: messages.tierCode.tooLong,
      pattern: messages.tierCode.format,
    },
  },
);

/** True when the digits of a display ID are a usable number from 1 (`M-000` is not). */
function idNumberInRange(value: unknown): boolean {
  return typeof value === 'string' && parseId(value) !== null;
}

/**
 * A display ID: required, the pattern, then the number check. Every bad ID gets the one message
 * shared with the backend: `Member ID must look like M-001`.
 */
function idSchema(label: string, entity: string, pattern: RegExp, prefix: string): TString {
  const example = `${prefix}-001`;
  const invalid = messages.id.invalid(entity, example);
  return requiredString(
    label,
    {
      minLength: 1,
      pattern: pattern.source,
      description: `${entity} ID, ${example} and up`,
      example,
    },
    {
      abort: ['minLength', 'pattern'],
      keywords: { minLength: messages.field.required(label), pattern: invalid },
      refine: [{ check: idNumberInRange, message: invalid }],
    },
  );
}

/**
 * The transaction ID the caller sends (a shop, a till or an admin): required, 1 to 64 characters
 * from `TRANSACTION_ID_PATTERN`, trimmed. It is the transaction's public ID **and** its
 * idempotency key: sending the same ID again never creates a second transaction (SPEC section 22).
 */
export const transactionIdSchema = requiredString(
  'Transaction ID',
  {
    minLength: 1,
    maxLength: TRANSACTION_ID_MAX_LENGTH,
    pattern: TRANSACTION_ID_PATTERN.source,
    description:
      'The shop’s own ID for the purchase, for example a receipt number. Unique; sending the same ' +
      'ID again returns the first transaction instead of creating another.',
    example: 'POS-17-88231',
  },
  {
    abort: ['minLength'],
    trim: true,
    keywords: {
      minLength: messages.field.required('Transaction ID'),
      maxLength: messages.transactionId.tooLong,
      pattern: messages.transactionId.format,
    },
  },
);

/** Member ID such as `M-001`. */
export const memberIdSchema = idSchema('Member', 'Member', MEMBER_ID_PATTERN, 'M');

/** Campaign ID such as `C-001`. */
export const campaignIdSchema = idSchema('Campaign', 'Campaign', CAMPAIGN_ID_PATTERN, 'C');

/** User ID such as `U-001`. */
export const userIdSchema = idSchema('User', 'User', USER_ID_PATTERN, 'U');

/**
 * The message for a rejected SEK amount string: exactly what `parseSekToMinor` says
 * ("Amount is required", "Amount must be greater than 0", the format hint, the upper limit).
 */
export function sekAmountMessage(value: unknown): string {
  if (typeof value !== 'string') {
    return messages.sek.format;
  }
  const parsed = parseSekToMinor(value);
  return parsed.ok ? messages.sek.format : parsed.error.message;
}

/**
 * Decimal SEK amount sent over the wire as a string (`"99.99"`): `^\d+(\.\d{1,2})?$`, > 0 and
 * at most SEK 10,000,000. Convert with `parseSekToMinor` after validation.
 */
export const sekAmountStringSchema = requiredString(
  'Amount',
  {
    pattern: SEK_AMOUNT_PATTERN.source,
    description: 'Amount in SEK as a decimal string, at most 2 decimals',
    example: '99.99',
  },
  {
    abort: ['pattern'],
    keywords: { pattern: sekAmountMessage },
    refine: [
      {
        check: (value) => typeof value === 'string' && parseSekToMinor(value).ok,
        message: sekAmountMessage,
      },
    ],
  },
);

/** Amount in öre: positive integer, at most `MAX_AMOUNT_MINOR`. */
export const amountMinorSchema = requiredInt(
  'Amount',
  {
    exclusiveMinimum: 0,
    maximum: MAX_AMOUNT_MINOR,
    description: 'Amount in öre (minor units)',
    example: 9999,
  },
  {
    keywords: { exclusiveMinimum: messages.amount.positive, maximum: messages.amount.tooLarge },
  },
);

/** Tier earn rate in thousandths of a point per SEK: `1000` = 1 pt/SEK. */
export const earnRateMilliSchema = requiredInt(
  'Earn rate',
  {
    exclusiveMinimum: 0,
    maximum: MAX_EARN_RATE_MILLI,
    description: 'Points per SEK in thousandths: 1500 = 1.5',
    example: 1500,
  },
  {
    keywords: { exclusiveMinimum: messages.earnRate.positive, maximum: messages.earnRate.tooLarge },
  },
);

/** Campaign multiplier in thousandths: `2000` = 2x. At least 1x. */
export const multiplierMilliSchema = requiredInt(
  'Multiplier',
  {
    minimum: MIN_MULTIPLIER_MILLI,
    maximum: MAX_MULTIPLIER_MILLI,
    description: 'Multiplier in thousandths: 2000 = 2x',
    example: 2000,
  },
  { keywords: { minimum: messages.multiplier.tooSmall, maximum: messages.multiplier.tooLarge } },
);

/**
 * A non-negative integer (points, counts, sums in öre). `maximum` documents the safe-integer
 * range; `example` is the value the Swagger UI shows (without it the UI shows 9007199254740991).
 */
export function nonNegativeIntSchema(label: string, options: TNumberOptions = {}): TInteger {
  return requiredInt(
    label,
    { minimum: 0, maximum: Number.MAX_SAFE_INTEGER, ...options },
    { keywords: { minimum: messages.field.negative(label) } },
  );
}

/** Points total (never negative). */
export const pointsSchema = nonNegativeIntSchema('Points', {
  description: 'Points earned',
  example: 299,
});

/** ISO 8601 UTC instant with optional milliseconds: `2026-03-10T12:00:00.000Z`. */
export const TIMESTAMP_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;

/**
 * Server-side audit instant (when a row was created), ISO 8601 in UTC, for example
 * `2026-03-10T12:00:00.000Z`. The only value in the API that carries a time of day; every
 * business date is `YYYY-MM-DD`.
 */
export const timestampSchema = requiredString(
  'Timestamp',
  {
    pattern: TIMESTAMP_PATTERN.source,
    description: 'Creation time (ISO 8601, UTC)',
    example: '2026-03-10T12:00:00.000Z',
  },
  { keywords: { pattern: messages.timestamp.format } },
);

/** `{ items: T[] }` wrapper used by every list endpoint. */
export function listResponseSchema<T extends TSchema>(item: T) {
  return Type.Object({ items: Type.Array(item) }, { additionalProperties: false });
}

/** Path params `:id` (members, campaigns, transactions). Format is not checked: unknown is 404. */
export const idParamsSchema = Type.Object({ id: Type.String({ minLength: 1 }) });
export type IdParams = Static<typeof idParamsSchema>;

/** Path params `:code` (tiers). */
export const tierCodeParamsSchema = Type.Object({ code: Type.String({ minLength: 1 }) });
export type TierCodeParams = Static<typeof tierCodeParamsSchema>;

/** `GET /health` response. */
export const healthResponseSchema = Type.Object(
  { status: Type.Enum(['ok'], { type: 'string' }) },
  { additionalProperties: false },
);
export type HealthResponse = Static<typeof healthResponseSchema>;

/**
 * Cross-field date order (campaign start/end, list filter from/to): true unless both are strings
 * and `from` is after `to`. A missing date is not this rule's business.
 */
export function datesInOrder(from: unknown, to: unknown): boolean {
  return typeof from !== 'string' || typeof to !== 'string' || from <= to;
}

/** True when at least one property is not `undefined` (PATCH bodies). */
export function hasAtLeastOneField(value: Readonly<Record<string, unknown>>): boolean {
  return Object.values(value).some((field) => field !== undefined);
}

export const AT_LEAST_ONE_FIELD_MESSAGE = messages.update.atLeastOneField;

/**
 * Options and rules for a PATCH body: at least one field (`minProperties: 1`, reported under
 * `_form` as "Provide at least one field to update").
 */
export const PATCH_BODY_OPTIONS = { minProperties: 1 } as const;
export const PATCH_BODY_RULES: SchemaRulesInit = {
  keywords: { minProperties: AT_LEAST_ONE_FIELD_MESSAGE },
};
