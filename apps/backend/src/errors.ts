import {
  API_ERROR_CODES,
  API_ERROR_HTTP_STATUS,
  type ApiErrorBody,
  type ApiErrorCode,
  createApiErrorBody,
  type FieldErrors,
} from '@aitdemo/shared';

/**
 * An expected, user-facing error thrown by services. The global error handler turns it into the
 * `ApiErrorBody` envelope with the HTTP status that belongs to `code`.
 */
export class AppError extends Error {
  override readonly name = 'AppError';
  readonly code: ApiErrorCode;
  readonly fieldErrors: FieldErrors | undefined;
  /** Extra response headers, for example `Allow` on a 405. */
  readonly headers: Readonly<Record<string, string>>;

  constructor(
    code: ApiErrorCode,
    message: string,
    fieldErrors?: FieldErrors,
    headers: Readonly<Record<string, string>> = {},
  ) {
    super(message);
    this.code = code;
    this.fieldErrors = fieldErrors;
    this.headers = headers;
  }

  get statusCode(): number {
    return API_ERROR_HTTP_STATUS[this.code];
  }

  toBody(): ApiErrorBody {
    return createApiErrorBody(this.code, this.message, this.fieldErrors);
  }
}

/** 400 with errors on one or more request fields. */
export function validationError(fieldErrors: FieldErrors, message = 'Validation failed'): AppError {
  return new AppError(API_ERROR_CODES.VALIDATION_ERROR, message, fieldErrors);
}

/** 400 with a single error on one request field. */
export function fieldError(field: string, message: string): AppError {
  return validationError({ [field]: [message] });
}

export function notFound(message: string): AppError {
  return new AppError(API_ERROR_CODES.NOT_FOUND, message);
}

export function conflict(message: string): AppError {
  return new AppError(API_ERROR_CODES.CONFLICT, message);
}

export const SIGN_IN_REQUIRED_MESSAGE = 'Sign in to continue';

/** 401: no valid session, or a failed login (always the same message for a failed login). */
export function unauthenticated(message: string = SIGN_IN_REQUIRED_MESSAGE): AppError {
  return new AppError(API_ERROR_CODES.UNAUTHENTICATED, message);
}

export const ADMIN_ONLY_MESSAGE = 'Only an admin can do this';

/** 403: signed in, but not allowed (role, scope or a missing CSRF header). */
export function forbidden(message: string = ADMIN_ONLY_MESSAGE): AppError {
  return new AppError(API_ERROR_CODES.FORBIDDEN, message);
}

export const IMMUTABLE_TRANSACTION_MESSAGE =
  'Transactions cannot be changed or deleted. Register a new transaction to adjust an amount.';

/** 405: transactions are immutable (SPEC section 15). `allow` lists the methods that do work. */
export function immutableTransaction(allow: string): AppError {
  return new AppError(
    API_ERROR_CODES.IMMUTABLE_TRANSACTION,
    IMMUTABLE_TRANSACTION_MESSAGE,
    undefined,
    { Allow: allow },
  );
}

/**
 * 409: the transaction ID exists, but for a different member, date or amount. The same ID with
 * the same details is not an error (it replays the first answer, SPEC section 22).
 */
export function transactionIdReused(id: string): AppError {
  return new AppError(
    API_ERROR_CODES.TRANSACTION_ID_REUSED,
    `Transaction ID ${id} was already used for a different transaction`,
    { id: [`Transaction ID ${id} was already used for a different transaction`] },
  );
}
