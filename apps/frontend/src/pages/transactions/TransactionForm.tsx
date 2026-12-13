import { API_ERROR_CODES, formatPoints, formatSek } from '@aitdemo/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';
import { errorMessage, isApiError } from '@/api/client';
import { createTransaction } from '@/api/endpoints';
import { membersQuery, queryKeys } from '@/api/queries';
import { DatePicker } from '@/components/date-picker';
import { MemberCombobox } from '@/components/member-combobox';
import { InlineAlert } from '@/components/states';
import { Button } from '@/components/ui/button';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { splitFieldErrors } from '@/lib/form-errors';
import { formResolver } from '@/lib/form-resolver';
import { PointsPreview } from '@/pages/transactions/PointsPreview';
import {
  EMPTY_TRANSACTION_FORM,
  TRANSACTION_FORM_FIELDS,
  validateTransactionForm,
  type TransactionFormValues,
} from '@/pages/transactions/transaction-form-schema';

/**
 * Register a transaction: member, the shop's transaction ID (typed, never prefilled), date and
 * amount, with a live points preview. The ID is the idempotency key (SPEC 22): registering it
 * again with the same details answers with the first transaction and adds no points, and the form
 * says so. On success (new or replayed) the list refreshes and the form resets; an ID that was
 * used for a different transaction keeps the form data and marks the ID field.
 */
export function TransactionForm({ previewDebounceMs }: { previewDebounceMs?: number }) {
  const queryClient = useQueryClient();
  const members = useQuery(membersQuery);
  const [formError, setFormError] = useState<string | null>(null);
  /** One request at a time, even for two clicks in the same instant. */
  const submitting = useRef(false);

  const form = useForm<TransactionFormValues>({
    resolver: formResolver(validateTransactionForm),
    defaultValues: EMPTY_TRANSACTION_FORM,
    mode: 'onTouched',
  });
  const { control, reset, setError, setFocus } = form;

  const [memberId, transactionDate, amount] = useWatch({
    control,
    name: ['memberId', 'transactionDate', 'amount'],
  });

  const mutation = useMutation({ mutationFn: createTransaction });

  async function onSubmit(values: TransactionFormValues) {
    if (submitting.current) {
      return;
    }
    submitting.current = true;
    setFormError(null);
    try {
      const { transaction, replayed } = await mutation.mutateAsync(values);
      if (replayed) {
        toast.success(
          `Transaction ${transaction.id} was already registered. No points were added.`,
        );
      } else {
        toast.success(`Transaction ${transaction.id} registered`, {
          description: `${transaction.memberId} earned ${formatPoints(transaction.points)} points on ${formatSek(transaction.amountMinor)}.`,
        });
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.transactionLists }),
        queryClient.invalidateQueries({ queryKey: queryKeys.dashboard }),
      ]);
      reset(EMPTY_TRANSACTION_FORM);
    } catch (error) {
      handleSubmitError(error);
    } finally {
      submitting.current = false;
    }
  }

  function handleSubmitError(error: unknown) {
    if (isApiError(error) && error.code === API_ERROR_CODES.TRANSACTION_ID_REUSED) {
      setError('id', { type: 'server', message: error.message }, { shouldFocus: true });
      return;
    }
    if (isApiError(error) && Object.keys(error.fieldErrors).length > 0) {
      const { fields, other } = splitFieldErrors(error.fieldErrors, TRANSACTION_FORM_FIELDS);
      for (const [field, message] of fields) {
        setError(field, { type: 'server', message });
      }
      const first = fields[0];
      if (first !== undefined) {
        setFocus(first[0]);
      }
      setFormError(other.length > 0 ? other.join(' ') : null);
      return;
    }
    setFormError(errorMessage(error));
  }

  const memberItems = members.data ?? [];

  return (
    <Form {...form}>
      <form
        noValidate
        aria-label="Register transaction"
        onSubmit={(event) => {
          void form.handleSubmit(onSubmit)(event);
        }}
        className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_17rem]"
      >
        <div className="grid content-start gap-4 sm:grid-cols-2">
          <FormField
            control={control}
            name="memberId"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Member</FormLabel>
                <FormControl>
                  <MemberCombobox
                    label="Member"
                    ref={field.ref}
                    members={memberItems}
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    disabled={members.isPending || members.isError}
                    placeholder={
                      members.isPending
                        ? 'Loading members…'
                        : members.isError
                          ? 'Could not load members'
                          : 'Select a member'
                    }
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={control}
            name="id"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Transaction ID</FormLabel>
                <FormControl>
                  <Input autoComplete="off" spellCheck={false} {...field} />
                </FormControl>
                <FormDescription>
                  The shop’s own ID for this purchase. Registering the same ID again does not award
                  points twice.
                </FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={control}
            name="transactionDate"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Date</FormLabel>
                <FormControl>
                  <DatePicker
                    label="Date"
                    ref={field.ref}
                    value={field.value}
                    onChange={(next) => {
                      field.onChange(next ?? '');
                    }}
                    onBlur={field.onBlur}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={control}
            name="amount"
            render={({ field }) => (
              <FormItem>
                <FormLabel>
                  Amount<span className="sr-only"> (SEK)</span>
                </FormLabel>
                {/* SPEC 13.4: currency after the amount, a fixed "SEK" suffix inside the field. */}
                <div className="relative">
                  <FormControl>
                    <Input inputMode="decimal" autoComplete="off" className="pr-12" {...field} />
                  </FormControl>
                  <span
                    aria-hidden="true"
                    data-testid="amount-suffix"
                    className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted-foreground"
                  >
                    SEK
                  </span>
                </div>
                <FormDescription>Positive, at most 2 decimals.</FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
          <div className="flex flex-col gap-3 sm:col-span-2">
            {formError === null ? null : <InlineAlert>{formError}</InlineAlert>}
            <div>
              <Button type="submit" disabled={form.formState.isSubmitting}>
                {form.formState.isSubmitting ? 'Registering…' : 'Register transaction'}
              </Button>
            </div>
          </div>
        </div>
        <PointsPreview
          memberId={memberId}
          transactionDate={transactionDate}
          amount={amount}
          {...(previewDebounceMs === undefined ? {} : { debounceMs: previewDebounceMs })}
        />
      </form>
    </Form>
  );
}
