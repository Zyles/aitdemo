import { DEMO_SEED, type TransactionDto } from '@aitdemo/shared';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vite-plus/test';
import { ApiError } from '@/api/client';
import { IMMUTABLE_TRANSACTIONS_NOTE } from '@/pages/transactions/immutability';
import { TransactionsTable } from '@/pages/transactions/TransactionsTable';
import { createMockDb } from '@/test/mock-api';

function renderTable(props: Partial<Parameters<typeof TransactionsTable>[0]> = {}) {
  // A router for the campaign badge links.
  return render(
    <MemoryRouter>
      <TransactionsTable
        transactions={createMockDb().transactions}
        isPending={false}
        error={null}
        onRetry={() => undefined}
        filtered={false}
        tiers={DEMO_SEED.tiers}
        {...props}
      />
    </MemoryRouter>,
  );
}

function row(id: string): HTMLElement {
  return screen.getByTestId(`transaction-row-${id}`);
}

describe('TransactionsTable', () => {
  it('has the SPEC columns', () => {
    renderTable();
    const headers = screen
      .getAllByRole('columnheader')
      .map((th) => within(th).getAllByRole('button')[0]?.textContent);
    expect(headers).toEqual([
      'Transaction ID',
      'Date',
      'Member ID',
      'Member level',
      'Amount',
      'Points',
    ]);
  });

  it('renders the seed rows with formatted amount, tier badge and points', () => {
    renderTable();
    const tx4 = within(row('TX-004'));
    expect(tx4.getByText('2026-03-10')).toBeTruthy();
    expect(tx4.getByText('M-002')).toBeTruthy();
    expect(row('TX-004').textContent).toContain('99.99\u00a0SEK');
    expect(tx4.getByText('299')).toBeTruthy();
    expect(tx4.getByText('Gold').closest('[data-tier]')?.getAttribute('data-tier')).toBe('GOLD');

    const tx1 = within(row('TX-001'));
    expect(row('TX-001').textContent).toContain('100\u00a0SEK');
    expect(tx1.getByText('100', { selector: 'span.font-semibold' })).toBeTruthy();
    expect(tx1.getByText('Silver').closest('[data-tier]')?.getAttribute('data-tier')).toBe(
      'SILVER',
    );
  });

  it('shows the campaign badge only where a campaign applied', () => {
    renderTable();
    expect(within(row('TX-004')).getByRole('link', { name: /^Campaign C-001/ })).toBeTruthy();
    for (const id of ['TX-001', 'TX-002', 'TX-003', 'TX-005']) {
      expect(within(row(id)).queryByRole('link')).toBeNull();
      expect(row(id).querySelector('[data-campaign]')).toBeNull();
    }
  });

  it('labels the campaign as a short C-001 · 2x link to the campaign (SPEC 20.2)', () => {
    renderTable();
    const name = 'Campaign C-001, Gold double points, March 2026, 2x';
    const link = within(row('TX-004')).getByRole('link', { name });
    expect(link.textContent).toBe('C-001 · 2x');
    expect(link.getAttribute('title')).toBe(name);
    expect(link.getAttribute('href')).toBe('/campaigns?campaign=C-001');
    // The full name never shows as text in the row.
    expect(within(row('TX-004')).queryByText(/Gold double points/)).toBeNull();
  });

  it('keeps the badge on the same line as the points, and no cell may wrap', () => {
    renderTable();
    const cells = within(row('TX-004')).getAllByRole('cell');
    const points = cells.at(-1);
    if (points === undefined) throw new Error('no points cell');
    // Badge and points share one inline, non-wrapping box (no column stack).
    const line = within(points).getByText('299').parentElement;
    expect(line?.contains(within(points).getByRole('link'))).toBe(true);
    expect(line?.classList.contains('whitespace-nowrap')).toBe(true);
    expect(line?.className).not.toMatch(/flex-col/);
    for (const cell of cells) {
      expect(cell.classList.contains('whitespace-nowrap')).toBe(true);
      expect(cell.className).not.toMatch(/whitespace-normal/);
    }
  });

  it('leaves the name out of the label when the transaction has none', () => {
    const tx = createMockDb().transactions.find((item) => item.campaignId !== null);
    if (tx === undefined) throw new Error('no campaign transaction');
    renderTable({ transactions: [{ ...tx, campaignName: null }] });
    expect(screen.getByRole('link', { name: 'Campaign C-001, 2x' }).textContent).toBe('C-001 · 2x');
  });

  it('shows skeleton rows while loading', () => {
    renderTable({ transactions: undefined, isPending: true });
    expect(screen.getAllByTestId('skeleton-row').length).toBeGreaterThan(0);
    expect(screen.getByRole('table').getAttribute('aria-busy')).toBe('true');
  });

  it('shows the empty state', () => {
    renderTable({ transactions: [] });
    expect(screen.getByText('No transactions yet')).toBeTruthy();
  });

  it('shows the error state with a retry button', () => {
    const onRetry = vi.fn<() => void>();
    renderTable({
      transactions: undefined,
      error: new ApiError({ status: 0, code: 'INTERNAL', message: 'Could not reach the server.' }),
      onRetry,
    });
    expect(screen.getByRole('alert').textContent).toContain('Could not reach the server.');
    screen.getByRole('button', { name: 'Try again' }).click();
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('has no edit or delete controls on any row', () => {
    renderTable();
    const body = screen.getAllByRole('rowgroup')[1];
    expect(body === undefined ? [] : within(body).queryAllByRole('button')).toEqual([]);
    expect(screen.queryByRole('button', { name: /^(edit|delete|remove)/i })).toBeNull();
  });

  it('explains the lock on the ID column header', async () => {
    renderTable();
    const lock = screen.getByTestId('immutable-lock');
    expect(lock.getAttribute('aria-label')).toBe(IMMUTABLE_TRANSACTIONS_NOTE);
    await userEvent.setup().hover(lock);
    expect((await screen.findByRole('tooltip')).textContent).toBe(IMMUTABLE_TRANSACTIONS_NOTE);
  });
});

/** Rows chosen so that numeric-aware, tier-order and amountMinor sorting all differ from text. */
function fixture(): TransactionDto[] {
  const [base] = createMockDb().transactions;
  if (base === undefined) throw new Error('no seed transaction');
  const make = (
    id: string,
    transactionDate: string,
    memberId: string,
    tierCode: 'SILVER' | 'GOLD',
    amountMinor: number,
    points: number,
    createdAt: string,
  ): TransactionDto => ({
    ...base,
    id,
    createdAt,
    transactionDate,
    memberId,
    tierCode,
    tierName: tierCode === 'GOLD' ? 'Gold' : 'Silver',
    amountMinor,
    points,
  });
  return [
    make('TX-1000', '2026-01-05', 'M-1000', 'SILVER', 5000, 50, '2026-04-01T08:00:00.000Z'),
    make('TX-999', '2026-03-01', 'M-999', 'GOLD', 100_000, 1500, '2026-04-01T08:01:00.000Z'),
    make('TX-002', '2026-02-10', 'M-002', 'GOLD', 99, 1, '2026-04-01T09:00:00.000Z'),
    make('TX-010', '2026-02-10', 'M-010', 'SILVER', 10_000, 100, '2026-04-01T10:00:00.000Z'),
  ];
}

function renderedIds(): string[] {
  return screen
    .getAllByTestId(/^transaction-row-/)
    .map((element) => element.getAttribute('data-testid')?.replace('transaction-row-', '') ?? '');
}

function header(label: string): HTMLElement {
  const button = screen.getByRole('button', { name: label });
  const th = button.closest('th');
  if (th === null) throw new Error(`No header for ${label}`);
  return th;
}

function sortButton(label: string): HTMLElement {
  return screen.getByRole('button', { name: label });
}

function renderFixture() {
  const user = userEvent.setup();
  renderTable({ transactions: fixture() });
  return user;
}

describe('TransactionsTable: the shop’s own transaction IDs', () => {
  it('orders the same day by registration time, not by the text of the ID', () => {
    const [base] = createMockDb().transactions;
    if (base === undefined) throw new Error('no seed transaction');
    const make = (id: string, createdAt: string): TransactionDto => ({
      ...base,
      id,
      transactionDate: '2026-03-10',
      createdAt,
    });
    renderTable({
      transactions: [
        make('ZZZ-1', '2026-03-10T09:00:00.000Z'),
        make('AAA-1', '2026-03-10T11:00:00.000Z'),
        make('MMM-1', '2026-03-10T10:00:00.000Z'),
      ],
    });
    expect(renderedIds()).toEqual(['AAA-1', 'MMM-1', 'ZZZ-1']);
  });

  it('keeps the API order for rows registered at the same instant', () => {
    const [base] = createMockDb().transactions;
    if (base === undefined) throw new Error('no seed transaction');
    const make = (id: string): TransactionDto => ({ ...base, id, createdAt: base.createdAt });
    renderTable({ transactions: [make('B-2'), make('A-1'), make('C-3')] });
    expect(renderedIds()).toEqual(['B-2', 'A-1', 'C-3']);
  });

  it('keeps a 64 character ID on one line, cut off, with the full ID as the title', () => {
    const [base] = createMockDb().transactions;
    if (base === undefined) throw new Error('no seed transaction');
    const longId = `POS-${'7'.repeat(60)}`;
    renderTable({ transactions: [{ ...base, id: longId }] });
    const cell = within(row(longId)).getByTitle(longId);
    expect(cell.textContent).toBe(longId);
    expect(cell.classList.contains('truncate')).toBe(true);
  });
});

describe('TransactionsTable sorting', () => {
  // Default: date newest first, then newest registered first (TX-010 was registered after TX-002).
  const DEFAULT = ['TX-999', 'TX-010', 'TX-002', 'TX-1000'];

  it('starts in the default order, shown as Date descending', () => {
    renderFixture();
    expect(renderedIds()).toEqual(DEFAULT);
    expect(header('Date').getAttribute('aria-sort')).toBe('descending');
    expect(header('Transaction ID').getAttribute('aria-sort')).toBe('none');
  });

  it.each([
    // Numeric-aware IDs: TX-999 before TX-1000.
    {
      label: 'Transaction ID',
      ascending: ['TX-002', 'TX-010', 'TX-999', 'TX-1000'],
      descending: ['TX-1000', 'TX-999', 'TX-010', 'TX-002'],
    },
    // Same-day rows keep the default order (TX-010, then TX-002) both ways: the sort is stable.
    {
      label: 'Date',
      ascending: ['TX-1000', 'TX-010', 'TX-002', 'TX-999'],
      descending: ['TX-999', 'TX-010', 'TX-002', 'TX-1000'],
    },
    {
      label: 'Member ID',
      ascending: ['TX-002', 'TX-010', 'TX-999', 'TX-1000'],
      descending: ['TX-1000', 'TX-999', 'TX-010', 'TX-002'],
    },
    // By tier sort order (Silver 1, Gold 2), not alphabetically; ties in default order.
    {
      label: 'Member level',
      ascending: ['TX-010', 'TX-1000', 'TX-999', 'TX-002'],
      descending: ['TX-999', 'TX-002', 'TX-010', 'TX-1000'],
    },
    // By amountMinor: 99 < 5000 < 10000 < 100000 (text order would differ).
    {
      label: 'Amount',
      ascending: ['TX-002', 'TX-1000', 'TX-010', 'TX-999'],
      descending: ['TX-999', 'TX-010', 'TX-1000', 'TX-002'],
    },
    {
      label: 'Points',
      ascending: ['TX-002', 'TX-1000', 'TX-010', 'TX-999'],
      descending: ['TX-999', 'TX-010', 'TX-1000', 'TX-002'],
    },
  ])('sorts by $label ascending, then descending', async ({ label, ascending, descending }) => {
    const user = renderFixture();
    await user.click(screen.getByRole('button', { name: label }));
    expect(renderedIds()).toEqual(ascending);
    expect(header(label).getAttribute('aria-sort')).toBe('ascending');

    await user.click(screen.getByRole('button', { name: label }));
    expect(renderedIds()).toEqual(descending);
    expect(header(label).getAttribute('aria-sort')).toBe('descending');
  });

  it('cycles ascending, descending, then back to the default order on the third click', async () => {
    const user = renderFixture();
    await user.click(sortButton('Amount'));
    expect(header('Amount').getAttribute('aria-sort')).toBe('ascending');
    await user.click(sortButton('Amount'));
    expect(header('Amount').getAttribute('aria-sort')).toBe('descending');
    await user.click(sortButton('Amount'));
    expect(header('Amount').getAttribute('aria-sort')).toBe('none');
    expect(header('Date').getAttribute('aria-sort')).toBe('descending');
    expect(renderedIds()).toEqual(DEFAULT);

    // Another column starts its own cycle at ascending.
    await user.click(sortButton('Amount'));
    await user.click(screen.getByRole('button', { name: 'Points' }));
    expect(header('Points').getAttribute('aria-sort')).toBe('ascending');
    expect(header('Amount').getAttribute('aria-sort')).toBe('none');
  });

  it('uses real header buttons with a visible arrow icon', () => {
    renderFixture();
    for (const th of screen.getAllByRole('columnheader')) {
      const first = within(th).getAllByRole('button')[0];
      expect(first?.querySelector('svg')).not.toBeNull();
      expect(th.hasAttribute('aria-sort')).toBe(true);
    }
  });
});
