import { act, screen, within } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';
import { describe, expect, it } from 'vite-plus/test';
import { THEME_STORAGE_KEY } from '@/lib/theme';
import { setSystemPrefersDark } from '@/test/media-query';
import { mockApi } from '@/test/mock-api';
import { renderWithProviders } from '@/test/render';

function isDark(): boolean {
  return document.documentElement.classList.contains('dark');
}

async function choose(user: UserEvent, option: 'Light' | 'Dark' | 'System') {
  await user.click(screen.getByTestId('theme-toggle'));
  const menu = await screen.findByRole('menu');
  await user.click(within(menu).getByRole('menuitemradio', { name: option }));
}

describe('theme toggle in the top bar', () => {
  it('sits in the top bar and defaults to System', async () => {
    mockApi();
    const { user } = renderWithProviders(null);
    const toggle = screen.getByTestId('theme-toggle');
    expect(toggle.closest('header')).not.toBeNull();
    expect(toggle.getAttribute('aria-label')).toBe('Theme: System');
    await user.click(toggle);
    const items = within(await screen.findByRole('menu')).getAllByRole('menuitemradio');
    expect(items.map((item) => [item.textContent, item.getAttribute('aria-checked')])).toEqual([
      ['Light', 'false'],
      ['Dark', 'false'],
      ['System', 'true'],
    ]);
  });

  it('applies Dark and Light, stores the choice and keeps it after a reload', async () => {
    mockApi();
    const first = renderWithProviders(null);
    await choose(first.user, 'Dark');
    expect(isDark()).toBe(true);
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    first.unmount();

    // A fresh app instance (a reload) reads the stored choice.
    document.documentElement.classList.remove('dark');
    const second = renderWithProviders(null);
    expect(isDark()).toBe(true);
    expect(screen.getByTestId('theme-toggle').getAttribute('aria-label')).toBe('Theme: Dark');

    await choose(second.user, 'Light');
    expect(isDark()).toBe(false);
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    // Light stays light even when the system switches to dark.
    act(() => {
      setSystemPrefersDark(true);
    });
    expect(isDark()).toBe(false);
  });

  it('System follows prefers-color-scheme, also when it changes', async () => {
    mockApi();
    setSystemPrefersDark(true);
    window.localStorage.setItem(THEME_STORAGE_KEY, 'light');
    const { user } = renderWithProviders(null);
    expect(isDark()).toBe(false);

    await choose(user, 'System');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('system');
    expect(isDark()).toBe(true);
    act(() => {
      setSystemPrefersDark(false);
    });
    expect(isDark()).toBe(false);
    act(() => {
      setSystemPrefersDark(true);
    });
    expect(isDark()).toBe(true);
  });
});
