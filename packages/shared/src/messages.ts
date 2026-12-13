/**
 * Every validation message the API and the UI can show, in one table (SPEC section 21, decision
 * 3). Backend, frontend and tests assert these texts word for word, so change them here only and
 * on purpose. Schemas never carry message text in their JSON Schema (Swagger stays clean): the
 * schema builders in `schemas/common.ts` attach these texts as validation rules, and `validate`
 * reports them.
 *
 * Labelled messages are templates (`required('Amount')` is `"Amount is required"`). `defaults`
 * holds the generic texts for fields without a label (path params, the `memberId` query filter,
 * response-only fields); the wording is fixed by the tests.
 */

/** How a value's type is named in a default message: `null`, `array`, `string`, ... */
export function receivedType(value: unknown): string {
  if (value === null) {
    return 'null';
  }
  if (Array.isArray(value)) {
    return 'array';
  }
  if (typeof value === 'number' && Number.isNaN(value)) {
    return 'NaN';
  }
  return typeof value;
}

export const messages = {
  /** Messages for a field with a label (`Amount`, `Tier name`, `Transaction ID`, ...). */
  field: {
    required: (label: string): string => `${label} is required`,
    notString: (label: string): string => `${label} must be a string`,
    notNumber: (label: string): string => `${label} must be a number`,
    notWholeNumber: (label: string): string => `${label} must be a whole number`,
    tooLong: (label: string, max: number): string =>
      `${label} must be at most ${String(max)} characters`,
    negative: (label: string): string => `${label} cannot be negative`,
  },

  /** `Member ID must look like M-001`. */
  id: {
    invalid: (entity: string, example: string): string => `${entity} ID must look like ${example}`,
  },

  date: {
    format: 'Date must use the format YYYY-MM-DD',
    calendar: 'Date must be a real calendar date',
  },

  month: {
    format: 'Month must use the format YYYY-MM',
  },

  timestamp: {
    format: 'Timestamp must be an ISO 8601 UTC time',
  },

  tierCode: {
    tooLong: 'Tier code must be at most 32 characters',
    format: 'Tier code must be upper case letters, digits or _',
  },

  transactionId: {
    tooLong: 'Transaction ID must be at most 64 characters',
    format:
      'Transaction ID may only use letters, digits and the characters . _ : / - (no spaces), and must start with a letter or digit',
  },

  amount: {
    positive: 'Amount must be greater than 0',
    tooLarge: 'Amount is too large',
  },

  /** Messages of `parseSekToMinor` (the SEK amount string, `"99.99"`). */
  sek: {
    required: 'Amount is required',
    positive: 'Amount must be greater than 0',
    format: 'Enter an amount in SEK using digits and at most 2 decimals, for example 99.99',
    /** `maxText` is the formatted limit, `formatSek(MAX_AMOUNT_MINOR)`. */
    tooLarge: (maxText: string): string => `Amount must be at most ${maxText}`,
  },

  /** Messages of `parseDecimalToMilli` (rates and multipliers typed as decimals, `"1.5"`). */
  decimal: {
    required: 'A value is required',
    format: 'Enter a number using digits and at most 3 decimals, for example 1.5',
    tooLarge: 'The value is too large',
  },

  earnRate: {
    positive: 'Earn rate must be greater than 0',
    tooLarge: 'Earn rate must be at most 1000 points per SEK',
  },

  multiplier: {
    tooSmall: 'Multiplier must be at least 1',
    tooLarge: 'Multiplier must be at most 100',
  },

  points: {
    negative: 'Points cannot be negative',
  },

  sortOrder: {
    negative: 'Sort order cannot be negative',
    tooLarge: (max: number): string => `Sort order must be at most ${String(max)}`,
  },

  campaign: {
    tiersRequired: 'Tiers are required',
    tiersNotList: 'Tiers must be a list of tier codes',
    selectTier: 'Select at least one tier',
    tierListedTwice: 'Each tier may only be listed once',
    dateOrder: 'End date must be on or after the start date',
  },

  transactionList: {
    dateOrder: 'The "to" date must be on or after the "from" date',
  },

  update: {
    atLeastOneField: 'Provide at least one field to update',
  },

  auth: {
    invalidLogin: 'Invalid username or password',
  },

  /**
   * Generic messages for fields without a label. `expected` is the JSON type (`string`,
   * `number`, `boolean`, `object`, `array`, `record`).
   */
  defaults: {
    type: (expected: string, value: unknown): string =>
      `Invalid input: expected ${expected}, received ${receivedType(value)}`,
    enum: (values: readonly unknown[]): string =>
      values.length === 1
        ? `Invalid input: expected ${JSON.stringify(values[0])}`
        : `Invalid option: expected one of ${values.map((value) => JSON.stringify(value)).join('|')}`,
    minLength: (limit: number): string =>
      `Too small: expected string to have >=${String(limit)} characters`,
    maxLength: (limit: number): string =>
      `Too big: expected string to have <=${String(limit)} characters`,
    pattern: (pattern: string): string => `Invalid string: must match pattern /${pattern}/`,
    format: (format: string): string => `Invalid string: must be a valid ${format}`,
    integer: 'Invalid input: expected int, received number',
    minimum: (limit: number): string => `Too small: expected number to be >=${String(limit)}`,
    exclusiveMinimum: (limit: number): string =>
      `Too small: expected number to be >${String(limit)}`,
    maximum: (limit: number): string => `Too big: expected number to be <=${String(limit)}`,
    exclusiveMaximum: (limit: number): string => `Too big: expected number to be <${String(limit)}`,
    minItems: (limit: number): string =>
      `Too small: expected array to have >=${String(limit)} items`,
    maxItems: (limit: number): string => `Too big: expected array to have <=${String(limit)} items`,
    uniqueItems: 'Invalid input: expected unique items',
    minProperties: (limit: number): string =>
      `Too small: expected object to have >=${String(limit)} properties`,
    /** Last resort when the validator reports a rule without a message. */
    invalid: 'Invalid value',
  },
} as const;
