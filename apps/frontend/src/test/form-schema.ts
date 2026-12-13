import type { FieldValues } from 'react-hook-form';
import type { FormValidator } from '@/lib/form-resolver';

/** The validated request of a form, or a thrown error naming the field errors. For tests. */
export function parse<Values extends FieldValues, Output>(
  validator: FormValidator<Values, Output>,
  values: Values,
): Output {
  const result = validator(values);
  if (!result.ok) {
    throw new Error(`Expected valid form values, got ${JSON.stringify(result.error)}`);
  }
  return result.value;
}

/** Every message of a rejected form, field by field (empty when the values are valid). */
export function formErrors<Values extends FieldValues, Output>(
  validator: FormValidator<Values, Output>,
  values: Values,
): string[] {
  const result = validator(values);
  return result.ok ? [] : Object.values(result.error).flat();
}
