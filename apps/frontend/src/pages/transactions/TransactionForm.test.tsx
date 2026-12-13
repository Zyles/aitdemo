import { API_ERROR_CODES, formatSek, MAX_AMOUNT_MINOR } from '@aitdemo/shared';
import { screen, waitFor, within } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';
import { http } from 'msw';
import { describe, expect, it } from 'vite-plus/test';
import { TransactionsPage } from '@/pages/transactions/TransactionsPage';
import { datePickerTrigger, pickDate } from '@/test/date-picker';
import { apiError, apiPath, mockApi } from '@/test/mock-api';
import { renderWithProviders } from '@/test/render';
import { server } from '@/test/server';

function idInput(): HTMLInputElement {
  return screen.getByLabelText<HTMLInputElement>('Transaction ID');
}
function dateTrigger(): HTMLElement {
  return datePickerTrigger('Date');
}
function amountInput(): HTMLInputElement {
  return screen.getByLabelText<HTMLInputElement>('Amount (SEK)');
}
function submitButton(): HTMLElement {
  return screen.getByRole('button', { name: 'Register transaction' });
}
function preview(): HTMLElement {
  return screen.getByTestId('points-preview');
}

async function renderPage() {
  const result = renderWithProviders(<TransactionsPage previewDebounceMs={10} />);
  // The form is usable once the list (and with it the members) has loaded.
  await screen.findByTestId('transaction-row-TX-005');
  return result;
}

async function chooseMember(user: UserEvent, optionName: RegExp) {
  await user.click(screen.getByRole('button', { name: /^Member: / }));
  await user.click(await screen.findByRole('option', { name: optionName }));
}

async function fillForm(
  user: UserEvent,
  values: { member: RegExp; id?: string; date: string; amount: string },
) {
  await chooseMember(user, values.member);
  // The shop's own ID is typed, never prefilled. Default: a fresh one.
  await user.clear(idInput());
  await user.type(idInput(), values.id ?? 'TX-006');
  await pickDate(user, 'Date', values.date);
  await user.type(amountInput(), values.amount);
}

