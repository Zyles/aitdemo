import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vite-plus/test';
import { calendarDialog, datePickerTrigger } from '@/test/date-picker';
import { mockApi } from '@/test/mock-api';
import { renderWithProviders } from '@/test/render';

/** SPEC section 16: no browser-built-in date inputs anywhere; every date uses the date picker. */
function nativeDateInputs(): Element[] {
  return [...document.querySelectorAll('input[type="date" i]')];
}

describe('no native date inputs', () => {
  it('has none on the Transactions page, with the date picker open', async () => {
    mockApi();
    const { user } = renderWithProviders(null, { route: '/transactions' });
    await screen.findByTestId('transaction-row-TX-005');
    expect(nativeDateInputs()).toEqual([]);

    await user.click(datePickerTrigger('Date'));
    expect(calendarDialog('Date')).toBeTruthy();
    expect(nativeDateInputs()).toEqual([]);
  });

  it('has none on the Campaigns page and in the new and edit campaign dialogs', async () => {
    mockApi();
    const { user } = renderWithProviders(null, { route: '/campaigns' });
    await screen.findByText('Gold double points, March 2026');
    expect(nativeDateInputs()).toEqual([]);

    await user.click(screen.getByRole('button', { name: 'New campaign' }));
    await screen.findByRole('dialog', { name: 'New campaign' });
    expect(nativeDateInputs()).toEqual([]);
    await user.click(datePickerTrigger('Start date'));
    expect(calendarDialog('Start date')).toBeTruthy();
    expect(nativeDateInputs()).toEqual([]);
    await user.keyboard('{Escape}');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Edit campaign C-001' }));
    await screen.findByRole('dialog', { name: 'Edit campaign C-001' });
    await user.click(datePickerTrigger('End date'));
    expect(calendarDialog('End date')).toBeTruthy();
    expect(nativeDateInputs()).toEqual([]);
  });
});
