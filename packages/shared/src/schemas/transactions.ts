import { Type, type Static } from 'typebox';
import { messages } from '../messages.ts';
import { isRecord, withRules } from '../schema-rules.ts';
import type { Infer } from '../validate.ts';
import {
  amountMinorSchema,
  campaignIdSchema,
  dateStringSchema,
  datesInOrder,
  earnRateMilliSchema,
  listResponseSchema,
  memberIdSchema,
  multiplierMilliSchema,
  nameSchema,
  nullable,
  pointsSchema,
  sekAmountStringSchema,
  tierCodeSchema,
  timestampSchema,
  transactionIdSchema,
} from './common.ts';

/**
 * Stored transaction (domain object, one row of `transactions`). `tierCode`, `earnRateMilli`,
 * `campaignId` and `multiplierMilli` are a snapshot of what the points were calculated with.
 */
export const transactionSchema = Type.Object(
  {
    id: transactionIdSchema,
    transactionDate: dateStringSchema,
    memberId: memberIdSchema,
    tierCode: tierCodeSchema,
    amountMinor: amountMinorSchema,
    earnRateMilli: earnRateMilliSchema,
    campaignId: nullable(campaignIdSchema),
    multiplierMilli: multiplierMilliSchema,
    points: pointsSchema,
    createdAt: timestampSchema,
  },
  { additionalProperties: false },
);
export type Transaction = Static<typeof transactionSchema>;

/** Transaction as returned by the API: the stored row plus member, tier and campaign names. */
export const transactionDtoSchema = Type.Object(
  {
    id: transactionIdSchema,
    transactionDate: dateStringSchema,
    memberId: memberIdSchema,
    memberName: nameSchema('Member name'),
    tierCode: tierCodeSchema,
    tierName: nameSchema('Tier name'),
    amountMinor: amountMinorSchema,
    earnRateMilli: earnRateMilliSchema,
    campaignId: nullable(campaignIdSchema),
    campaignName: nullable(nameSchema('Campaign name')),
    multiplierMilli: multiplierMilliSchema,
    points: pointsSchema,
    createdAt: timestampSchema,
  },
  { additionalProperties: false },
);
export type TransactionDto = Static<typeof transactionDtoSchema>;

/** `GET /transactions` response, sorted by date desc, then newest registered first. */
export const transactionListResponseSchema = listResponseSchema(transactionDtoSchema);
export type TransactionListResponse = Static<typeof transactionListResponseSchema>;

/** `GET /transactions` query string. */
export const transactionListQuerySchema = withRules(
  Type.Object({
    memberId: Type.Optional(Type.String({ minLength: 1 })),
    dateFrom: Type.Optional(dateStringSchema),
    dateTo: Type.Optional(dateStringSchema),
  }),
  {
    refine: [
      {
        check: (value) => !isRecord(value) || datesInOrder(value.dateFrom, value.dateTo),
        message: messages.transactionList.dateOrder,
        path: 'dateTo',
      },
    ],
  },
);
export type TransactionListQuery = Infer<typeof transactionListQuerySchema>;

/** Body fields shared by `POST /transactions` and `POST /points/preview`. */
const transactionInputProperties = {
  transactionDate: dateStringSchema,
  memberId: memberIdSchema,
  amount: sekAmountStringSchema,
};

/**
 * `POST /transactions` body. `id` is the transaction ID the caller chooses and the idempotency
 * key (SPEC section 22). `amount` is a decimal SEK string (`"99.99"`), never a number. An unknown
 * `memberId` is reported by the service as a 400 on `memberId`.
 */
export const createTransactionRequestSchema = Type.Object({
  id: transactionIdSchema,
  ...transactionInputProperties,
});
export type CreateTransactionRequest = Static<typeof createTransactionRequestSchema>;

/** `POST /points/preview` body: the create body without `id`. Writes nothing. */
export const pointsPreviewRequestSchema = Type.Object(transactionInputProperties);
export type PointsPreviewRequest = Static<typeof pointsPreviewRequestSchema>;
