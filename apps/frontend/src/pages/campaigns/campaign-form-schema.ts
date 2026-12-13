import {
  createCampaignRequestSchema,
  formatMilli,
  messages,
  validate,
  type CampaignDto,
  type CreateCampaignRequest,
  type FieldErrors,
  type Result,
} from '@aitdemo/shared';
import { parseDecimalField } from '@/lib/decimal-field';
import { preCheck, withFormChecks } from '@/lib/form-resolver';

export const SELECT_TIER_MESSAGE = messages.campaign.selectTier;

/** What the campaign dialog holds: the multiplier as typed (`"2"`, `"1.5"`). */
export type CampaignFormValues = {
  name: string;
  startDate: string;
  endDate: string;
  multiplier: string;
  tierCodes: string[];
  active: boolean;
};

/** What the dialog sends: exactly a `CreateCampaignRequest` (also the PATCH body when editing). */
export type CampaignFormOutput = CreateCampaignRequest;

export const CAMPAIGN_FORM_FIELDS = [
  'name',
  'startDate',
  'endDate',
  'multiplier',
  'tierCodes',
  'active',
] as const;

/** Server field names that differ from the form's. */
export const CAMPAIGN_FIELD_ALIASES = { multiplierMilli: 'multiplier' } as const;

const DATE_REQUIRED_MESSAGE = messages.field.required('Date');

/**
 * Campaign dialog validation, built on the shared `createCampaignRequestSchema`. The multiplier
 * is typed as a decimal and converted to milli (`"1.5"` -> `1500`) before the request is
 * validated; an empty date says "Date is required". SPEC 17: tiers are always named explicitly,
 * so an empty list is "Select at least one tier" (the shared rule), before any request is sent.
 * The end date before the start date is reported on `endDate`.
 */
export function validateCampaignForm(
  values: CampaignFormValues,
): Result<CampaignFormOutput, FieldErrors> {
  const multiplier = parseDecimalField('Multiplier', values.multiplier);
  const result = validate(createCampaignRequestSchema, {
    name: values.name,
    startDate: values.startDate,
    endDate: values.endDate,
    // A multiplier that does not parse is left out: its own message replaces "is required".
    multiplierMilli: multiplier.ok ? multiplier.value : undefined,
    tierCodes: values.tierCodes,
    active: values.active,
  });
  return withFormChecks(
    result,
    {
      ...preCheck('startDate', values.startDate === '', DATE_REQUIRED_MESSAGE),
      ...preCheck('endDate', values.endDate === '', DATE_REQUIRED_MESSAGE),
      ...(multiplier.ok ? {} : { multiplier: [multiplier.error] }),
    },
    CAMPAIGN_FIELD_ALIASES,
  );
}

export function campaignFormDefaults(campaign?: CampaignDto): CampaignFormValues {
  if (campaign === undefined) {
    return { name: '', startDate: '', endDate: '', multiplier: '2', tierCodes: [], active: true };
  }
  return {
    name: campaign.name,
    startDate: campaign.startDate,
    endDate: campaign.endDate,
    multiplier: formatMilli(campaign.multiplierMilli),
    tierCodes: [...campaign.tierCodes],
    active: campaign.active,
  };
}
