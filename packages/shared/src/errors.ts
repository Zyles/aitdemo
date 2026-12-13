import { Type, type Static } from 'typebox';
import { messages } from './messages.ts';
import { withRules } from './schema-rules.ts';
import { validate, type FieldErrors, type Infer } from './validate.ts';

/** Every error code the REST API can return (SPEC section 6). */
export const API_ERROR_CODES = {
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  NOT_FOUND: 'NOT_FOUND',
  /**
   * `POST /transactions` with a transaction ID that exists, but for a different member, date or
   * amount. The same ID with the same details is not an error: it returns the first transaction
   * (idempotency, SPEC section 22).
   */
  TRANSACTION_ID_REUSED: 'TRANSACTION_ID_REUSED',
  CONFLICT: 'CONFLICT',
  INTERNAL: 'INTERNAL',
  /** PUT/PATCH/DELETE on a transaction: transactions are immutable (SPEC section 15). */
  IMMUTABLE_TRANSACTION: 'IMMUTABLE_TRANSACTION',
  /** No valid session, or a failed login (SPEC section 12). */
  UNAUTHENTICATED: 'UNAUTHENTICATED',
  /** Signed in, but the role may not do this (SPEC section 12). */
  FORBIDDEN: 'FORBIDDEN',
} as const;

/** `{ type: 'string', enum: [...] }`; the values are in `apiErrorCodeSchema.enum`. */
export const apiErrorCodeSchema = Type.Enum(Object.values(API_ERROR_CODES), { type: 'string' });
export type ApiErrorCode = Static<typeof apiErrorCodeSchema>;

/** HTTP status for each error code. */
export const API_ERROR_HTTP_STATUS = {
  VALIDATION_ERROR: 400,
  NOT_FOUND: 404,
  TRANSACTION_ID_REUSED: 409,
  CONFLICT: 409,
  INTERNAL: 500,
  IMMUTABLE_TRANSACTION: 405,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
} as const satisfies Record<ApiErrorCode, number>;

/**
 * `fieldErrors` is keyed by request field (`"amount"`, nested paths joined with `.`). Written as
 * plain JSON Schema (`propertyNames` + `additionalProperties`), the shape the OpenAPI document
 * has always shown; `Type.Record` would emit `patternProperties` instead.
 */
export const fieldErrorsSchema = withRules(
  Type.Unsafe<FieldErrors>({
    type: 'object',
    propertyNames: { type: 'string' },
    additionalProperties: Type.Array(Type.String()),
  }),
  { type: (value) => messages.defaults.type('record', value) },
);

const apiErrorSchema = Type.Object(
  {
    code: apiErrorCodeSchema,
    message: Type.String(),
    fieldErrors: Type.Optional(fieldErrorsSchema),
  },
  { additionalProperties: false },
);

/** Error envelope for every non-2xx response. */
export const apiErrorBodySchema = Type.Object(
  { error: apiErrorSchema },
  { additionalProperties: false },
);
export interface ApiErrorBody {
  error: Infer<typeof apiErrorSchema>;
}

/** Type guard for unknown JSON (for example a failed `fetch` response body). */
export function isApiErrorBody(value: unknown): value is ApiErrorBody {
  return validate(apiErrorBodySchema, value).ok;
}

/** Builds an `ApiErrorBody`, omitting `fieldErrors` when not given. */
export function createApiErrorBody(
  code: ApiErrorCode,
  message: string,
  fieldErrors?: FieldErrors,
): ApiErrorBody {
  return fieldErrors === undefined
    ? { error: { code, message } }
    : { error: { code, message, fieldErrors } };
}
