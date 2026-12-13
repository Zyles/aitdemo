import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vite-plus/test';
import { CampaignsPage } from '@/pages/campaigns/CampaignsPage';
import { calendarDialog, datePickerTrigger, dayButton, pickDate } from '@/test/date-picker';
import { mockApi } from '@/test/mock-api';
import { renderWithProviders } from '@/test/render';

async function openNewCampaignDialog() {
  const result = renderWithProviders(<CampaignsPage />);
  await screen.findByText('Gold double points, March 2026');
  await result.user.click(screen.getByRole('button', { name: 'New campaign' }));
  const dialog = await screen.findByRole('dialog', { name: 'New campaign' });
  return { ...result, dialog: within(dialog) };
}

describe('CampaignsPage', () => {
  it('lists campaigns with multiplier, tiers and the active toggle', async () => {
    mockApi();
    renderWithProviders(<CampaignsPage />);
    const name = await screen.findByText('Gold double points, March 2026');
    const row = within(name.closest('tr') ?? document.body);
    expect(row.getByText('2x')).toBeTruthy();
    expect(row.getByText('2026-03-01 – 2026-03-31')).toBeTruthy();
    expect(row.getByText('Gold')).toBeTruthy();
    expect(
      row
        .getByRole('switch', { name: 'Active: Gold double points, March 2026' })
        .getAttribute('aria-checked'),
    ).toBe('true');
  });

  it('highlights and scrolls to the campaign a badge linked to (?campaign=C-001)', async () => {
    const { db } = mockApi();
    const [seeded] = db.campaigns;
    if (seeded === undefined) throw new Error('seed missing');
    db.campaigns.push({ ...seeded, id: 'C-002', name: 'Silver spring', tierCodes: ['SILVER'] });
    const scroll = vi.spyOn(Element.prototype, 'scrollIntoView');
    try {
      renderWithProviders(null, { route: '/campaigns?campaign=C-001' });
      const target = await screen.findByTestId('campaign-row-C-001');
      expect(target.dataset['highlighted']).toBe('true');
      expect(target.getAttribute('aria-current')).toBe('true');
      const other = screen.getByTestId('campaign-row-C-002');
      expect(other.dataset['highlighted']).toBe('false');
      expect(other.hasAttribute('aria-current')).toBe(false);
      await waitFor(() => {
        expect(scroll.mock.contexts).toContain(target);
      });
    } finally {
      scroll.mockRestore();
    }
  });

  it('converts the multiplier decimal to milli when creating a campaign', async () => {
    const { requests, db } = mockApi();
    const { user, dialog } = await openNewCampaignDialog();

    await user.type(dialog.getByLabelText('Name'), 'Silver spring');
    await pickDate(user, 'Start date', '2026-04-01');
    await pickDate(user, 'End date', '2026-04-30');
    await user.clear(dialog.getByLabelText('Multiplier'));
    await user.type(dialog.getByLabelText('Multiplier'), '1.5');
    await user.click(dialog.getByRole('checkbox', { name: 'Silver' }));
    await user.click(dialog.getByRole('button', { name: 'Create campaign' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(requests.find((request) => request.path === '/api/v1/campaigns')?.body).toEqual({
      name: 'Silver spring',
      startDate: '2026-04-01',
      endDate: '2026-04-30',
      multiplierMilli: 1500,
      tierCodes: ['SILVER'],
      active: true,
    });
    expect(db.campaigns.at(-1)?.id).toBe('C-002');
    expect(await screen.findByText('Silver spring')).toBeTruthy();
    expect(screen.getByText('1.5x')).toBeTruthy();
  });

  it('starts with no tier ticked and refuses to save until a tier is chosen', async () => {
    const { requests } = mockApi();
    const { user, dialog } = await openNewCampaignDialog();
    const silver = dialog.getByRole('checkbox', { name: 'Silver' });
    const gold = dialog.getByRole('checkbox', { name: 'Gold' });
    expect([silver.getAttribute('aria-checked'), gold.getAttribute('aria-checked')]).toEqual([
      'false',
      'false',
    ]);
    expect(dialog.queryByText(/choose the tiers/i)).toBeNull();
    expect(dialog.queryByText(/all tiers\./i)).toBeNull();

    await user.type(dialog.getByLabelText('Name'), 'Everyone double');
    await pickDate(user, 'Start date', '2026-05-01');
    await pickDate(user, 'End date', '2026-05-01');
    await user.click(dialog.getByRole('button', { name: 'Create campaign' }));

    const message = await dialog.findByText('Select at least one tier');
    const group = dialog.getByRole('group', { name: 'Applicable tiers' });
    expect(group.getAttribute('aria-describedby')?.split(' ')).toContain(message.id);
    expect(silver.getAttribute('aria-invalid')).toBe('true');
    await waitFor(() => {
      expect(document.activeElement).toBe(group);
    });
    expect(requests).toEqual([]);
  });

  it('"Select all tiers" ticks every box, sends every tier code and the list shows badges', async () => {
    const { requests } = mockApi();
    const { user, dialog } = await openNewCampaignDialog();
    await user.type(dialog.getByLabelText('Name'), 'Everyone double');
    await pickDate(user, 'Start date', '2026-05-01');
    await pickDate(user, 'End date', '2026-05-01');
    await user.click(dialog.getByRole('button', { name: 'Select all tiers' }));
    expect(dialog.getByRole('checkbox', { name: 'Silver' }).getAttribute('aria-checked')).toBe(
      'true',
    );
    expect(dialog.getByRole('checkbox', { name: 'Gold' }).getAttribute('aria-checked')).toBe(
      'true',
    );
    await user.click(dialog.getByRole('button', { name: 'Create campaign' }));

    await waitFor(() => {
      expect(requests.find((request) => request.path === '/api/v1/campaigns')?.body).toEqual({
        name: 'Everyone double',
        startDate: '2026-05-01',
        endDate: '2026-05-01',
        multiplierMilli: 2000,
        tierCodes: ['SILVER', 'GOLD'],
        active: true,
      });
    });
    const row = within((await screen.findByText('Everyone double')).closest('tr') ?? document.body);
    expect(row.getByText('Silver')).toBeTruthy();
    expect(row.getByText('Gold')).toBeTruthy();
    expect(screen.queryByText('All tiers')).toBeNull();
  });

  it('limits each date picker by the other date and requires both dates', async () => {
    const { requests } = mockApi();
    const { user, dialog } = await openNewCampaignDialog();
    await user.type(dialog.getByLabelText('Name'), 'Range');
    await user.click(dialog.getByRole('button', { name: 'Create campaign' }));
    expect(await dialog.findAllByText('Date is required')).toHaveLength(2);
    expect(datePickerTrigger('Start date').getAttribute('aria-invalid')).toBe('true');

    await user.click(dialog.getByRole('checkbox', { name: 'Gold' }));
    await pickDate(user, 'Start date', '2026-04-10');
    await user.click(datePickerTrigger('End date'));
    // The end picker opens on the start month and disables the days before the start.
    let calendar = calendarDialog('End date');
    expect(dayButton(calendar, '2026-04-09').disabled).toBe(true);
    expect(dayButton(calendar, '2026-04-10').disabled).toBe(false);
    await user.click(dayButton(calendar, '2026-04-20'));

    await user.click(datePickerTrigger('Start date'));
    calendar = calendarDialog('Start date');
    expect(dayButton(calendar, '2026-04-21').disabled).toBe(true);
    expect(dayButton(calendar, '2026-04-20').disabled).toBe(false);
    await user.keyboard('{Escape}');

    await user.click(dialog.getByRole('button', { name: 'Create campaign' }));
    await waitFor(() => {
      expect(requests.find((request) => request.path === '/api/v1/campaigns')?.body).toMatchObject({
        startDate: '2026-04-10',
        endDate: '2026-04-20',
      });
    });
  });

  it('shows the stored dates on the pickers when editing', async () => {
    mockApi();
    const { user } = renderWithProviders(<CampaignsPage />);
    await user.click(await screen.findByRole('button', { name: 'Edit campaign C-001' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit campaign C-001' });
    expect(datePickerTrigger('Start date', dialog).textContent).toBe('2026-03-01');
    expect(datePickerTrigger('End date', dialog).textContent).toBe('2026-03-31');
  });

  it('works with the keyboard inside the dialog (focus moves into the calendar and back)', async () => {
    mockApi();
    const { user } = renderWithProviders(<CampaignsPage />);
    await user.click(await screen.findByRole('button', { name: 'Edit campaign C-001' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit campaign C-001' });
    const trigger = datePickerTrigger('End date', dialog);
    trigger.focus();
    await user.keyboard('{Enter}');
    await waitFor(() => {
      expect(document.activeElement?.closest('[data-day]')?.getAttribute('data-day')).toBe(
        '2026-03-31',
      );
    });
    await user.keyboard('{ArrowLeft}{ArrowUp}{Enter}');

    // Escape-free close: the popover closes, focus is back on the trigger, the dialog stays open.
    await waitFor(() => {
      expect(document.activeElement).toBe(datePickerTrigger('End date', dialog));
    });
    expect(datePickerTrigger('End date', dialog).textContent).toBe('2026-03-23');
    expect(screen.getByRole('dialog', { name: 'Edit campaign C-001' })).toBeTruthy();
  });

  it('rejects an invalid multiplier without calling the API', async () => {
    const { requests } = mockApi();
    const { user, dialog } = await openNewCampaignDialog();
    await user.type(dialog.getByLabelText('Name'), 'Broken');
    await pickDate(user, 'Start date', '2026-04-01');
    await pickDate(user, 'End date', '2026-04-30');
    await user.clear(dialog.getByLabelText('Multiplier'));
    await user.type(dialog.getByLabelText('Multiplier'), '0.5');
    await user.click(dialog.getByRole('button', { name: 'Create campaign' }));

    expect(await dialog.findByText('Multiplier must be at least 1')).toBeTruthy();
    await user.clear(dialog.getByLabelText('Multiplier'));
    await user.type(dialog.getByLabelText('Multiplier'), 'two');
    await user.click(dialog.getByRole('button', { name: 'Create campaign' }));
    expect(
      await dialog.findByText('Multiplier must be a number such as 1.5 (at most 3 decimals)'),
    ).toBeTruthy();
    expect(requests).toEqual([]);
  });

  it('edits an existing campaign with the stored multiplier shown as a decimal', async () => {
    const { requests } = mockApi();
    const { user } = renderWithProviders(<CampaignsPage />);
    await user.click(await screen.findByRole('button', { name: 'Edit campaign C-001' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Edit campaign C-001' }));
    const multiplier = dialog.getByLabelText<HTMLInputElement>('Multiplier');
    expect(multiplier.value).toBe('2');
    await user.clear(multiplier);
    await user.type(multiplier, '2.5');
    await user.click(dialog.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => {
      expect(requests.find((request) => request.method === 'PATCH')?.body).toMatchObject({
        multiplierMilli: 2500,
        tierCodes: ['GOLD'],
      });
    });
    expect(await screen.findByText('2.5x')).toBeTruthy();
  });

  it('activates and deactivates a campaign with the switch', async () => {
    const { requests } = mockApi();
    const { user } = renderWithProviders(<CampaignsPage />);
    const toggle = await screen.findByRole('switch', {
      name: 'Active: Gold double points, March 2026',
    });
    await user.click(toggle);
    await waitFor(() => {
      expect(toggle.getAttribute('aria-checked')).toBe('false');
    });
    expect(requests.at(-1)).toEqual({
      method: 'PATCH',
      path: '/api/v1/campaigns/C-001',
      body: { active: false },
      csrf: 'aitdemo',
    });
  });

  it('shows the 409 message when a used campaign cannot be deleted', async () => {
    mockApi();
    const { user } = renderWithProviders(<CampaignsPage />);
    await user.click(await screen.findByRole('button', { name: 'Delete campaign C-001' }));
    const dialog = within(await screen.findByRole('alertdialog'));
    await user.click(dialog.getByRole('button', { name: 'Delete' }));
    expect((await dialog.findByRole('alert')).textContent).toBe(
      'Campaign C-001 is used by transactions. Deactivate it instead.',
    );
  });
});
