import { API_ERROR_CODES } from '@aitdemo/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { http } from 'msw';
import { describe, expect, it } from 'vite-plus/test';
import { queryKeys } from '@/api/queries';
import { TiersPage } from '@/pages/tiers/TiersPage';
import { validateNewTierForm, validateTierForm } from '@/pages/tiers/tier-form-schema';
import { formErrors, parse } from '@/test/form-schema';
import { apiError, apiPath, mockApi } from '@/test/mock-api';
import { renderWithProviders } from '@/test/render';
import { server } from '@/test/server';

async function openGoldDialog() {
  const result = renderWithProviders(<TiersPage />);
  await result.user.click(await screen.findByRole('button', { name: 'Edit tier Gold' }));
  const dialog = within(await screen.findByRole('dialog', { name: 'Edit tier GOLD' }));
  return { ...result, dialog, rate: dialog.getByLabelText<HTMLInputElement>(/Earn rate/) };
}

describe('validateTierForm', () => {
  it.each([
    ['1', 1000],
    ['1.5', 1500],
    ['0.25', 250],
    ['2.125', 2125],
  ])('converts the earn rate %j to %i milli', (earnRate, milli) => {
    expect(parse(validateTierForm, { name: 'Gold', earnRate })).toEqual({
      name: 'Gold',
      earnRateMilli: milli,
    });
  });

  it.each([
    ['', 'Earn rate is required'],
    ['0', 'Earn rate must be greater than 0'],
    ['1.0001', 'Earn rate must be a number such as 1.5 (at most 3 decimals)'],
    ['fast', 'Earn rate must be a number such as 1.5 (at most 3 decimals)'],
    ['1001', 'Earn rate must be at most 1000 points per SEK'],
  ])('rejects the earn rate %j', (earnRate, message) => {
    expect(formErrors(validateTierForm, { name: 'Gold', earnRate })).toEqual([message]);
  });
});

