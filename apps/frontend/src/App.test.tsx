import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vite-plus/test';
import { NAV_ITEMS, navItemsForRole, pageTitle } from '@/components/layout/nav-items';
import { mockApi } from '@/test/mock-api';
import { renderWithProviders } from '@/test/render';

function sidebar(): HTMLElement {
  const element = document.querySelector<HTMLElement>('[data-slot="sidebar"]');
  if (element === null) throw new Error('No sidebar rendered');
  return element;
}

function navLabels(): string[] {
  const nav = within(screen.getByRole('navigation', { name: 'Main' }));
  return nav.getAllByRole('link').map((link) => link.textContent);
}

describe('app shell (sidebar layout)', () => {
  it('shows the logo in the sidebar and navigates between the admin pages', async () => {
    mockApi();
    const { user } = renderWithProviders(null);
    const side = within(sidebar());
    expect(side.getByRole('img', { name: 'awardit' }).getAttribute('src')).toBe('/logo.svg');

    const nav = within(screen.getByRole('navigation', { name: 'Main' }));
    expect(navLabels()).toEqual(['Dashboard', 'Transactions', 'Members', 'Campaigns', 'Tiers']);
    expect(screen.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeTruthy();
    const home = nav.getByRole('link', { name: 'Dashboard' });
    expect(home.getAttribute('aria-current')).toBe('page');
    expect(home.getAttribute('data-active')).toBe('true');

    async function visit(label: string) {
      await user.click(nav.getByRole('link', { name: label }));
      expect(await screen.findByRole('heading', { level: 1, name: label })).toBeTruthy();
      expect(nav.getByRole('link', { name: label }).getAttribute('data-active')).toBe('true');
    }
    await visit('Transactions');
    await visit('Members');
    await visit('Campaigns');
    await visit('Tiers');
    expect(home.getAttribute('data-active')).toBe('false');
  });

  it('has a top bar trigger that collapses the sidebar to the icon rail', async () => {
    mockApi();
    const { user } = renderWithProviders(null);
    const trigger = screen.getByRole('button', { name: 'Toggle navigation' });
    expect(sidebar().getAttribute('data-state')).toBe('expanded');
    await user.click(trigger);
    await waitFor(() => {
      expect(sidebar().getAttribute('data-state')).toBe('collapsed');
    });
    expect(sidebar().getAttribute('data-collapsible')).toBe('icon');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
  });

  it('draws the top bar as one ink strip with the brand band (same token, height, border)', () => {
    mockApi();
    renderWithProviders(null);
    const topBar = screen.getByTestId('top-bar');
    const band = within(screen.getByTestId('brand-band')).getByRole('link', { name: /Home/ });
    const strip = ['bg-inverse', 'h-14', 'border-b', 'border-inverse-border'];
    for (const element of [topBar, band]) {
      expect(strip.every((name) => element.classList.contains(name))).toBe(true);
      expect(element.getAttribute('data-surface')).toBe('inverse');
      expect(element.classList.contains('text-inverse-foreground')).toBe(true);
    }
    // Icon buttons in the top bar use the inverse variant, not the light-surface ghost style.
    for (const button of within(topBar).getAllByRole('button')) {
      expect(button.className).toContain('hover:bg-inverse-hover');
      expect(button.className).not.toContain('hover:bg-accent');
    }
    expect(within(topBar).getByRole('heading', { level: 1 }).textContent).toBe('Dashboard');
  });

  it('holds, left to right: trigger and title, then the theme toggle and the avatar', () => {
    mockApi();
    renderWithProviders(null);
    const buttons = within(screen.getByTestId('top-bar')).getAllByRole('button');
    expect(buttons.map((button) => button.getAttribute('aria-label'))).toEqual([
      null,
      'Theme: System',
      'Account: Admin',
    ]);
    expect(buttons[0]?.textContent).toContain('Toggle navigation');
  });

  it('shows exactly one avatar, in the top bar, and no user block in the sidebar (SPEC 20.3)', () => {
    mockApi();
    renderWithProviders(null);
    const avatars = document.querySelectorAll('[data-slot="avatar"]');
    expect(avatars).toHaveLength(1);
    expect(screen.getByTestId('top-bar').contains(avatars[0] ?? null)).toBe(true);
    expect(sidebar().querySelector('[data-slot="avatar"]')).toBeNull();
    expect(sidebar().querySelector('[data-slot="sidebar-footer"]')).toBeNull();
    expect(within(sidebar()).queryByText('Admin')).toBeNull();
    expect(screen.queryByText(/Demo mode/)).toBeNull();
  });

  it('shows a not-found page for unknown routes', () => {
    mockApi();
    renderWithProviders(null, { route: '/nope' });
    expect(screen.getByRole('heading', { level: 1, name: 'Page not found' })).toBeTruthy();
  });
});

describe('nav items', () => {
  it('filters the items by role (SPEC 12)', () => {
    expect(navItemsForRole('ADMIN').map((item) => item.label)).toEqual([
      'Dashboard',
      'Transactions',
      'Members',
      'Campaigns',
      'Tiers',
    ]);
    expect(navItemsForRole('MEMBER').map((item) => item.label)).toEqual([
      'Dashboard',
      'My transactions',
      'Campaigns',
      'Rates',
    ]);
    const adminOnly = NAV_ITEMS.filter((item) => !item.roles.includes('MEMBER'));
    expect(navItemsForRole('MEMBER', adminOnly)).toEqual([]);
  });

  it('derives the top bar title from the route and the role', () => {
    expect(pageTitle('/', 'ADMIN')).toBe('Dashboard');
    expect(pageTitle('/campaigns', 'ADMIN')).toBe('Campaigns');
    expect(pageTitle('/tiers', 'ADMIN')).toBe('Tiers');
    expect(pageTitle('/tiers', 'MEMBER')).toBe('Rates');
    expect(pageTitle('/my-transactions', 'MEMBER')).toBe('My transactions');
    expect(pageTitle('/nope', 'ADMIN')).toBe('Page not found');
  });
});
