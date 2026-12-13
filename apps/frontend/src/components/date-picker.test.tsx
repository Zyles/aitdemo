import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { DatePicker } from '@/components/date-picker';
import { dateStringFromDate } from '@/lib/date-string';
import { calendarDialog, datePickerTrigger, dayButton, pickDate } from '@/test/date-picker';

type OnChange = (value: string | null) => void;

function Harness({
  initial,
  onChange,
  min,
  max,
}: {
  initial: string | null;
  onChange: OnChange;
  min?: string;
  max?: string;
}) {
  const [value, setValue] = useState(initial);
  return (
    <DatePicker
      label="Date"
      value={value}
      min={min}
      max={max}
      onChange={(next) => {
        setValue(next);
        onChange(next);
      }}
    />
  );
}

function setup(props: { initial: string | null; min?: string; max?: string }) {
  const onChange = vi.fn<OnChange>();
  const user = userEvent.setup();
  render(<Harness {...props} onChange={onChange} />);
  return { user, onChange };
}

function focusedDay(): string | null {
  return document.activeElement?.closest('[data-day]')?.getAttribute('data-day') ?? null;
}

// Far east of UTC: a picker that went through toISOString() would report the previous day.
const originalTz = process.env['TZ'];
beforeAll(() => {
  process.env['TZ'] = 'Pacific/Auckland';
});
afterAll(() => {
  if (originalTz === undefined) {
    delete process.env['TZ'];
  } else {
    process.env['TZ'] = originalTz;
  }
});

describe('DatePicker', () => {
  it('shows the ISO value on a labelled trigger that opens a calendar dialog', async () => {
    const { user } = setup({ initial: '2026-03-01' });
    const trigger = datePickerTrigger('Date');
    expect(trigger.textContent).toBe('2026-03-01');
    expect(trigger.getAttribute('aria-label')).toBe('Date: 2026-03-01');
    expect(trigger.getAttribute('aria-haspopup')).toBe('dialog');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');

    await user.click(trigger);
    const calendar = calendarDialog('Date');
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(within(calendar).getByRole('grid', { name: 'March 2026' })).toBeTruthy();
    // Week starts on Monday (the weekday header row is aria-hidden, so query the cells).
    expect(calendar.querySelector('thead th')?.getAttribute('aria-label')).toBe('Monday');
    expect(dayButton(calendar, '2026-03-01').getAttribute('aria-label')).toMatch(/, selected$/);
    await waitFor(() => {
      expect(focusedDay()).toBe('2026-03-01');
    });
  });

  it('shows the placeholder when empty and opens on the current month with today marked', async () => {
    const { user } = setup({ initial: null });
    const trigger = datePickerTrigger('Date');
    expect(trigger.textContent).toBe('Pick a date');
    expect(trigger.getAttribute('aria-label')).toBe('Date: Pick a date');

    await user.click(trigger);
    const today = dateStringFromDate(new Date());
    const cell = calendarDialog('Date').querySelector(`[data-day="${today}"]`);
    expect(cell?.getAttribute('data-today')).toBe('true');
    expect(dayButton(calendarDialog('Date'), today).getAttribute('data-today')).toBe('true');
  });

  it('picks a day with the mouse and reports the exact YYYY-MM-DD string', async () => {
    const { user, onChange } = setup({ initial: '2026-03-01' });
    await user.click(datePickerTrigger('Date'));
    await user.click(dayButton(calendarDialog('Date'), '2026-03-31'));

    expect(onChange).toHaveBeenCalledExactlyOnceWith('2026-03-31');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(datePickerTrigger('Date').textContent).toBe('2026-03-31');
    await waitFor(() => {
      expect(document.activeElement).toBe(datePickerTrigger('Date'));
    });
  });

  it('moves to another month and year with the caption dropdowns', async () => {
    const { user, onChange } = setup({ initial: '2026-03-01' });
    await pickDate(user, 'Date', '2028-02-29');
    expect(onChange).toHaveBeenCalledExactlyOnceWith('2028-02-29');

    await user.click(datePickerTrigger('Date'));
    const calendar = within(calendarDialog('Date'));
    expect(calendar.getByRole('grid', { name: 'February 2028' })).toBeTruthy();
    const years = calendar.getByRole('combobox', { name: 'Choose the Year' });
    const yearOptions = within(years).getAllByRole('option');
    expect([yearOptions[0]?.textContent, yearOptions.at(-1)?.textContent]).toEqual([
      '2020',
      '2035',
    ]);
  });

  it('can be used with the keyboard only', async () => {
    const { user, onChange } = setup({ initial: '2026-03-01' });
    await user.tab();
    expect(document.activeElement).toBe(datePickerTrigger('Date'));
    await user.keyboard('{Enter}');
    await waitFor(() => {
      expect(focusedDay()).toBe('2026-03-01');
    });

    await user.keyboard('{ArrowRight}');
    expect(focusedDay()).toBe('2026-03-02');
    await user.keyboard('{ArrowDown}');
    expect(focusedDay()).toBe('2026-03-09');
    await user.keyboard('{PageDown}');
    expect(focusedDay()).toBe('2026-04-09');
    // Home / End go to the start / end of the week: Monday 6 and Sunday 12 April.
    await user.keyboard('{Home}');
    expect(focusedDay()).toBe('2026-04-06');
    await user.keyboard('{End}');
    expect(focusedDay()).toBe('2026-04-12');
    await user.keyboard('{Enter}');

    expect(onChange).toHaveBeenCalledExactlyOnceWith('2026-04-12');
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => {
      expect(document.activeElement).toBe(datePickerTrigger('Date'));
    });
  });

  it('closes on Escape without changing the value and returns focus to the trigger', async () => {
    const { user, onChange } = setup({ initial: '2026-03-01' });
    await user.click(datePickerTrigger('Date'));
    await waitFor(() => {
      expect(focusedDay()).toBe('2026-03-01');
    });
    await user.keyboard('{ArrowRight}{Escape}');

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
    expect(datePickerTrigger('Date').textContent).toBe('2026-03-01');
    await waitFor(() => {
      expect(document.activeElement).toBe(datePickerTrigger('Date'));
    });
  });

  it('disables the days outside min and max so they cannot be chosen', async () => {
    const { user, onChange } = setup({ initial: null, min: '2026-03-10', max: '2026-03-20' });
    await user.click(datePickerTrigger('Date'));
    const calendar = calendarDialog('Date');
    // With no value the calendar opens on the month of `min`.
    expect(within(calendar).getByRole('grid', { name: 'March 2026' })).toBeTruthy();

    const beforeMin = dayButton(calendar, '2026-03-09');
    const afterMax = dayButton(calendar, '2026-03-21');
    expect([beforeMin.disabled, afterMax.disabled]).toEqual([true, true]);
    await user.click(beforeMin);
    await user.click(afterMax);
    expect(onChange).not.toHaveBeenCalled();
    expect(dayButton(calendar, '2026-03-10').disabled).toBe(false);
    await user.click(dayButton(calendar, '2026-03-20'));
    expect(onChange).toHaveBeenCalledExactlyOnceWith('2026-03-20');
  });
});
