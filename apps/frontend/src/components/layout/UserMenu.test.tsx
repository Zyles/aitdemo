import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vite-plus/test';
import { avatarColorIndex } from '@/auth/roles';
import { mockApi } from '@/test/mock-api';
import { renderWithProviders } from '@/test/render';

function avatarIn(element: HTMLElement): HTMLElement {
  const avatar = element.querySelector<HTMLElement>('[data-slot="avatar"]');
  if (avatar === null) throw new Error('No avatar rendered');
  return avatar;
}

describe('user avatar menu (SPEC 13.6)', () => {
  it('sits after the theme toggle and shows initials on a deterministic palette colour', () => {
    mockApi(undefined, { signedInAs: 'anna' });
    renderWithProviders(null, { session: 'anna' });
    const topBar = screen.getByTestId('top-bar');
    const theme = within(topBar).getByTestId('theme-toggle');
    const trigger = within(topBar).getByRole('button', { name: 'Account: Anna Svensson' });
    expect(theme.compareDocumentPosition(trigger) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    const avatar = avatarIn(trigger);
    expect(avatar.textContent).toBe('AS');
    const slot = avatarColorIndex('anna');
    expect(avatar.dataset['avatarColor']).toBe(String(slot));
    const fallback = avatar.querySelector('[data-slot="avatar-fallback"]');
    expect(fallback?.classList.contains(`bg-avatar-${String(slot)}`)).toBe(true);
    expect(fallback?.classList.contains(`text-avatar-${String(slot)}-foreground`)).toBe(true);
  });

  it('shows name, username, the User badge and the linked member with its tier', async () => {
    mockApi(undefined, { signedInAs: 'anna' });
    const { user } = renderWithProviders(null, { session: 'anna' });
    await user.click(screen.getByRole('button', { name: 'Account: Anna Svensson' }));
    const menu = within(await screen.findByRole('menu'));
    expect(menu.getByText('Anna Svensson')).toBeTruthy();
    expect(menu.getByText('anna')).toBeTruthy();
    expect(menu.getByText('User').dataset['role']).toBe('MEMBER');
    await waitFor(() => {
      expect(menu.getByTestId('linked-member').textContent).toBe('M-001 · Silver');
    });
    expect(menu.getByRole('menuitem', { name: 'Sign out' })).toBeTruthy();
  });

  it('shows the Admin badge and no linked member for the admin', async () => {
    mockApi();
    const { user } = renderWithProviders(null);
    await user.click(screen.getByRole('button', { name: 'Account: Admin' }));
    const menu = within(await screen.findByRole('menu'));
    expect(menu.getByText('Admin', { selector: '[data-role]' }).dataset['role']).toBe('ADMIN');
    expect(menu.getByText('admin')).toBeTruthy();
    expect(menu.queryByTestId('linked-member')).toBeNull();
  });
});