describe('TransactionForm', () => {
  it('shows the immutability note under the register form', async () => {
    mockApi();
    await renderPage();
    expect(screen.getByTestId('immutability-note').textContent).toBe(
      "Transactions can't be edited or deleted. To correct an amount, register a new transaction.",
    );
  });

  it('does not prefill the transaction ID: the shop types its own, with a hint and no placeholder', async () => {
    mockApi();
    const { user } = await renderPage();
    expect(idInput().value).toBe('');
    expect(idInput().hasAttribute('placeholder')).toBe(false);
    expect(
      screen.getByText(
        'The shop’s own ID for this purchase. Registering the same ID again does not award points twice.',
      ),
    ).toBeTruthy();
    await user.type(idInput(), 'POS-17-88231');
    expect(idInput().value).toBe('POS-17-88231');
  });

  it('shows the shared validation messages and does not submit', async () => {
    const { requests } = mockApi();
    const { user } = await renderPage();
    await user.type(amountInput(), '1.234');
    await user.click(submitButton());

    expect(await screen.findByText('Transaction ID is required')).toBeTruthy();
    expect(screen.getByText('Member is required')).toBeTruthy();
    const member = screen.getByRole('button', { name: /^Member: / });
    expect(member.getAttribute('aria-invalid')).toBe('true');
    expect(member.getAttribute('aria-describedby')).toContain(
      screen.getByText('Member is required').id,
    );
    expect(screen.getByText('Date is required')).toBeTruthy();
    expect(dateTrigger().getAttribute('aria-invalid')).toBe('true');
    expect(
      screen.getByText(
        'Enter an amount in SEK using digits and at most 2 decimals, for example 99.99',
      ),
    ).toBeTruthy();
    expect(idInput().getAttribute('aria-invalid')).toBe('true');

    await user.clear(amountInput());
    await user.type(amountInput(), '0');
    await user.type(idInput(), 'TX 1');
    await user.click(submitButton());
    expect(await screen.findByText('Amount must be greater than 0')).toBeTruthy();
    expect(
      screen.getByText(
        'Transaction ID may only use letters, digits and the characters . _ : / - (no spaces), and must start with a letter or digit',
      ),
    ).toBeTruthy();
    expect(requests.filter((request) => request.path === '/api/v1/transactions')).toEqual([]);
  });

  it('registers a transaction, shows a toast, refreshes the list and resets the form', async () => {
    const { requests } = mockApi();
    const { user } = await renderPage();
    await screen.findByTestId('transaction-row-TX-005');

    await fillForm(user, { member: /M-002/, date: '2026-03-15', amount: '200.50' });
    await user.click(submitButton());

    expect(await screen.findByText('Transaction TX-006 registered')).toBeTruthy();
    expect(screen.getByText('M-002 earned 601 points on 200.50 SEK.')).toBeTruthy();
    const row = await screen.findByTestId('transaction-row-TX-006');
    expect(row.textContent).toContain('200.50\u00a0SEK');
    expect(within(row).getByText('601')).toBeTruthy();

    await waitFor(() => {
      expect(idInput().value).toBe('');
    });
    expect(amountInput().value).toBe('');
    expect(dateTrigger().textContent).toBe('Pick a date');
    expect(screen.getByRole('button', { name: /^Member: / }).textContent).toContain(
      'Select a member',
    );
    expect(requests.find((request) => request.path === '/api/v1/transactions')?.body).toEqual({
      id: 'TX-006',
      memberId: 'M-002',
      transactionDate: '2026-03-15',
      amount: '200.50',
    });
  });

  it('maps server fieldErrors onto the matching fields', async () => {
    mockApi();
    server.use(
      http.post(apiPath('/transactions'), () =>
        apiError(400, API_ERROR_CODES.VALIDATION_ERROR, 'Request validation failed', {
          memberId: ['Member does not exist'],
          amount: [`Amount must be at most ${formatSek(MAX_AMOUNT_MINOR)}`],
          _form: ['Something else went wrong'],
        }),
      ),
    );
    const { user } = await renderPage();
    await fillForm(user, { member: /M-001/, date: '2026-02-20', amount: '75' });
    await user.click(submitButton());

    expect(await screen.findByText('Member does not exist')).toBeTruthy();
    // The NBSP before SEK is normalised to a space by the text matcher.
    expect(screen.getByText('Amount must be at most 10,000,000 SEK')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe('Something else went wrong');
    expect(amountInput().getAttribute('aria-invalid')).toBe('true');
    expect(amountInput().value).toBe('75');
  });

  it('shows the currency as a fixed SEK suffix after the amount field (SPEC 13.4)', async () => {
    mockApi();
    await renderPage();
    const suffix = screen.getByTestId('amount-suffix');
    expect(suffix.textContent).toBe('SEK');
    expect(suffix.getAttribute('aria-hidden')).toBe('true');
    // The suffix sits after the input inside the same wrapper; the label still names the unit.
    expect(amountInput().nextElementSibling).toBe(suffix);
    expect(amountInput().classList.contains('pr-12')).toBe(true);
  });

  it('leaves the amount field without a placeholder', async () => {
    mockApi();
    await renderPage();
    expect(amountInput().hasAttribute('placeholder')).toBe(false);
  });

  it('previews the points without a campaign', async () => {
    mockApi();
    const { user } = await renderPage();
    expect(preview().textContent).toContain('Choose a member, a date and an amount');

    await fillForm(user, { member: /M-002/, date: '2026-02-15', amount: '99' });

    await waitFor(() => {
      expect(within(preview()).getByTestId('preview-points').textContent).toBe('148');
    });
    expect(preview().textContent).toContain('1.5 pts/SEK');
    expect(preview().textContent).toContain('None');
    expect(preview().getAttribute('aria-live')).toBe('polite');
  });
});

const posts = (requests: { path: string; method: string }[]) =>
  requests.filter(
    (request) => request.path === '/api/v1/transactions' && request.method === 'POST',
  );

/** Fill and submit one registration. */
async function register(
  user: UserEvent,
  values: { id: string; member: RegExp; date: string; amount: string },
) {
  await fillForm(user, values);
  await user.click(submitButton());
}

describe('TransactionForm: the transaction ID is an idempotency key (SPEC 22)', () => {
  it('registering the same ID with the same details again adds nothing and says so', async () => {
    const { db, requests } = mockApi();
    const { user } = await renderPage();
    const same = { id: 'POS-100', member: /M-002/, date: '2026-03-15', amount: '200.50' };

    await register(user, same);
    expect((await screen.findAllByText('Transaction POS-100 registered')).length).toBeGreaterThan(
      0,
    );
    expect(db.transactions).toHaveLength(6);
    await waitFor(() => {
      expect(idInput().value).toBe('');
    });

    await register(user, same);
    expect(
      (
        await screen.findAllByText(
          'Transaction POS-100 was already registered. No points were added.',
        )
      ).length,
    ).toBeGreaterThan(0);
    // Two requests were sent, one row exists, and the form is empty again.
    expect(posts(requests)).toHaveLength(2);
    expect(db.transactions).toHaveLength(6);
    expect(screen.getAllByTestId(/^transaction-row-/)).toHaveLength(6);
    expect(screen.getAllByTestId('transaction-row-POS-100')).toHaveLength(1);
    await waitFor(() => {
      expect(idInput().value).toBe('');
    });
    expect(amountInput().value).toBe('');
  });

  it.each([
    ['another amount', { member: /M-001/, date: '2026-02-20', amount: '101' }],
    ['another member', { member: /M-002/, date: '2026-02-20', amount: '100' }],
    ['another date', { member: /M-001/, date: '2026-02-21', amount: '100' }],
  ])(
    'refuses the same ID with %s, on the field, and keeps what was typed',
    async (_name, other) => {
      const { db } = mockApi();
      const { user } = await renderPage();
      await register(user, { id: 'POS-9', member: /M-001/, date: '2026-02-20', amount: '100' });
      await screen.findAllByText('Transaction POS-9 registered');
      await waitFor(() => {
        expect(idInput().value).toBe('');
      });

      await register(user, { id: 'POS-9', ...other });
      expect(
        await screen.findByText(
          'Transaction ID POS-9 was already used for a different transaction',
        ),
      ).toBeTruthy();
      expect(idInput().getAttribute('aria-invalid')).toBe('true');
      expect(idInput().value).toBe('POS-9');
      expect(amountInput().value).toBe(other.amount);
      expect(db.transactions).toHaveLength(6);
      await waitFor(() => {
        expect(document.activeElement).toBe(idInput());
      });
    },
  );

  it('after a refused ID the form can be corrected and sent again', async () => {
    const { db } = mockApi();
    const { user } = await renderPage();
    await register(user, { id: 'TX-003', member: /M-001/, date: '2026-02-20', amount: '75' });
    await screen.findByText('Transaction ID TX-003 was already used for a different transaction');
    await user.clear(idInput());
    await user.type(idInput(), 'TX-003-B');
    await user.click(submitButton());
    expect((await screen.findAllByText('Transaction TX-003-B registered')).length).toBeGreaterThan(
      0,
    );
    expect(db.transactions).toHaveLength(6);
  });
});
