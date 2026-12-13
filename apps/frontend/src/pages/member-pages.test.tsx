import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vite-plus/test';
import { campaignsForTier } from '@/pages/campaigns/MemberCampaignsPage';
import { createMockDb, mockApi } from '@/test/mock-api';
import { renderWithProviders } from '@/test/render';

/** SPEC 12: a member user's own pages are read-only and never show other members. */
describe('My transactions (member user)', () => {
  it("shows only the member's own transactions with the total points", async () => {
    const { requests } = mockApi(undefined, { signedInAs: 'anna' });
    renderWithProviders(null, { route: '/my-transactions', session: 'anna' });
    expect(await screen.findByRole('heading', { level: 1, name: 'My transactions' })).toBeTruthy();
    await screen.findByTestId('transaction-row-TX-005');

    const rows = screen.getAllByTestId(/^transaction-row-/);
    expect(rows.map((row) => row.dataset['testid'])).toEqual([
      'transaction-row-TX-005',
      'transaction-row-TX-001',
    ]);
    expect(rows.every((row) => within(row).queryByText('M-001') !== null)).toBe(true);
    expect(screen.queryByText('M-002')).toBeNull();
    expect(screen.getByTestId('total-points').textContent).toBe('200');
    expect(requests).toEqual([]);
  });

  it('has no register form, member filter or edit controls, but the table still sorts', async () => {
    mockApi(undefined, { signedInAs: 'erik' });
    const { user } = renderWithProviders(null, { route: '/my-transactions', session: 'erik' });
    await screen.findByTestId('transaction-row-TX-004');
    expect(screen.getByTestId('total-points').textContent).toBe('597');
    expect(screen.queryByRole('form', { name: 'Register transaction' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Filter by member/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^(edit|delete|remove)\b/i })).toBeNull();

    const pointsHeader = screen.getByRole('columnheader', { name: /Points/ });
    await user.click(within(pointsHeader).getByRole('button', { name: /Points/ }));
    expect(pointsHeader.getAttribute('aria-sort')).toBe('ascending');
    expect(screen.getAllByTestId(/^transaction-row-/).map((row) => row.dataset['testid'])).toEqual([
      'transaction-row-TX-003',
      'transaction-row-TX-002',
      'transaction-row-TX-004',
    ]);
  });

  it('links the C-001 · 2x badge to the campaigns page with the campaign highlighted', async () => {
    mockApi(undefined, { signedInAs: 'erik' });
    const { user, router } = renderWithProviders(null, {
      route: '/my-transactions',
      session: 'erik',
    });
    const row = await screen.findByTestId('transaction-row-TX-004');
    const badge = within(row).getByRole('link', {
      name: 'Campaign C-001, Gold double points, March 2026, 2x',
    });
    expect(badge.textContent).toBe('C-001 · 2x');
    await user.click(badge);

    expect(router.state.location.pathname).toBe('/campaigns');
    expect(router.state.location.search).toBe('?campaign=C-001');
    const target = await screen.findByTestId('campaign-row-C-001');
    expect(target.dataset['highlighted']).toBe('true');
    expect(target.getAttribute('aria-current')).toBe('true');
    expect(target.id).toBe('campaign-C-001');
  });

  it('shows the member empty state without transactions', async () => {
    const db = createMockDb();
    db.transactions = db.transactions.filter((transaction) => transaction.memberId !== 'M-001');
    mockApi(db, { signedInAs: 'anna' });
    renderWithProviders(null, { route: '/my-transactions', session: 'anna' });
    expect(await screen.findByText('No transactions yet')).toBeTruthy();
    expect(screen.getByText('Your purchases and their points show up here.')).toBeTruthy();
    expect(screen.getByTestId('total-points').textContent).toBe('0');
  });
});

describe('Campaigns (member user, read-only)', () => {
  it('shows Erik (Gold) the active Gold campaign, without edit, toggle or delete', async () => {
    mockApi(undefined, { signedInAs: 'erik' });
    renderWithProviders(null, { route: '/campaigns', session: 'erik' });
    expect(await screen.findByTestId('campaign-row-C-001')).toBeTruthy();
    expect(screen.getByText(/Active campaigns for your tier \(Gold\)/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'New campaign' })).toBeNull();
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByRole('button', { name: /Edit campaign|Delete campaign/ })).toBeNull();
  });

  it('shows Anna (Silver) that no campaign applies to her tier', async () => {
    mockApi(undefined, { signedInAs: 'anna' });
    renderWithProviders(null, { route: '/campaigns', session: 'anna' });
    expect(await screen.findByText('No active campaigns for your tier')).toBeTruthy();
    expect(screen.queryByTestId('campaign-row-C-001')).toBeNull();
  });

  it('keeps only active campaigns that list the tier', () => {
    const [campaign] = createMockDb().campaigns;
    if (campaign === undefined) throw new Error('seed missing');
    const inactive = { ...campaign, id: 'C-002', active: false };
    const silver = { ...campaign, id: 'C-003', tierCodes: ['SILVER'] };
    const all = [campaign, inactive, silver];
    expect(campaignsForTier(all, 'GOLD').map((item) => item.id)).toEqual(['C-001']);
    expect(campaignsForTier(all, 'SILVER').map((item) => item.id)).toEqual(['C-003']);
    expect(campaignsForTier(all, undefined).map((item) => item.id)).toEqual(['C-001', 'C-003']);
  });
});

describe('Rates (member user, read-only tiers)', () => {
  it('lists the tiers and rates without the edit column', async () => {
    mockApi(undefined, { signedInAs: 'anna' });
    renderWithProviders(null, { route: '/tiers', session: 'anna' });
    expect(await screen.findByRole('heading', { level: 1, name: 'Rates' })).toBeTruthy();
    await waitFor(() => {
      expect(screen.getByText('1.5 pts/SEK')).toBeTruthy();
    });
    expect(screen.getAllByRole('columnheader').map((header) => header.textContent)).toEqual([
      'Code',
      'Name',
      'Earn rate',
    ]);
    expect(screen.queryByRole('button', { name: /Edit/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'New tier' })).toBeNull();
  });
});
