import { API_ERROR_CODES } from '@aitdemo/shared';
import { screen, within } from '@testing-library/react';
import { http } from 'msw';
import { describe, expect, it } from 'vite-plus/test';
import { DashboardPage } from '@/pages/dashboard/DashboardPage';
import { countLabel, formatAverage } from '@/pages/dashboard/dashboard-format';
import { tierChartColor } from '@/pages/dashboard/DashboardCharts';
import {
  apiError,
  apiPath,
  authUser,
  createMockDb,
  dashboardFor,
  mockApi,
  type MockDb,
} from '@/test/mock-api';
import { renderWithProviders } from '@/test/render';
import { server } from '@/test/server';

/** The value shown on a KPI card (NBSP in amounts normalised to a space). */
function kpi(key: string): string {
  const card = screen.getByTestId(`kpi-${key}`);
  return (within(card).getByTestId('kpi-value').textContent ?? '').replaceAll(' ', ' ');
}

function kpiLabels(): string[] {
  return screen.getAllByRole('term').map((term) => term.textContent);
}

async function renderAs(username: string, db?: MockDb) {
  mockApi(db, { signedInAs: username });
  const result = renderWithProviders(<DashboardPage />, { session: username });
  await screen.findByTestId('kpi-total-points');
  return result;
}

function tableRows(testId: string): string[][] {
  const table = screen.getByTestId(testId);
  return [...table.querySelectorAll('tbody tr')].map((row) =>
    [...row.querySelectorAll('th, td')].map((cell) => cell.textContent),
  );
}

describe('DashboardPage, ADMIN (SPEC 14 oracle, ALL scope)', () => {
  it('shows the seeded KPIs for the whole shop, including Members', async () => {
    await renderAs('admin');
    expect(screen.getByRole('heading', { name: 'Hello, Admin' })).toBeTruthy();
    expect(kpiLabels()).toEqual([
      'Total points',
      'Transactions',
      'Total spend',
      'Average points per transaction',
      'Campaign bonus points',
      'Members',
    ]);
    expect(kpi('total-points')).toBe('797');
    expect(kpi('transactions')).toBe('5');
    expect(kpi('total-spend')).toBe('498.99 SEK');
    expect(kpi('average-points')).toBe('159.4');
    expect(kpi('campaign-bonus')).toBe('150');
    expect(screen.getByTestId('kpi-campaign-bonus').textContent).toContain(
      'from 1 campaign transaction',
    );
    expect(kpi('members')).toBe('2');
    expect(screen.queryByTestId('member-header')).toBeNull();
  });

  it('has text alternatives for both charts with the oracle numbers', async () => {
    await renderAs('admin');
    expect(screen.getByText('Points by month', { selector: 'caption' })).toBeTruthy();
    expect(tableRows('points-by-month-table')).toEqual([
      ['2026-02', '398', '0', '3'],
      ['2026-03', '399', '150', '2'],
    ]);
    expect(tableRows('points-by-tier-table')).toEqual([
      ['Silver', '200', '2'],
      ['Gold', '597', '3'],
    ]);
    // The drawn charts are hidden from assistive technology (the tables replace them).
    for (const chart of document.querySelectorAll('[data-slot="chart"]')) {
      expect(chart.getAttribute('aria-hidden')).toBe('true');
    }
  });

  it('lists the top members, the five newest transactions and the active campaigns', async () => {
    await renderAs('admin');
    const top = within(screen.getByTestId('top-members'));
    expect(top.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      expect.stringMatching(/^1\.Erik Lindqvist.*597 pts$/),
      expect.stringMatching(/^2\.Anna Svensson.*200 pts$/),
    ]);

    const recent = within(screen.getByTestId('recent-transactions'));
    expect(
      recent.getAllByTestId(/^recent-TX-/).map((row) => row.dataset['testid']?.slice(7)),
    ).toEqual(['TX-005', 'TX-004', 'TX-003', 'TX-002', 'TX-001']);
    expect(recent.getByRole('columnheader', { name: 'Member' })).toBeTruthy();
    expect(recent.getByRole('link', { name: /View all/ }).getAttribute('href')).toBe(
      '/transactions',
    );

    const campaigns = within(screen.getByTestId('active-campaigns'));
    expect(campaigns.getByText('Gold double points, March 2026')).toBeTruthy();
    expect(campaigns.getByText('2026-03-01 – 2026-03-31')).toBeTruthy();
    expect(campaigns.getByText('2x')).toBeTruthy();
    expect(await campaigns.findByText('Gold')).toBeTruthy();
  });

  it('shows the short campaign badge on the points line of a recent transaction (SPEC 20.2)', async () => {
    await renderAs('admin');
    const tx4 = within(screen.getByTestId('recent-TX-004'));
    const link = tx4.getByRole('link', {
      name: 'Campaign C-001, Gold double points, March 2026, 2x',
    });
    expect(link.textContent).toBe('C-001 · 2x');
    expect(link.getAttribute('href')).toBe('/campaigns?campaign=C-001');
    expect(link.parentElement?.textContent).toBe('C-001 · 2x299');
    expect(link.parentElement?.classList.contains('whitespace-nowrap')).toBe(true);
    expect(tx4.queryByText(/Gold double points/)).toBeNull();
    expect(within(screen.getByTestId('recent-TX-003')).queryByRole('link')).toBeNull();
    // The compact card shows "ID"; screen readers still hear "Transaction ID".
    const recent = within(screen.getByTestId('recent-transactions'));
    expect(recent.getByRole('columnheader', { name: 'Transaction ID' })).toBeTruthy();
  });
});

