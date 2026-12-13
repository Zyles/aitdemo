import * as React from 'react';
import { CalendarIcon } from 'lucide-react';
import type { Matcher } from 'react-day-picker';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { dateFromDateString, dateStringFromDate } from '@/lib/date-string';
import { cn } from '@/lib/utils';

/** Years offered by the month/year dropdown (widened to include an out-of-range value). */
export const DATE_PICKER_FIRST_YEAR = 2020;
export const DATE_PICKER_LAST_YEAR = 2035;

export const DATE_PICKER_PLACEHOLDER = 'Pick a date';

interface DatePickerProps extends Omit<
  React.ComponentProps<'button'>,
  'value' | 'defaultValue' | 'onChange' | 'onBlur' | 'children'
> {
  /** The picked day as `YYYY-MM-DD`; null, '' or an invalid string mean "no date". */
  value: string | null;
  onChange: (value: string | null) => void;
  /** The field's visible label. Names the trigger (with the value) and the calendar dialog. */
  label: string;
  /**
   * Called when the calendar closes. Wire react-hook-form's `field.onBlur` here, so the field
   * counts as touched once the user is done picking (not when focus moves into the calendar).
   */
  onBlur?: () => void;
  /** Earliest pickable day (`YYYY-MM-DD`); earlier days are disabled. */
  min?: string | undefined;
  /** Latest pickable day (`YYYY-MM-DD`); later days are disabled. */
  max?: string | undefined;
}

/**
 * shadcn date picker: a button showing the date (`2026-03-01`) that opens a Popover with the
 * Calendar. The value is a `YYYY-MM-DD` string at this boundary; `Date` objects only exist inside
 * (via src/lib/date-string.ts). Monday week start, month/year dropdowns, today highlighted.
 *
 * Keyboard: Enter / Space opens, focus goes to the selected day (or today), arrows / Page Up /
 * Page Down / Home / End move, Enter picks and closes, Escape closes; focus returns to the
 * trigger. Extra button props (id, aria-invalid, aria-describedby from FormControl) go on the
 * trigger.
 */
export function DatePicker({
  value,
  onChange,
  label,
  onBlur,
  min,
  max,
  className,
  disabled,
  ...triggerProps
}: DatePickerProps) {
  const [open, setOpen] = React.useState(false);
  const contentRef = React.useRef<HTMLDivElement>(null);
  const selected = dateFromDateString(value);
  const minDate = dateFromDateString(min);
  const maxDate = dateFromDateString(max);
  const text = selected === null ? null : dateStringFromDate(selected);

  const disabledDays: Matcher[] = [];
  if (minDate !== null) disabledDays.push({ before: minDate });
  if (maxDate !== null) disabledDays.push({ after: maxDate });

  // Month shown on open: the value, else the nearest limit, else (default) the current month.
  const openMonth = selected ?? minDate ?? maxDate;
  const shownYear = openMonth?.getFullYear();
  const firstYear = Math.min(DATE_PICKER_FIRST_YEAR, shownYear ?? DATE_PICKER_FIRST_YEAR);
  const lastYear = Math.max(DATE_PICKER_LAST_YEAR, shownYear ?? DATE_PICKER_LAST_YEAR);

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (!next) onBlur?.();
  }

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          disabled={disabled}
          aria-label={`${label}: ${text ?? DATE_PICKER_PLACEHOLDER}`}
          className={cn(
            'h-9 w-full justify-start gap-2 px-3 font-normal tabular-nums aria-invalid:border-destructive',
            text === null && 'text-muted-foreground',
            className,
          )}
          {...triggerProps}
        >
          <CalendarIcon aria-hidden="true" className="text-muted-foreground" />
          <span>{text ?? DATE_PICKER_PLACEHOLDER}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent
        ref={contentRef}
        aria-label={`Choose ${label.toLowerCase()}`}
        align="start"
        className="w-auto p-0"
        onOpenAutoFocus={(event) => {
          // Move focus to the calendar's focus target (the selected day, else today, else the
          // first enabled day: the one day button with tabindex 0) instead of the first
          // dropdown. Done here, not with DayPicker's `autoFocus`, because this runs after the
          // popover's focus scope is active: inside a Dialog, an earlier focus would be pulled
          // back to the trigger by the dialog's focus trap.
          const day = contentRef.current?.querySelector<HTMLButtonElement>(
            '[data-day] button[tabindex="0"]',
          );
          if (day !== null && day !== undefined) {
            event.preventDefault();
            day.focus();
          }
        }}
      >
        <Calendar
          mode="single"
          required
          selected={selected ?? undefined}
          {...(openMonth === null ? {} : { defaultMonth: openMonth })}
          onSelect={(date) => {
            onChange(dateStringFromDate(date));
            handleOpenChange(false);
          }}
          disabled={disabledDays}
          weekStartsOn={1}
          captionLayout="dropdown"
          startMonth={new Date(firstYear, 0, 1)}
          endMonth={new Date(lastYear, 11, 1)}
        />
      </PopoverContent>
    </Popover>
  );
}
