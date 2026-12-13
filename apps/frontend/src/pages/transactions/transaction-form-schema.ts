import {
  createTransactionRequestSchema,
  messages,
  validate,
  type CreateTransactionRequest,
  type FieldErrors,
  type Result,
} from '@aitdemo/shared';
import { preCheck, withFormChecks } from '@/lib/form-resolver';

/** The register form holds exactly a `CreateTransactionRequest` (every field a string). */
export type TransactionFormValues = CreateTransactionRequest;

/**
 * Register form validation: the shared `createTransactionRequestSchema` (ID, member, date,
 * amount string validated with `parseSekToMinor`), with one UI tweak: an empty date says
 * "Date is required" instead of the format message.
 */
export function validateTransactionForm(
  values: TransactionFormValues,
): Result<CreateTransactionRequest, FieldErrors> {
  return withFormChecks(
    validate(createTransactionRequestSchema, values),
    preCheck('transactionDate', values.transactionDate === '', messages.field.required('Date')),
  );
}

export const TRANSACTION_FORM_FIELDS = ['id', 'memberId', 'transactionDate', 'amount'] as const;

export const EMPTY_TRANSACTION_FORM: TransactionFormValues = {
  id: '',
  memberId: '',
  transactionDate: '',
  amount: '',
};