describe('DashboardPage, MEMBER (SPEC 14 oracle, own scope)', () => {
  it('shows Anna her own numbers, her tier and rate, and no Members or Top members', async () => {
    await renderAs('anna');
    expect(screen.getByRole('heading', { name: 'Hello, Anna Svensson' })).toBeTruthy();
    expect(screen.getByTestId('member-header').textContent).toContain('Silver, 1 point per SEK');
    expect(kpi('total-points')).toBe('200');
    expect(kpi('transactions')).toBe('2');
    expect(kpi('total-spend')).toBe('200 SEK');
    expect(kpi('average-points')).toBe('100');
    expect(kpi('campaign-bonus')).toBe('0');
    expect(screen.getByTestId('kpi-campaign-bonus').textContent).toContain(
      'from 0 campaign transactions',
    );
    expect(screen.queryByTestId('kpi-members')).toBeNull();
    expect(screen.queryByTestId('top-members')).toBeNull();
    expect(screen.queryByTestId('points-by-tier')).toBeNull();
    // Silver: the seeded campaign is Gold-only, so the list is empty.
    expect(
      within(screen.getByTestId('active-campaigns')).getByText('No active campaigns.'),
    ).toBeTruthy();
    const recent = within(screen.getByTestId('recent-transactions'));
    expect(recent.getAllByTestId(/^recent-TX-/)).toHaveLength(2);
    expect(recent.queryByRole('columnheader', { name: 'Member' })).toBeNull();
    expect(recent.getByRole('link', { name: /View all/ }).getAttribute('href')).toBe(
      '/my-transactions',
    );
  });

  it('shows Erik his Gold numbers and the Gold campaign', async () => {
    await renderAs('erik');
    expect(screen.getByTestId('member-header').textContent).toContain('Gold, 1.5 points per SEK');
    expect(kpi('total-points')).toBe('597');
    expect(kpi('transactions')).toBe('3');
    expect(kpi('total-spend')).toBe('298.99 SEK');
    expect(kpi('average-points')).toBe('199');
    expect(kpi('campaign-bonus')).toBe('150');
    expect(
      within(screen.getByTestId('active-campaigns')).getByText('Gold double points, March 2026'),
    ).toBeTruthy();
    expect(tableRows('points-by-month-table')).toEqual([
      ['2026-02', '298', '0', '2'],
      ['2026-03', '299', '150', '1'],
    ]);
  });
});

describe('DashboardPage states', () => {
  it('shows skeletons while loading', () => {
    mockApi();
    renderWithProviders(<DashboardPage />);
    expect(screen.getByTestId('dashboard-loading').getAttribute('aria-busy')).toBe('true');
  });

  it('shows "No transactions yet" without transactions, with zero KPIs', async () => {
    const db = createMockDb();
    db.transactions = [];
    await renderAs('admin', db);
    expect(kpi('total-points')).toBe('0');
    expect(kpi('average-points')).toBe('0');
    expect(
      within(screen.getByTestId('dashboard-empty')).getByText('No transactions yet'),
    ).toBeTruthy();
    expect(screen.queryByTestId('points-by-month')).toBeNull();
    expect(screen.queryByTestId('recent-transactions')).toBeNull();
  });

  it('shows an error with retry', async () => {
    mockApi();
    server.use(
      http.get(
        apiPath('/dashboard'),
        () => apiError(500, API_ERROR_CODES.INTERNAL, 'Aggregates unavailable'),
        { once: true },
      ),
    );
    const { user } = renderWithProviders(<DashboardPage />);
    expect(await screen.findByText('Could not load the dashboard')).toBeTruthy();
    expect(screen.getByText('Aggregates unavailable')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('kpi-total-points')).toBeTruthy();
  });
});

describe('dashboard helpers', () => {
  it('formats averages and counts', () => {
    expect(formatAverage(159.4)).toBe('159.4');
    expect(formatAverage(100)).toBe('100');
    expect(formatAverage(1234.5)).toBe('1,234.5');
    expect(countLabel(1, 'campaign transaction', 'campaign transactions')).toBe(
      '1 campaign transaction',
    );
  });

  it('colours tier bars from the chart tokens', () => {
    expect(tierChartColor('SILVER')).toBe('var(--chart-3)');
    expect(tierChartColor('GOLD')).toBe('var(--chart-4)');
    expect(tierChartColor('PLATINUM')).toBe('var(--chart-5)');
  });

  it('fills months without transactions with zeros in the mock (as the backend does)', () => {
    const db = createMockDb();
    const late = db.transactions[0];
    if (late === undefined) throw new Error('seed missing');
    db.transactions.push({ ...late, id: 'TX-006', transactionDate: '2026-05-02' });
    const months = dashboardFor(db, authUser('admin')).pointsByMonth.map((month) => [
      month.month,
      month.transactionCount,
    ]);
    expect(months).toEqual([
      ['2026-02', 3],
      ['2026-03', 2],
      ['2026-04', 0],
      ['2026-05', 1],
    ]);
  });
});
