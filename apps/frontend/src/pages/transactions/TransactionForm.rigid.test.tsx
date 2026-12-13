import { screen, waitFor, within } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';
import { describe, expect, it } from 'vite-plus/test';
import { TransactionsPage } from '@/pages/transactions/TransactionsPage';
import { pickDate } from '@/test/date-picker';
import { mockApi } from '@/test/mock-api';
import { renderWithProviders } from '@/test/render';

/**
 * Register form and points preview, end to end through the screen (API mocked at the fetch
 * layer). The demo data: M-001 Anna (Silver, 1 pt/SEK), M-002 Erik (Gold, 1.5 pt/SEK), and the
 * Gold-only campaign C-001 at 2x from 2026-03-01 to 2026-03-31.
 */

/* oxlint-disable no-await-in-loop */

const idInput = () => screen.getByLabelText<HTMLInputElement>('Transaction ID');
const amountInput = () => screen.getByLabelText<HTMLInputElement>('Amount (SEK)');
const submitButton = () => screen.getByRole('button', { name: 'Register transaction' });
const preview = () => screen.getByTestId('points-preview');

/** The success toast (the text is also announced in a live region, so it can appear twice). */
async function registered(id: string) {
  expect((await screen.findAllByText(`Transaction ${id} registered`)).length).toBeGreaterThan(0);
}

async function renderPage() {
  const result = renderWithProviders(<TransactionsPage previewDebounceMs={10} />);
  await screen.findByTestId('transaction-row-TX-005');
  expect(idInput().value).toBe('');
  return result;
}

/** Fills the form. The shop's own ID is typed (it is never prefilled): a fresh one by default. */
async function fill(user: UserEvent, member: RegExp, date: string, amount: string, id = 'TX-006') {
  await user.clear(idInput());
  await user.type(idInput(), id);
  await user.click(screen.getByRole('button', { name: /^Member: / }));
  await user.click(await screen.findByRole('option', { name: member }));
  await pickDate(user, 'Date', date);
  await user.clear(amountInput());
  await user.type(amountInput(), amount);
}

const ANNA = /M-001/;
const ERIK = /M-002/;

describe('points preview matches the rules for every case in the brief and the edges', () => {
  it.each([
    ['Silver, 100 SEK, February', ANNA, '2026-02-15', '100', '100', false],
    ['Silver, 150 SEK, February', ANNA, '2026-02-15', '150', '150', false],
    ['Gold, 99 SEK, February', ERIK, '2026-02-15', '99', '148', false],
    ['Gold, 99.99 SEK, March (double points)', ERIK, '2026-03-10', '99.99', '299', true],
    ['Silver, 100 SEK, March (Gold-only campaign)', ANNA, '2026-03-10', '100', '100', false],
    ['Gold, 99.99 SEK, April (campaign over)', ERIK, '2026-04-10', '99.99', '149', false],
    ['Gold, 100 SEK, 28 February (day before)', ERIK, '2026-02-28', '100', '150', false],
    ['Gold, 100 SEK, 1 March (first day)', ERIK, '2026-03-01', '100', '300', true],
    ['Gold, 100 SEK, 31 March (last day)', ERIK, '2026-03-31', '100', '300', true],
    ['Gold, 100 SEK, 1 April (day after)', ERIK, '2026-04-01', '100', '150', false],
    ['Gold, 0.01 SEK (floors to zero)', ERIK, '2026-02-15', '0.01', '0', false],
  ] as const)('%s earns %s points', async (_name, member, date, amount, points, campaign) => {
    mockApi();
    const { user } = await renderPage();
    await fill(user, member, date, amount);
    await waitFor(() => {
      expect(within(preview()).getByTestId('preview-points').textContent).toBe(points);
    });
    expect(preview().textContent?.includes('Gold double points, March 2026')).toBe(campaign);
  });
});

describe('what is sent', () => {
  it('sends only complete, valid input to the preview: no request for a half typed amount', async () => {
    const { requests } = mockApi();
    const { user } = await renderPage();
    await user.click(screen.getByRole('button', { name: /^Member: / }));
    await user.click(await screen.findByRole('option', { name: ERIK }));
    await pickDate(user, 'Date', '2026-03-10');
    for (const bad of ['1,5', '0', '1.234', 'abc']) {
      await user.clear(amountInput());
      await user.type(amountInput(), bad);
    }
    await new Promise((resolve) => {
      setTimeout(resolve, 100);
    });
    expect(requests.filter((request) => request.path === '/api/v1/points/preview')).toEqual([]);
  });

  it('registers exactly what was entered: the amount text, the ID as shown, the picked date', async () => {
    const { requests } = mockApi();
    const { user } = await renderPage();
    await fill(user, ERIK, '2026-03-31', '1234.56');
    await user.click(submitButton());
    await registered('TX-006');
    expect(requests.find((request) => request.path === '/api/v1/transactions')?.body).toEqual({
      id: 'TX-006',
      memberId: 'M-002',
      transactionDate: '2026-03-31',
      amount: '1234.56',
    });
  });

  it('a double click registers once', async () => {
    const { requests, db } = mockApi();
    const { user } = await renderPage();
    await fill(user, ANNA, '2026-02-20', '10');
    await user.dblClick(submitButton());
    await registered('TX-006');
    expect(requests.filter((request) => request.path === '/api/v1/transactions')).toHaveLength(1);
    expect(db.transactions).toHaveLength(6);
  });
});

describe('the register flow keeps the list and the ID suggestion right', () => {
  it('two registrations in a row, each with its own ID: the form is empty in between and the list shows both newest first', async () => {
    mockApi();
    const { user } = await renderPage();
    await fill(user, ANNA, '2026-02-20', '10', 'TX-006');
    await user.click(submitButton());
    await registered('TX-006');
    await waitFor(() => {
      expect(idInput().value).toBe('');
    });
    await fill(user, ERIK, '2026-03-10', '99.99', 'POS-7');
    await user.click(submitButton());
    await registered('POS-7');
    // Newest first by date: POS-7 (2026-03-10) heads the list, TX-006 is a February row.
    const ids = (await screen.findAllByTestId(/^transaction-row-/)).map((row) =>
      row.getAttribute('data-testid'),
    );
    expect(ids[0]).toBe('transaction-row-POS-7');
    expect(ids).toContain('transaction-row-TX-006');
    expect(ids).toHaveLength(7);
    expect(
      within(await screen.findByTestId('transaction-row-POS-7')).getByText('299'),
    ).toBeTruthy();
  });

  it('two registrations on the same day list the one registered last first', async () => {
    mockApi();
    const { user } = await renderPage();
    await fill(user, ANNA, '2026-04-02', '10', 'ZZZ-first');
    await user.click(submitButton());
    await registered('ZZZ-first');
    await waitFor(() => {
      expect(idInput().value).toBe('');
    });
    await fill(user, ANNA, '2026-04-02', '20', 'AAA-second');
    await user.click(submitButton());
    await registered('AAA-second');
    const ids = (await screen.findAllByTestId(/^transaction-row-/)).map((row) =>
      row.getAttribute('data-testid'),
    );
    // Not alphabetical, not by the text of the ID: the later registration comes first.
    expect(ids.slice(0, 2)).toEqual(['transaction-row-AAA-second', 'transaction-row-ZZZ-first']);
  });
});
