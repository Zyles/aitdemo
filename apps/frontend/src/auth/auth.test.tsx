import { API_ERROR_CODES, INVALID_LOGIN_MESSAGE } from '@aitdemo/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { http } from 'msw';
import { describe, expect, it } from 'vite-plus/test';
import { redirectTarget } from '@/auth/guards';
import { avatarColorIndex, DEMO_ACCOUNTS, initials, roleLabel } from '@/auth/roles';
import { apiError, apiPath, mockApi } from '@/test/mock-api';
import { renderWithProviders } from '@/test/render';
import { server } from '@/test/server';

function usernameInput(): HTMLInputElement {
  return screen.getByLabelText<HTMLInputElement>('Username');
}
function passwordInput(): HTMLInputElement {
  return screen.getByLabelText<HTMLInputElement>('Password');
}
function signInButton(): HTMLElement {
  return screen.getByRole('button', { name: 'Sign in' });
}
function navLabels(): string[] {
  const nav = within(screen.getByRole('navigation', { name: 'Main' }));
  return nav.getAllByRole('link').map((link) => link.textContent);
}

describe('login page', () => {
  it('shows the logo on the ink band, no sidebar, and the demo accounts', () => {
    mockApi(undefined, { signedInAs: null });
    renderWithProviders(null, { route: '/login', session: null });
    expect(screen.getByRole('heading', { level: 1, name: 'Sign in' })).toBeTruthy();
    const band = screen.getByTestId('login-band');
    expect(band.classList.contains('bg-inverse')).toBe(true);
    expect(within(band).getByRole('img', { name: 'awardit' })).toBeTruthy();
    expect(document.querySelector('[data-slot="sidebar"]')).toBeNull();
    for (const account of DEMO_ACCOUNTS) {
      expect(screen.getByRole('button', { name: `Fill in ${account.username}` })).toBeTruthy();
    }
    expect(passwordInput().type).toBe('password');
  });

  it('fills in a demo account with one click and signs in to the dashboard', async () => {
    const { requests } = mockApi(undefined, { signedInAs: null });
    const { user, router } = renderWithProviders(null, { route: '/login', session: null });

    await user.click(screen.getByRole('button', { name: 'Fill in anna' }));
    expect(usernameInput().value).toBe('anna');
    expect(passwordInput().value).toBe('anna123');
    await user.click(signInButton());

    expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeTruthy();
    expect(router.state.location.pathname).toBe('/');
    expect(requests.find((request) => request.path === '/api/v1/auth/login')).toEqual({
      method: 'POST',
      path: '/api/v1/auth/login',
      body: { username: 'anna', password: 'anna123' },
      csrf: 'aitdemo',
    });
    expect(navLabels()).toEqual(['Dashboard', 'My transactions', 'Campaigns', 'Rates']);
  });

  it('shows one message for a wrong login and keeps the user on the form', async () => {
    mockApi(undefined, { signedInAs: null });
    const { user, router } = renderWithProviders(null, { route: '/login', session: null });

    await user.type(usernameInput(), 'admin');
    await user.type(passwordInput(), 'wrong');
    await user.click(signInButton());

    expect((await screen.findByRole('alert')).textContent).toBe(INVALID_LOGIN_MESSAGE);
    expect(router.state.location.pathname).toBe('/login');
    expect(passwordInput().value).toBe('');
    expect(usernameInput().value).toBe('admin');

    // An unknown user gets exactly the same message.
    await user.clear(usernameInput());
    await user.type(usernameInput(), 'nobody');
    await user.type(passwordInput(), 'whatever');
    await user.click(signInButton());
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toBe(INVALID_LOGIN_MESSAGE);
    });
  });

  it('validates empty fields before calling the server', async () => {
    const { requests } = mockApi(undefined, { signedInAs: null });
    const { user } = renderWithProviders(null, { route: '/login', session: null });
    await user.click(signInButton());
    expect(await screen.findByText('Username is required')).toBeTruthy();
    expect(screen.getByText('Password is required')).toBeTruthy();
    expect(requests).toEqual([]);
  });

  it('sends a signed-in user on to the dashboard', async () => {
    mockApi();
    const { router } = renderWithProviders(null, { route: '/login' });
    expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeTruthy();
    expect(router.state.location.pathname).toBe('/');
  });
});