describe('TiersPage', () => {
  it('lists tiers with their rate in points per SEK', async () => {
    mockApi();
    renderWithProviders(<TiersPage />);
    expect(await screen.findByText('1.5 pts/SEK')).toBeTruthy();
    expect(screen.getByText('1 pts/SEK')).toBeTruthy();
  });

  it('edits the earn rate as a decimal and sends milli', async () => {
    const { requests } = mockApi();
    const { user, dialog, rate } = await openGoldDialog();
    expect(rate.value).toBe('1.5');
    await user.clear(rate);
    await user.type(rate, '1.75');
    await user.click(dialog.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(requests).toEqual([
      {
        method: 'PATCH',
        path: '/api/v1/tiers/GOLD',
        body: { name: 'Gold', earnRateMilli: 1750 },
        csrf: 'aitdemo',
      },
    ]);
    expect(await screen.findByText('1.75 pts/SEK')).toBeTruthy();
  });

  it('shows client validation for a bad rate', async () => {
    const { requests } = mockApi();
    const { user, dialog, rate } = await openGoldDialog();
    await user.clear(rate);
    await user.type(rate, '1,5');
    await user.click(dialog.getByRole('button', { name: 'Save changes' }));
    expect(
      await dialog.findByText('Earn rate must be a number such as 1.5 (at most 3 decimals)'),
    ).toBeTruthy();
    expect(requests).toEqual([]);
  });

  it('has a New tier button for the admin only', async () => {
    mockApi();
    renderWithProviders(<TiersPage />);
    expect(await screen.findByRole('button', { name: 'New tier' })).toBeTruthy();
  });

  it('maps a server earnRateMilli error onto the earn rate field', async () => {
    mockApi();
    server.use(
      http.patch(apiPath('/tiers/:code'), () =>
        apiError(400, API_ERROR_CODES.VALIDATION_ERROR, 'Request validation failed', {
          earnRateMilli: ['Earn rate must be at most 1000 points per SEK'],
        }),
      ),
    );
    const { user, dialog } = await openGoldDialog();
    await user.click(dialog.getByRole('button', { name: 'Save changes' }));
    expect(await dialog.findByText('Earn rate must be at most 1000 points per SEK')).toBeTruthy();
    expect(dialog.getByLabelText(/Earn rate/).getAttribute('aria-invalid')).toBe('true');
  });
});

describe('validateNewTierForm (SPEC 20.4)', () => {
  it.each([
    ['2', 2000],
    ['1.25', 1250],
    ['0.5', 500],
  ])('converts the earn rate %j to %i milli', (earnRate, milli) => {
    expect(parse(validateNewTierForm, { code: 'PLATINUM', name: 'Platinum', earnRate })).toEqual({
      code: 'PLATINUM',
      name: 'Platinum',
      earnRateMilli: milli,
    });
  });

  it.each([
    ['', 'Code is required'],
    ['   ', 'Code is required'],
    ['platinum', 'Tier code must be upper case letters, digits or _'],
    ['GOLD-1', 'Tier code must be upper case letters, digits or _'],
    ['1ST', 'Tier code must be upper case letters, digits or _'],
    ['A'.repeat(33), 'Tier code must be at most 32 characters'],
  ])('rejects the code %j', (code, message) => {
    expect(formErrors(validateNewTierForm, { code, name: 'Platinum', earnRate: '2' })).toEqual([
      message,
    ]);
  });

  it('accepts digits and _ after the first letter', () => {
    expect(parse(validateNewTierForm, { code: 'VIP_2', name: 'VIP 2', earnRate: '3' }).code).toBe(
      'VIP_2',
    );
  });
});

async function openNewTierDialog() {
  const result = renderWithProviders(<TiersPage />);
  await result.user.click(await screen.findByRole('button', { name: 'New tier' }));
  const dialog = within(await screen.findByRole('dialog', { name: 'New tier' }));
  return {
    ...result,
    dialog,
    code: dialog.getByLabelText<HTMLInputElement>('Code'),
    name: dialog.getByLabelText<HTMLInputElement>('Name'),
    rate: dialog.getByLabelText<HTMLInputElement>(/Earn rate/),
  };
}

describe('New tier dialog (SPEC 20.4)', () => {
  it('has no placeholder text in any field', async () => {
    mockApi();
    const { dialog, code, name, rate } = await openNewTierDialog();
    for (const field of [code, name, rate]) {
      expect(field.hasAttribute('placeholder')).toBe(false);
    }
    expect(dialog.getAllByRole('textbox')).toHaveLength(3);
  });

  it('creates a tier: upper-cases the code, sends the rate as milli, lists the new tier', async () => {
    const { requests, db } = mockApi();
    const { user, dialog, code, name, rate, queryClient } = await openNewTierDialog();
    // Caches that show tiers elsewhere: they must refresh so the tier is selectable at once.
    for (const key of [queryKeys.members, queryKeys.campaigns, queryKeys.dashboard]) {
      queryClient.setQueryData(key, []);
    }

    await user.type(code, 'platinum');
    expect(code.value).toBe('PLATINUM');
    await user.type(name, 'Platinum');
    await user.type(rate, '2.5');
    await user.click(dialog.getByRole('button', { name: 'Create tier' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(requests).toEqual([
      {
        method: 'POST',
        path: '/api/v1/tiers',
        body: { code: 'PLATINUM', name: 'Platinum', earnRateMilli: 2500 },
        csrf: 'aitdemo',
      },
    ]);
    expect(db.tiers.at(-1)).toEqual({
      code: 'PLATINUM',
      name: 'Platinum',
      earnRateMilli: 2500,
      sortOrder: 3,
    });
    expect(await screen.findByText('2.5 pts/SEK')).toBeTruthy();
    expect(screen.getByText('PLATINUM')).toBeTruthy();
    expect(await screen.findByText('Tier PLATINUM created')).toBeTruthy();
    for (const key of [queryKeys.members, queryKeys.campaigns, queryKeys.dashboard]) {
      expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true);
    }
  });

  it('shows the server 409 "already exists" on the Code field and keeps the dialog open', async () => {
    const { db } = mockApi();
    const { user, dialog, code, name, rate } = await openNewTierDialog();
    await user.type(code, 'GOLD');
    await user.type(name, 'Gold again');
    await user.type(rate, '3');
    await user.click(dialog.getByRole('button', { name: 'Create tier' }));

    expect(await dialog.findByText('Tier GOLD already exists')).toBeTruthy();
    expect(code.getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(code);
    expect(code.getAttribute('aria-describedby')).toContain(
      dialog.getByText('Tier GOLD already exists').id,
    );
    expect(screen.getByRole('dialog', { name: 'New tier' })).toBeTruthy();
    expect(name.value).toBe('Gold again');
    expect(db.tiers).toHaveLength(2);
  });

  it('shows another 409 (no room for a tier) as a form-level error', async () => {
    mockApi();
    server.use(
      http.post(apiPath('/tiers'), () =>
        apiError(409, API_ERROR_CODES.CONFLICT, 'Sort order would exceed 999'),
      ),
    );
    const { user, dialog, code, name, rate } = await openNewTierDialog();
    await user.type(code, 'PLATINUM');
    await user.type(name, 'Platinum');
    await user.type(rate, '2');
    await user.click(dialog.getByRole('button', { name: 'Create tier' }));
    expect((await dialog.findByRole('alert')).textContent).toContain('Sort order would exceed 999');
    expect(code.getAttribute('aria-invalid')).toBe('false');
  });

  it('validates on the client before sending', async () => {
    const { requests } = mockApi();
    const { user, dialog, code, rate } = await openNewTierDialog();
    await user.type(code, 'GOLD-1');
    await user.type(rate, '1,5');
    await user.click(dialog.getByRole('button', { name: 'Create tier' }));
    expect(
      await dialog.findByText('Tier code must be upper case letters, digits or _'),
    ).toBeTruthy();
    expect(dialog.getByText('Tier name is required')).toBeTruthy();
    expect(
      dialog.getByText('Earn rate must be a number such as 1.5 (at most 3 decimals)'),
    ).toBeTruthy();
    expect(requests).toEqual([]);
  });
});
