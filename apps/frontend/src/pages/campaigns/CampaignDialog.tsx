import type { CampaignDto, TierDto } from '@aitdemo/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode, type Ref } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';
import { errorMessage, isApiError } from '@/api/client';
import { createCampaign, updateCampaign } from '@/api/endpoints';
import { invalidateConfigDependants, queryKeys, tiersQuery } from '@/api/queries';
import { DatePicker } from '@/components/date-picker';
import { InlineAlert } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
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
  useFormField,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { splitFieldErrors } from '@/lib/form-errors';
import { formResolver } from '@/lib/form-resolver';
import {
  CAMPAIGN_FIELD_ALIASES,
  CAMPAIGN_FORM_FIELDS,
  campaignFormDefaults,
  validateCampaignForm,
  type CampaignFormOutput,
  type CampaignFormValues,
} from '@/pages/campaigns/campaign-form-schema';

interface CampaignDialogProps {
  /** Edit this campaign; create a new one when omitted. */
  campaign?: CampaignDto;
  trigger: ReactNode;
}

export function CampaignDialog({ campaign, trigger }: CampaignDialogProps) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        {open ? (
          <CampaignForm
            {...(campaign === undefined ? {} : { campaign })}
            onDone={() => {
              setOpen(false);
            }}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

interface CampaignFormProps {
  campaign?: CampaignDto;
  onDone: () => void;
  /** Overrides the API call (used by tests to inspect the converted request). */
  save?: (request: CampaignFormOutput) => Promise<CampaignDto>;
}

/**
 * Campaign fields: name, start and end date (inclusive), multiplier typed as a decimal and sent
 * as milli, applicable tiers (always named explicitly, at least one: SPEC 17) and active.
 */
export function CampaignForm({ campaign, onDone, save }: CampaignFormProps) {
  const queryClient = useQueryClient();
  const tiers = useQuery(tiersQuery);
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<CampaignFormValues, unknown, CampaignFormOutput>({
    resolver: formResolver(validateCampaignForm),
    defaultValues: campaignFormDefaults(campaign),
  });
  // Each date picker disables the days the other one rules out (end before start).
  const [startDate, endDate] = useWatch({ control: form.control, name: ['startDate', 'endDate'] });

  const mutation = useMutation({
    mutationFn: (request: CampaignFormOutput) => {
      if (save !== undefined) return save(request);
      return campaign === undefined
        ? createCampaign(request)
        : updateCampaign(campaign.id, request);
    },
  });

  async function onSubmit(request: CampaignFormOutput) {
    setFormError(null);
    try {
      const saved = await mutation.mutateAsync(request);
      toast.success(
        campaign === undefined ? `Campaign ${saved.id} created` : `Campaign ${saved.id} saved`,
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.campaigns }),
        invalidateConfigDependants(queryClient),
      ]);
      onDone();
    } catch (error) {
      if (isApiError(error)) {
        const { fields, other } = splitFieldErrors(
          error.fieldErrors,
          CAMPAIGN_FORM_FIELDS,
          CAMPAIGN_FIELD_ALIASES,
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
          <DialogTitle>
            {campaign === undefined ? 'New campaign' : `Edit campaign ${campaign.id}`}
          </DialogTitle>
          <DialogDescription>
            Points are multiplied for matching transactions. Changes never rewrite past
            transactions.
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
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            control={form.control}
            name="startDate"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Start date</FormLabel>
                <FormControl>
                  <DatePicker
                    label="Start date"
                    ref={field.ref}
                    value={field.value}
                    max={endDate}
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
            control={form.control}
            name="endDate"
            render={({ field }) => (
              <FormItem>
                <FormLabel>End date</FormLabel>
                <FormControl>
                  <DatePicker
                    label="End date"
                    ref={field.ref}
                    value={field.value}
                    min={startDate}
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
        </div>
        <FormField
          control={form.control}
          name="multiplier"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Multiplier</FormLabel>
              <FormControl>
                <Input inputMode="decimal" autoComplete="off" placeholder="2" {...field} />
              </FormControl>
              <FormDescription>For example 2 for double points or 1.5. At least 1.</FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="tierCodes"
          render={({ field }) => (
            <FormItem>
              <TierCheckboxGroup
                ref={field.ref}
                tiers={tiers.data}
                loading={tiers.isPending}
                value={field.value}
                onChange={field.onChange}
              />
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="active"
          render={({ field }) => (
            <FormItem className="flex items-center gap-3">
              <FormControl>
                <Switch checked={field.value} onCheckedChange={field.onChange} />
              </FormControl>
              <FormLabel className="font-normal">Active</FormLabel>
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
            {campaign === undefined ? 'Create campaign' : 'Save changes'}
          </Button>
        </DialogFooter>
      </form>
    </Form>
  );
}

interface TierCheckboxGroupProps {
  ref: Ref<HTMLFieldSetElement>;
  tiers: readonly TierDto[] | undefined;
  loading: boolean;
  value: readonly string[];
  onChange: (tierCodes: string[]) => void;
}

/**
 * "Applicable tiers": one checkbox per tier plus "Select all tiers" (an explicit choice that
 * stores every tier code). Nothing means "every tier" (SPEC 17): with none ticked the form shows
 * "Select at least one tier" under the group, marks the boxes invalid and focuses the group
 * (react-hook-form focuses the field's `ref`, the fieldset).
 */
function TierCheckboxGroup({ ref, tiers, loading, value, onChange }: TierCheckboxGroupProps) {
  const { error, formMessageId } = useFormField();
  const invalid = error !== undefined;
  const tierList = tiers ?? [];
  const allTicked = tierList.length > 0 && tierList.every((tier) => value.includes(tier.code));
  return (
    <fieldset
      ref={ref}
      tabIndex={-1}
      className="grid gap-2 rounded-md"
      aria-describedby={invalid ? formMessageId : undefined}
    >
      <legend className="mb-2 text-sm font-medium">Applicable tiers</legend>
      <div className="flex flex-wrap items-center gap-4">
        {tierList.map((tier) => {
          const checkboxId = `campaign-tier-${tier.code}`;
          return (
            <div key={tier.code} className="flex items-center gap-2">
              <Checkbox
                id={checkboxId}
                checked={value.includes(tier.code)}
                aria-invalid={invalid}
                onCheckedChange={(next) => {
                  onChange(
                    next === true
                      ? [...value, tier.code]
                      : value.filter((code) => code !== tier.code),
                  );
                }}
              />
              <Label htmlFor={checkboxId} className="font-normal">
                {tier.name}
              </Label>
            </div>
          );
        })}
        {loading ? <span className="text-sm text-muted-foreground">Loading tiers…</span> : null}
        {tierList.length > 0 ? (
          <Button
            type="button"
            variant="link"
            size="sm"
            className="h-auto px-0"
            disabled={allTicked}
            onClick={() => {
              onChange(tierList.map((tier) => tier.code));
            }}
          >
            Select all tiers
          </Button>
        ) : null}
      </div>
    </fieldset>
  );
}
