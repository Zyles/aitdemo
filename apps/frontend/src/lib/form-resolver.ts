import { err, FORM_ERROR_KEY, ok, type FieldErrors, type Result } from '@aitdemo/shared';
import {
  get,
  set,
  type FieldErrors as FormErrors,
  type FieldValues,
  type Resolver,
} from 'react-hook-form';

/**
 * Checks the values of one form: the request to send (`ok`), or `fieldErrors` keyed by the
 * form's field names. Built on the shared `validate`, so every message is the shared one.
 */
export type FormValidator<Values extends FieldValues, Output> = (
  values: Values,
) => Result<Output, FieldErrors>;

/** Server or schema field names that differ from the form's (`multiplierMilli` -> `multiplier`). */
export type FieldAliases = Readonly<Partial<Record<string, string>>>;

/**
 * The react-hook-form resolver of a form (SPEC 21: forms use the shared `validate`, no schema
 * library in the frontend). On success the form's `onSubmit` receives the validated request; on
 * failure each field gets its first message, so react-hook-form shows it under the field and
 * focuses the first invalid field (in field order) on submit.
 */
export function formResolver<Values extends FieldValues, Output>(
  validator: FormValidator<Values, Output>,
): Resolver<Values, unknown, Output> {
  return (values) => {
    const result = validator(values);
    if (result.ok) {
      return { values: result.value, errors: {} };
    }
    const errors: FormErrors<Values> = {};
    for (const [key, messages] of Object.entries(result.error)) {
      const [message] = messages;
      // A nested key (`tierCodes.0`) is shown on its list field; `_form` on the form root.
      const field = key === FORM_ERROR_KEY ? 'root' : (key.split('.')[0] ?? key);
      if (message !== undefined && get(errors, field) === undefined) {
        set(errors, field, { type: 'validate', message });
      }
    }
    return { values: {}, errors };
  };
}

/**
 * Combines the result of `validate` on the request schema with the form's own pre-checks
 * ("Date is required", "Code is required", a decimal that does not parse). Request keys are
 * renamed through `aliases`; a pre-check replaces every message of its field, as a failed first
 * step stops the checks after it.
 */
export function withFormChecks<Output>(
  result: Result<Output, FieldErrors>,
  preChecks: FieldErrors,
  aliases: FieldAliases = {},
): Result<Output, FieldErrors> {
  if (result.ok && Object.keys(preChecks).length === 0) {
    return ok(result.value);
  }
  const errors: FieldErrors = {};
  for (const [key, messages] of Object.entries(result.ok ? {} : result.error)) {
    const field = aliases[key] ?? key;
    errors[field] = [...(errors[field] ?? []), ...messages];
  }
  return err({ ...errors, ...preChecks });
}

/** `{ [field]: [message] }` when `failed`, else nothing: one pre-check of `withFormChecks`. */
export function preCheck(field: string, failed: boolean, message: string): FieldErrors {
  return failed ? { [field]: [message] } : {};
}
