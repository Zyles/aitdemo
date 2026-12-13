import { screen, within } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';

/** The date picker trigger for the field labelled `label` (its name is "<label>: <value>"). */
export function datePickerTrigger(label: string, container: HTMLElement = document.body) {
  return within(container).getByRole('button', { name: new RegExp(`^${label}: `) });
}

/** The open calendar popover (a dialog named "Choose <label>"). */
export function calendarDialog(label: string): HTMLElement {
  return screen.getByRole('dialog', { name: `Choose ${label.toLowerCase()}` });
}

/** The day button for `value` (`YYYY-MM-DD`) inside an open calendar. */
export function dayButton(calendar: HTMLElement, value: string): HTMLButtonElement {
  const cell = calendar.querySelector(`[data-day="${value}"]`);
  const button = cell?.querySelector('button');
  if (button === null || button === undefined) {
    throw new Error(`No day button for ${value} in the open calendar`);
  }
  return button;
}

/**
 * Picks `value` with the mouse like a user: open the picker, choose the year and month in the
 * caption dropdowns, click the day.
 */
export async function pickDate(
  user: UserEvent,
  label: string,
  value: string,
  container: HTMLElement = document.body,
): Promise<void> {
  const [year, month] = value.split('-');
  await user.click(datePickerTrigger(label, container));
  const calendar = calendarDialog(label);
  const inCalendar = within(calendar);
  await user.selectOptions(inCalendar.getByRole('combobox', { name: 'Choose the Year' }), [
    String(Number(year)),
  ]);
  await user.selectOptions(inCalendar.getByRole('combobox', { name: 'Choose the Month' }), [
    String(Number(month) - 1),
  ]);
  await user.click(dayButton(calendar, value));
}