describe('route guards', () => {
  it('sends a signed-out user to /login and back to the intended page after login', async () => {
    mockApi(undefined, { signedInAs: null });
    const { user, router } = renderWithProviders(null, { route: '/members', session: null });
    expect(await screen.findByRole('heading', { level: 1, name: 'Sign in' })).toBeTruthy();
    expect(router.state.location.pathname).toBe('/login');

    await user.click(screen.getByRole('button', { name: 'Fill in admin' }));
    await user.click(signInButton());
    expect(await screen.findByRole('heading', { level: 1, name: 'Members' })).toBeTruthy();
    expect(router.state.location.pathname).toBe('/members');
  });

  it('loads the session from GET /auth/me at start', async () => {
    mockApi(undefined, { signedInAs: 'erik' });
    renderWithProviders(null, { route: '/', loadSession: true });
    expect(screen.getByText('Checking your session…')).toBeTruthy();
    expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Account: Erik Lindqvist' })).toBeTruthy();
  });

  it('treats a 401 from /auth/me as signed out', async () => {
    mockApi(undefined, { signedInAs: null });
    const { router } = renderWithProviders(null, { route: '/', loadSession: true });
    expect(await screen.findByRole('heading', { level: 1, name: 'Sign in' })).toBeTruthy();
    expect(router.state.location.pathname).toBe('/login');
  });

  it('shows an error with retry when the session check itself fails', async () => {
    mockApi(undefined, { signedInAs: 'admin' });
    server.use(
      http.get(
        apiPath('/auth/me'),
        () => apiError(500, API_ERROR_CODES.INTERNAL, 'Database unavailable'),
        { once: true },
      ),
    );
    const { user } = renderWithProviders(null, { route: '/', loadSession: true });
    expect(await screen.findByText('Could not check your session')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeTruthy();
  });

  it.each([['/transactions'], ['/members']])(
    'sends a member user away from the admin page %s to the dashboard',
    async (route) => {
      mockApi(undefined, { signedInAs: 'anna' });
      const { router } = renderWithProviders(null, { route, session: 'anna' });
      expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeTruthy();
      expect(router.state.location.pathname).toBe('/');
    },
  );

  it('sends an admin away from the member page /my-transactions', async () => {
    mockApi();
    const { router } = renderWithProviders(null, { route: '/my-transactions' });
    expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeTruthy();
    expect(router.state.location.pathname).toBe('/');
  });

  it('clears the session and returns to /login when any request answers 401', async () => {
    const api = mockApi();
    const { user, router, queryClient } = renderWithProviders(null, { route: '/tiers' });
    expect(await screen.findByText('Gold')).toBeTruthy();

    // The server forgets the session (expired); the next request gets 401.
    api.session.user = null;
    await user.click(
      within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', {
        name: 'Members',
      }),
    );
    expect(await screen.findByRole('heading', { level: 1, name: 'Sign in' })).toBeTruthy();
    expect(router.state.location.pathname).toBe('/login');
    // Cached data of the old session is gone.
    expect(queryClient.getQueryData(['tiers'])).toBeUndefined();
  });
});

describe('sign out', () => {
  it('posts /auth/logout with the CSRF header and returns to /login', async () => {
    const { requests, session } = mockApi();
    const { user, router } = renderWithProviders(null, { route: '/' });
    await user.click(screen.getByRole('button', { name: 'Account: Admin' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Sign out' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Sign in' })).toBeTruthy();
    expect(router.state.location.pathname).toBe('/login');
    expect(requests.at(-1)).toEqual({
      method: 'POST',
      path: '/api/v1/auth/logout',
      body: undefined,
      csrf: 'aitdemo',
    });
    expect(session.user).toBeNull();
  });
});

describe('role-filtered sidebar', () => {
  it('shows the member items, and the member user only in the top bar avatar', async () => {
    mockApi(undefined, { signedInAs: 'anna' });
    renderWithProviders(null, { session: 'anna' });
    expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeTruthy();
    expect(navLabels()).toEqual(['Dashboard', 'My transactions', 'Campaigns', 'Rates']);
    const topBar = within(screen.getByTestId('top-bar'));
    expect(topBar.getByRole('button', { name: 'Account: Anna Svensson' })).toBeTruthy();
    expect(document.querySelectorAll('[data-slot="avatar"]')).toHaveLength(1);
    const side = document.querySelector<HTMLElement>('[data-slot="sidebar"]');
    expect(side === null ? null : within(side).queryByText('Anna Svensson')).toBeNull();
  });
});

describe('auth helpers', () => {
  it('labels roles as Admin and User', () => {
    expect(roleLabel('ADMIN')).toBe('Admin');
    expect(roleLabel('MEMBER')).toBe('User');
  });

  it('makes initials from the display name', () => {
    expect(initials('Anna Svensson')).toBe('AS');
    expect(initials('Admin')).toBe('A');
    expect(initials('  Karl  Johan  Berg ')).toBe('KB');
  });

  it('picks the same avatar colour for the same username', () => {
    expect(avatarColorIndex('admin')).toBe(avatarColorIndex('admin'));
    const slots = DEMO_ACCOUNTS.map((account) => avatarColorIndex(account.username));
    expect(slots.every((slot) => slot >= 1 && slot <= 4)).toBe(true);
    expect(new Set(slots).size).toBe(3);
  });

  it('only redirects back to app paths after login', () => {
    expect(redirectTarget({ from: '/members?x=1' })).toBe('/members?x=1');
    expect(redirectTarget({ from: '//evil.example' })).toBe('/');
    expect(redirectTarget({ from: 'https://evil.example' })).toBe('/');
    expect(redirectTarget({ from: '/login' })).toBe('/');
    expect(redirectTarget(null)).toBe('/');
    expect(redirectTarget({ from: 42 })).toBe('/');
  });
});
