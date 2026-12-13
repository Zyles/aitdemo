import {
  createTierRequestSchema,
  formatMilli,
  messages,
  updateTierRequestSchema,
  validate,
  type CreateTierRequest,
  type FieldErrors,
  type Result,
  type TierDto,
  type UpdateTierRequest,
} from '@aitdemo/shared';
import { parseDecimalField } from '@/lib/decimal-field';
import { preCheck, withFormChecks } from '@/lib/form-resolver';

/** Edit tier dialog: the name and the earn rate as typed, in points per SEK (`"1.5"`). */
export type TierFormValues = { name: string; earnRate: string };
export type TierFormOutput = UpdateTierRequest;

export const TIER_FORM_FIELDS = ['name', 'earnRate'] as const;
export const TIER_FIELD_ALIASES = { earnRateMilli: 'earnRate' } as const;

/**
 * Tier dialog validation: name and earn rate typed as points per SEK (`"1.5"`), sent as milli
 * (`1500`) in the `PATCH /tiers/:code` body, checked by the shared `updateTierRequestSchema`.
 */
export function validateTierForm(values: TierFormValues): Result<TierFormOutput, FieldErrors> {
  const earnRate = parseDecimalField('Earn rate', values.earnRate);
  const result = validate(updateTierRequestSchema, {
    name: values.name,
    earnRateMilli: earnRate.ok ? earnRate.value : undefined,
  });
  return withFormChecks(
    result,
    earnRate.ok ? {} : { earnRate: [earnRate.error] },
    TIER_FIELD_ALIASES,
  );
}

export function tierFormDefaults(tier: TierDto): TierFormValues {
  return { name: tier.name, earnRate: formatMilli(tier.earnRateMilli) };
}

/** New tier dialog: code, name and the earn rate as typed. */
export type NewTierFormValues = { code: string; name: string; earnRate: string };
export type NewTierFormOutput = CreateTierRequest;

/**
 * New tier dialog validation (SPEC 20.4): code (trimmed; the shared tier code rules: upper case
 * letters, digits and `_`; empty says "Code is required"), name, and the earn rate as a decimal,
 * sent as `POST /tiers` with `earnRateMilli`. The server picks `sortOrder`.
 */
export function validateNewTierForm(
  values: NewTierFormValues,
): Result<NewTierFormOutput, FieldErrors> {
  const code = values.code.trim();
  const earnRate = parseDecimalField('Earn rate', values.earnRate);
  const result = validate(createTierRequestSchema, {
    code,
    name: values.name,
    earnRateMilli: earnRate.ok ? earnRate.value : undefined,
  });
  return withFormChecks(
    result,
    {
      ...preCheck('code', code === '', messages.field.required('Code')),
      ...(earnRate.ok ? {} : { earnRate: [earnRate.error] }),
    },
    TIER_FIELD_ALIASES,
  );
}

export const NEW_TIER_FORM_FIELDS = ['code', 'name', 'earnRate'] as const;

export const NEW_TIER_FORM_DEFAULTS: NewTierFormValues = { code: '', name: '', earnRate: '' };
