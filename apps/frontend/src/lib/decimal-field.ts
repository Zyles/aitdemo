import { err, messages, ok, parseDecimalToMilli, type Result } from '@aitdemo/shared';

/**
 * A form field typed as a decimal string (`"1.5"`), converted to integer thousandths (`1500`)
 * with the shared `parseDecimalToMilli` (no floats). The error names the field. The range of
 * the milli value is checked afterwards by the request schema (for example the shared
 * `multiplierMilliSchema` or `earnRateMilliSchema`).
 */
export function parseDecimalField(label: string, input: string): Result<number, string> {
  const parsed = parseDecimalToMilli(input.trim());
  if (parsed.ok) {
    return ok(parsed.value);
  }
  if (parsed.error.code === 'EMPTY') {
    return err(messages.field.required(label));
  }
  if (parsed.error.code === 'TOO_LARGE') {
    return err(`${label} is too large`);
  }
  return err(`${label} must be a number such as 1.5 (at most 3 decimals)`);
}
