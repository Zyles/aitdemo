import {
  API_BASE_PATH,
  API_ERROR_CODES,
  CSRF_HEADER_NAME,
  CSRF_HEADER_VALUE,
  isApiErrorBody,
  safeParse,
  type ApiErrorCode,
  type FieldErrors,
} from '@aitdemo/shared';

/**
 * Error thrown by every API call. It carries the SPEC error envelope (`code`, `message`,
 * `fieldErrors`) plus the HTTP status. `status` is 0 when the server could not be reached.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode;
  readonly fieldErrors: FieldErrors;

  constructor(options: {
    status: number;
    code: ApiErrorCode;
    message: string;
    fieldErrors?: FieldErrors | undefined;
    cause?: unknown;
  }) {
    super(options.message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'ApiError';
    this.status = options.status;
    this.code = options.code;
    this.fieldErrors = options.fieldErrors ?? {};
  }
}

export function isApiError(value: unknown): value is ApiError {
  return value instanceof ApiError;
}

/** A user-facing message for any error thrown while talking to the API. */
export function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message !== '') {
    return error.message;
  }
  return 'Something went wrong. Please try again.';
}

type HttpMethod = 'GET' | 'POST' | 'PATCH' | 'DELETE';

export interface RequestOptions {
  method?: HttpMethod;
  body?: unknown;
  query?: Readonly<Record<string, string | undefined>>;
  signal?: AbortSignal | undefined;
  /**
   * Do not report a 401 to the unauthorized handler. Used by `/auth/login` (a wrong password is
   * a 401 that must stay on the form) and `/auth/me` (401 there just means "signed out").
   */
  ignoreUnauthorized?: boolean;
}

let unauthorizedHandler: (() => void) | null = null;

/**
 * Registers what happens when any API call answers 401 (the session expired or was revoked):
 * the AuthProvider clears the session, which sends the user to /login. Pass null to remove it.
 */
export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

/**
 * Builds an absolute URL under `/api/v1` on the page's own origin. Absolute, because fetch
 * outside a browser (tests) has no base URL to resolve a relative path against.
 */
export function apiUrl(path: string, query?: RequestOptions['query']): URL {
  const url = new URL(`${API_BASE_PATH}${path}`, window.location.origin);
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== '') {
      url.searchParams.set(key, value);
    }
  }
  return url;
}

async function readJson(response: Response): Promise<unknown> {
  const text = await response.text();
  if (text === '') {
    return undefined;
  }
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed;
  } catch {
    return undefined;
  }
}

function fallbackCode(status: number): ApiErrorCode {
  if (status === 400) return API_ERROR_CODES.VALIDATION_ERROR;
  if (status === 401) return API_ERROR_CODES.UNAUTHENTICATED;
  if (status === 403) return API_ERROR_CODES.FORBIDDEN;
  if (status === 404) return API_ERROR_CODES.NOT_FOUND;
  if (status === 409) return API_ERROR_CODES.CONFLICT;
  return API_ERROR_CODES.INTERNAL;
}

/** Converts a non-2xx response into an ApiError, using the error envelope when present. */
export async function toApiError(response: Response): Promise<ApiError> {
  const body = await readJson(response);
  if (isApiErrorBody(body)) {
    return new ApiError({
      status: response.status,
      code: body.error.code,
      message: body.error.message,
      fieldErrors: body.error.fieldErrors,
    });
  }
  return new ApiError({
    status: response.status,
    code: fallbackCode(response.status),
    message: `The server answered with status ${String(response.status)}.`,
  });
}

async function send(path: string, options: RequestOptions): Promise<Response> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  const method = options.method ?? 'GET';
  const init: RequestInit = { method, headers, credentials: 'same-origin' };
  if (method !== 'GET') {
    // CSRF guard (SPEC 12): every state-changing request carries this header, which a
    // cross-site form cannot set. Login and logout included.
    headers[CSRF_HEADER_NAME] = CSRF_HEADER_VALUE;
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(options.body);
  }
  if (options.signal !== undefined) {
    init.signal = options.signal;
  }
  let response: Response;
  try {
    response = await fetch(apiUrl(path, options.query), init);
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw error;
    }
    throw new ApiError({
      status: 0,
      code: API_ERROR_CODES.INTERNAL,
      message: 'Could not reach the server.',
      cause: error,
    });
  }
  if (!response.ok) {
    const error = await toApiError(response);
    if (response.status === 401 && options.ignoreUnauthorized !== true) {
      unauthorizedHandler?.();
    }
    throw error;
  }
  return response;
}

/**
 * A shared response schema: the schema type the shared `validate` takes, named without
 * importing a schema library (SPEC 21: the frontend reaches validation only through
 * `@aitdemo/shared`).
 */
export type ResponseSchema = Parameters<typeof safeParse>[0];

/**
 * Sends a request and validates the JSON response with `schema` (a shared schema), returning
 * the validated body typed by the schema (properties the schema does not list are dropped).
 */
export async function requestJson<S extends ResponseSchema>(
  path: string,
  schema: S,
  options: RequestOptions = {},
) {
  const { data } = await requestJsonWithResponse(path, schema, options);
  return data;
}

/**
 * Like `requestJson`, but also returns the HTTP response, for callers that read the status or a
 * header (the idempotent `POST /transactions` tells a replay by `Idempotent-Replayed`).
 */
export async function requestJsonWithResponse<S extends ResponseSchema>(
  path: string,
  schema: S,
  options: RequestOptions = {},
) {
  const response = await send(path, options);
  const body = await readJson(response);
  const parsed = safeParse(schema, body);
  if (!parsed.success) {
    throw new ApiError({
      status: response.status,
      code: API_ERROR_CODES.INTERNAL,
      message: 'The server sent a response in an unexpected format.',
      cause: parsed.error,
    });
  }
  return { data: parsed.data, response };
}

/** Sends a request whose successful response has no body we need (for example DELETE 204). */
export async function requestVoid(path: string, options: RequestOptions = {}): Promise<void> {
  await send(path, options);
}
