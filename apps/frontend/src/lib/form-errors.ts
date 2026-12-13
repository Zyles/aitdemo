import type { FieldErrors } from '@aitdemo/shared';

export interface SplitFieldErrors<F extends string> {
  /** One joined message per known form field, in server order. */
  readonly fields: ReadonlyArray<readonly [F, string]>;
  /** Messages for unknown keys and the `_form` key, to show as a form-level error. */
  readonly other: readonly string[];
}

/**
 * Splits server `fieldErrors` into messages for known form fields and the rest, so the caller
 * can `setError` the first and show the second inline. Server keys that differ from the form's
 * field names are renamed through `aliases` (for example `earnRateMilli` -> `earnRate`).
 */
export function splitFieldErrors<F extends string>(
  fieldErrors: FieldErrors,
  formFields: readonly F[],
  aliases: Readonly<Partial<Record<string, F>>> = {},
): SplitFieldErrors<F> {
  const fields: Array<readonly [F, string]> = [];
  const other: string[] = [];
  for (const [key, messages] of Object.entries(fieldErrors)) {
    const message = messages.join(' ');
    const field = aliases[key] ?? formFields.find((candidate) => candidate === key);
    if (field === undefined) {
      other.push(message);
    } else {
      fields.push([field, message]);
    }
  }
  return { fields, other };
}
