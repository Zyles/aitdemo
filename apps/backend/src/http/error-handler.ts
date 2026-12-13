import {
  API_ERROR_CODES,
  type ApiErrorBody,
  createApiErrorBody,
  type FieldErrors,
  SchemaValidationError,
  toFieldErrors,
  type ValidationIssue,
} from '@aitdemo/shared';
import type { FastifyInstance } from 'fastify';
import { AppError } from '../errors.ts';

export interface ErrorResponse {
  readonly statusCode: number;
  readonly body: ApiErrorBody;
  /** Extra response headers (for example `Allow` on a 405). */
  readonly headers?: Readonly<Record<string, string>>;
  /** True for unexpected errors that must be logged with their stack. */
  readonly unexpected: boolean;
}

export const VALIDATION_FAILED_MESSAGE = 'Validation failed';
export const INTERNAL_ERROR_MESSAGE = 'An unexpected error occurred';

/**
 * A rejected request body, query string or path params (the validator compiler in `app.ts`).
 * A subclass, so a `SchemaValidationError` thrown by `parse` on stored data (a corrupt row) stays
 * a 500, as it is a server fault and not the caller's input.
 */
export class RequestValidationError extends SchemaValidationError {
  constructor(fieldErrors: FieldErrors) {
    super(fieldErrors);
    this.name = 'RequestValidationError';
  }
}

/**
 * The `fieldErrors` of a request validation failure: those of a `RequestValidationError` (the
 * shared `validate`, see `app.ts`), or Ajv's issues for a schema Fastify compiled itself
 * (`error.validation`, keyed by `instancePath`). `undefined` for any other error.
 */
export function requestValidationFieldErrors(error: unknown): FieldErrors | undefined {
  if (error instanceof RequestValidationError) {
    return error.fieldErrors;
  }
  if (typeof error === 'object' && error !== null && 'validation' in error) {
    const { validation } = error;
    if (Array.isArray(validation) && validation.every(isPointerIssue)) {
      return toFieldErrors(validation);
    }
  }
  return undefined;
}

function isPointerIssue(value: unknown): value is ValidationIssue {
  return (
    typeof value === 'object' &&
    value !== null &&
    'instancePath' in value &&
    typeof value.instancePath === 'string'
  );
}

function httpStatusOf(error: unknown): number | undefined {
  if (typeof error === 'object' && error !== null && 'statusCode' in error) {
    const { statusCode } = error;
    return typeof statusCode === 'number' ? statusCode : undefined;
  }
  return undefined;
}

/**
 * Maps any thrown value to the API error envelope (SPEC section 6):
 *
 * - `AppError` from a service: its own code, message and `fieldErrors`.
 * - request validation (body, query, params) with the shared `validate`: 400 `VALIDATION_ERROR`,
 *   `fieldErrors` keyed by the request field (`amount`, `memberId`, `tierCodes.0`, `_form`).
 * - other Fastify client errors (malformed JSON, unsupported content type, body too large):
 *   400 `VALIDATION_ERROR`, or 404 `NOT_FOUND` for a 404.
 * - anything else: 500 `INTERNAL` with a generic message. The stack is logged, never sent.
 */
export function toErrorResponse(error: unknown): ErrorResponse {
  if (error instanceof AppError) {
    return {
      statusCode: error.statusCode,
      body: error.toBody(),
      headers: error.headers,
      unexpected: false,
    };
  }
  const fieldErrors = requestValidationFieldErrors(error);
  if (fieldErrors !== undefined) {
    return {
      statusCode: 400,
      body: createApiErrorBody(
        API_ERROR_CODES.VALIDATION_ERROR,
        VALIDATION_FAILED_MESSAGE,
        fieldErrors,
      ),
      unexpected: false,
    };
  }
  const status = httpStatusOf(error);
  if (status === 404) {
    return {
      statusCode: 404,
      body: createApiErrorBody(API_ERROR_CODES.NOT_FOUND, 'Not found'),
      unexpected: false,
    };
  }
  if (status !== undefined && status >= 400 && status < 500) {
    const message = error instanceof Error ? error.message : 'Bad request';
    return {
      statusCode: 400,
      body: createApiErrorBody(API_ERROR_CODES.VALIDATION_ERROR, message),
      unexpected: false,
    };
  }
  return {
    statusCode: 500,
    body: createApiErrorBody(API_ERROR_CODES.INTERNAL, INTERNAL_ERROR_MESSAGE),
    unexpected: true,
  };
}

/** Installs the global error handler and the JSON 404 handler for unknown API routes. */
export function registerErrorHandling(app: FastifyInstance): void {
  app.setErrorHandler((error, request, reply) => {
    const response = toErrorResponse(error);
    if (response.unexpected) {
      request.log.error({ err: error }, 'Unhandled error');
    }
    return reply
      .status(response.statusCode)
      .headers(response.headers ?? {})
      .send(response.body);
  });
}

export function notFoundBody(method: string, url: string): ApiErrorBody {
  return createApiErrorBody(API_ERROR_CODES.NOT_FOUND, `Route ${method} ${url} was not found`);
}
