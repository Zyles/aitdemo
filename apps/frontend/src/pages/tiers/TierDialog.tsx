import { API_ERROR_CODES, type TierDto } from '@aitdemo/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { PencilIcon, PlusIcon } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { errorMessage, isApiError, type ApiError } from '@/api/client';
import { createTier, updateTier } from '@/api/endpoints';
import { invalidateTierDependants } from '@/api/queries';
import { InlineAlert } from '@/components/states';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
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
import {
  NEW_TIER_FORM_DEFAULTS,
  NEW_TIER_FORM_FIELDS,
  TIER_FIELD_ALIASES,
  TIER_FORM_FIELDS,
  tierFormDefaults,
  type NewTierFormOutput,
  type NewTierFormValues,
  type TierFormOutput,
  type TierFormValues,
  validateNewTierForm,
  validateTierForm,
} from '@/pages/tiers/tier-form-schema';

export function TierDialog({ tier }: { tier: TierDto }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Edit tier ${tier.name}`}
          title={`Edit tier ${tier.name}`}
        >
          <PencilIcon />
        </Button>
      </DialogTrigger>
      <DialogContent>
        {open ? (
          <TierForm
            tier={tier}
            onDone={() => {
              setOpen(false);
            }}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

export function TierForm({ tier, onDone }: { tier: TierDto; onDone: () => void }) {
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<TierFormValues, unknown, TierFormOutput>({
    resolver: formResolver(validateTierForm),
    defaultValues: tierFormDefaults(tier),
  });
  const mutation = useMutation({
    mutationFn: (request: TierFormOutput) => updateTier(tier.code, request),
  });

  async function onSubmit(request: TierFormOutput) {
    setFormError(null);
    try {
      const saved = await mutation.mutateAsync(request);
      toast.success(`Tier ${saved.name} saved`);
      await invalidateTierDependants(queryClient);
      onDone();
    } catch (error) {
      if (isApiError(error)) {
        const { fields, other } = splitFieldErrors(
          error.fieldErrors,
          TIER_FORM_FIELDS,
          TIER_FIELD_ALIASES,
        );
        for (const [field, message] of fields) {
          form.setError(field, { type: 'server', message });
        }
        if (fields.length > 0 && other.length === 0) {
          return;
        }
        setFormError(other.length > 0 ? other.join(' ') : error.message);
        return;
      }
      setFormError(errorMessage(error));
    }
  }

  return (
    <Form {...form}>
      <form
        noValidate
        onSubmit={(event) => {
          void form.handleSubmit(onSubmit)(event);
        }}
        className="grid gap-4"
      >
        <DialogHeader>
          <DialogTitle>Edit tier {tier.code}</DialogTitle>
          <DialogDescription>
            New rates apply to transactions registered from now on. Past transactions keep the rate
            they were calculated with.
          </DialogDescription>
        </DialogHeader>
        <FormField
          control={form.control}
          name="name"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Name</FormLabel>
              <FormControl>
                <Input autoComplete="off" {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="earnRate"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Earn rate (points per SEK)</FormLabel>
              <FormControl>
                <Input inputMode="decimal" autoComplete="off" {...field} />
              </FormControl>
              <FormDescription>For example 1 or 1.5. At most 3 decimals.</FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />
        {formError === null ? null : <InlineAlert>{formError}</InlineAlert>}
        <DialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="outline">
              Cancel
            </Button>
          </DialogClose>
          <Button type="submit" disabled={form.formState.isSubmitting}>
            Save changes
          </Button>
        </DialogFooter>
      </form>
    </Form>
  );
}

/** "New tier" button and dialog on the Tiers page (ADMIN, SPEC 20.4). */
export function NewTierDialog() {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <PlusIcon aria-hidden="true" />
          New tier
        </Button>
      </DialogTrigger>
      <DialogContent>
        {open ? (
          <NewTierForm
            onDone={() => {
              setOpen(false);
            }}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

/** A 409 that names the code (`Tier PLATINUM already exists`) belongs on the Code field. */
function isDuplicateCodeError(error: unknown): error is ApiError {
  return (
    isApiError(error) &&
    error.code === API_ERROR_CODES.CONFLICT &&
    /already exists/i.test(error.message)
  );
}

export function NewTierForm({ onDone }: { onDone: () => void }) {
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<NewTierFormValues, unknown, NewTierFormOutput>({
    resolver: formResolver(validateNewTierForm),
    defaultValues: NEW_TIER_FORM_DEFAULTS,
  });
  const mutation = useMutation({ mutationFn: createTier });

  async function onSubmit(request: NewTierFormOutput) {
    setFormError(null);
    try {
      const created = await mutation.mutateAsync(request);
      toast.success(`Tier ${created.code} created`);
      // The new tier is selectable for members and campaigns and shows on the dashboard.
      await invalidateTierDependants(queryClient);
      onDone();
    } catch (error) {
      if (isDuplicateCodeError(error)) {
        form.setError('code', { type: 'server', message: error.message }, { shouldFocus: true });
        return;
      }
      if (isApiError(error)) {
        const { fields, other } = splitFieldErrors(
          error.fieldErrors,
          NEW_TIER_FORM_FIELDS,
          TIER_FIELD_ALIASES,
        );
        for (const [field, message] of fields) {
          form.setError(field, { type: 'server', message });
        }
        if (fields.length > 0 && other.length === 0) {
          return;
        }
        setFormError(other.length > 0 ? other.join(' ') : error.message);
        return;
      }
      setFormError(errorMessage(error));
    }
  }

  return (
    <Form {...form}>
      <form
        noValidate
        onSubmit={(event) => {
          void form.handleSubmit(onSubmit)(event);
        }}
        className="grid gap-4"
      >
        <DialogHeader>
          <DialogTitle>New tier</DialogTitle>
          <DialogDescription>
            The new tier is placed after the existing ones and can be picked for members and
            campaigns straight away.
          </DialogDescription>
        </DialogHeader>
        <FormField
          control={form.control}
          name="code"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Code</FormLabel>
              <FormControl>
                <Input
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}

                  className="font-mono"
                  {...field}
                  onChange={(event) => {
                    field.onChange(event.target.value.toUpperCase());
                  }}
                />
              </FormControl>
              <FormDescription>
                Upper case letters, digits and _. It cannot be changed later.
              </FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="name"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Name</FormLabel>
              <FormControl>
                <Input autoComplete="off" {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="earnRate"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Earn rate (points per SEK)</FormLabel>
              <FormControl>
                <Input inputMode="decimal" autoComplete="off" {...field} />
              </FormControl>
              <FormDescription>For example 2 or 1.25. At most 3 decimals.</FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />
        {formError === null ? null : <InlineAlert>{formError}</InlineAlert>}
        <DialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="outline">
              Cancel
            </Button>
          </DialogClose>
          <Button type="submit" disabled={form.formState.isSubmitting}>
            Create tier
          </Button>
        </DialogFooter>
      </form>
    </Form>
  );
}
