import { Type, type Static } from 'typebox';
import {
  amountMinorSchema,
  campaignIdSchema,
  earnRateMilliSchema,
  multiplierMilliSchema,
  nameSchema,
  nullable,
  pointsSchema,
} from './common.ts';

/**
 * How the points of one transaction were (or would be) calculated. Returned by
 * `POST /points/preview` and by `computePointsBreakdown`.
 */
export const pointsBreakdownDtoSchema = Type.Object(
  {
    amountMinor: amountMinorSchema,
    earnRateMilli: earnRateMilliSchema,
    campaignId: nullable(campaignIdSchema),
    campaignName: nullable(nameSchema('Campaign name')),
    multiplierMilli: multiplierMilliSchema,
    points: pointsSchema,
  },
  { additionalProperties: false },
);
export type PointsBreakdownDto = Static<typeof pointsBreakdownDtoSchema>;

/** Domain alias: the breakdown has the same shape inside the services and on the wire. */
export const pointsBreakdownSchema = pointsBreakdownDtoSchema;
export type PointsBreakdown = PointsBreakdownDto;
