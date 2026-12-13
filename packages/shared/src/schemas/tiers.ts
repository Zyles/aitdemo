import { Type, type Static } from 'typebox';
import { MAX_SORT_ORDER } from '../constants.ts';
import { messages } from '../messages.ts';
import { withRules } from '../schema-rules.ts';
import type { Infer } from '../validate.ts';
import {
  earnRateMilliSchema,
  listResponseSchema,
  nameSchema,
  PATCH_BODY_OPTIONS,
  PATCH_BODY_RULES,
  requiredInt,
  tierCodeSchema,
} from './common.ts';

/** Membership tier (domain object and API DTO): `{ code: 'GOLD', name: 'Gold', earnRateMilli: 1500 }`. */
export const tierSchema = Type.Object(
  {
    code: tierCodeSchema,
    name: nameSchema('Tier name'),
    earnRateMilli: earnRateMilliSchema,
    sortOrder: requiredInt(
      'Sort order',
      {
        minimum: 0,
        maximum: MAX_SORT_ORDER,
        description: 'Display position, 0 is first',
        example: 1,
      },
      {
        keywords: {
          minimum: messages.sortOrder.negative,
          maximum: messages.sortOrder.tooLarge(MAX_SORT_ORDER),
        },
      },
    ),
  },
  { additionalProperties: false },
);
export type Tier = Static<typeof tierSchema>;

export const tierDtoSchema = tierSchema;
export type TierDto = Static<typeof tierDtoSchema>;

/** `GET /tiers` response. */
export const tierListResponseSchema = listResponseSchema(tierDtoSchema);
export type TierListResponse = Static<typeof tierListResponseSchema>;

/** `PATCH /tiers/:code` body. At least one field. */
export const updateTierRequestSchema = withRules(
  Type.Object(
    {
      name: Type.Optional(nameSchema('Tier name')),
      earnRateMilli: Type.Optional(earnRateMilliSchema),
    },
    PATCH_BODY_OPTIONS,
  ),
  PATCH_BODY_RULES,
);
export type UpdateTierRequest = Infer<typeof updateTierRequestSchema>;

/**
 * `POST /tiers` body (ADMIN). The code is the tier's permanent key (`PLATINUM`), so it cannot be
 * changed later. `sortOrder` is not sent: the server puts the new tier last (highest + 1).
 */
export const createTierRequestSchema = Type.Object({
  code: tierCodeSchema,
  name: nameSchema('Tier name'),
  earnRateMilli: earnRateMilliSchema,
});
export type CreateTierRequest = Static<typeof createTierRequestSchema>;
