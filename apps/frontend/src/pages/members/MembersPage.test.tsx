import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vite-plus/test';
import { MembersPage } from '@/pages/members/MembersPage';
import { mockApi } from '@/test/mock-api';
import { renderWithProviders } from '@/test/render';

describe('MembersPage', () => {
  it('lists members with their tier badge', async () => {
    mockApi();
    renderWithProviders(<MembersPage />);
    const row = within((await screen.findByText('Anna Svensson')).closest('tr') ?? document.body);
    expect(row.getByText('M-001')).toBeTruthy();
    expect(row.getByText('Silver')).toBeTruthy();
  });

  it('shows the 409 message when a member with transactions cannot be deleted', async () => {
    const { db } = mockApi();
    const { user } = renderWithProviders(<MembersPage />);
    await user.click(await screen.findByRole('button', { name: 'Delete member M-001' }));
    const dialog = within(await screen.findByRole('alertdialog', { name: 'Delete member M-001?' }));
    await user.click(dialog.getByRole('button', { name: 'Delete' }));

    const alert = await dialog.findByRole('alert');
    expect(alert.textContent).toBe('Member M-001 has transactions and cannot be deleted');
    expect(dialog.getByRole('button', { name: 'Delete' }).hasAttribute('disabled')).toBe(true);
    expect(db.members.map((member) => member.id)).toEqual(['M-001', 'M-002']);

    await user.click(dialog.getByRole('button', { name: 'Close' }));
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull();
    });
    expect(screen.getByText('Anna Svensson')).toBeTruthy();
  });

  it('creates a member and deletes one without transactions', async () => {
    const { requests } = mockApi();
    const { user } = renderWithProviders(<MembersPage />);
    await user.click(await screen.findByRole('button', { name: 'New member' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'New member' }));
    await user.type(dialog.getByLabelText('Name'), 'Karin Berg');
    await user.click(dialog.getByRole('combobox', { name: 'Tier' }));
    await user.click(await screen.findByRole('option', { name: 'Gold' }));
    await user.click(dialog.getByRole('button', { name: 'Create member' }));

    expect(await screen.findByText('Karin Berg')).toBeTruthy();
    expect(requests[0]).toEqual({
      method: 'POST',
      path: '/api/v1/members',
      body: { name: 'Karin Berg', tierCode: 'GOLD' },
      csrf: 'aitdemo',
    });

    await user.click(screen.getByRole('button', { name: 'Delete member M-003' }));
    const confirm = within(await screen.findByRole('alertdialog'));
    await user.click(confirm.getByRole('button', { name: 'Delete' }));
    await waitFor(() => {
      expect(screen.queryByText('Karin Berg')).toBeNull();
    });
  });

  it('validates the member form with the shared schema', async () => {
    const { requests } = mockApi();
    const { user } = renderWithProviders(<MembersPage />);
    await user.click(await screen.findByRole('button', { name: 'New member' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'New member' }));
    await user.click(dialog.getByRole('button', { name: 'Create member' }));
    expect(await dialog.findByText('Name is required')).toBeTruthy();
    expect(dialog.getByText('Tier is required')).toBeTruthy();
    expect(requests).toEqual([]);
  });

  it('edits a member name and tier', async () => {
    const { requests } = mockApi();
    const { user } = renderWithProviders(<MembersPage />);
    await user.click(await screen.findByRole('button', { name: 'Edit member M-001' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Edit member M-001' }));
    const name = dialog.getByLabelText<HTMLInputElement>('Name');
    expect(name.value).toBe('Anna Svensson');
    await user.clear(name);
    await user.type(name, 'Anna S.');
    await user.click(dialog.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Anna S.')).toBeTruthy();
    expect(requests[0]?.body).toEqual({ name: 'Anna S.', tierCode: 'SILVER' });
  });
});
