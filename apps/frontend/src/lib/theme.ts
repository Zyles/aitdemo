/**
 * Light / Dark / System theme (SPEC 13 item 5). The preference is stored in localStorage under
 * `theme`; the resolved theme is the `dark` class on <html>, which switches the `.dark` token
 * block in styles/tokens.css. index.html has a tiny inline copy of `isDarkTheme` that sets the
 * class before the first paint (no flash of the wrong theme); src/lib/theme.test.ts runs that
 * inline script to keep the two in step.
 */

export const THEME_STORAGE_KEY = 'theme';
export const THEME_PREFERENCES = ['light', 'dark', 'system'] as const;
export type ThemePreference = (typeof THEME_PREFERENCES)[number];
export const DEFAULT_THEME_PREFERENCE: ThemePreference = 'system';
export const DARK_MEDIA_QUERY = '(prefers-color-scheme: dark)';

export function isThemePreference(value: unknown): value is ThemePreference {
  return THEME_PREFERENCES.some((preference) => preference === value);
}

/** The stored preference; System when nothing (or something unknown) is stored. */
export function readThemePreference(): ThemePreference {
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isThemePreference(stored) ? stored : DEFAULT_THEME_PREFERENCE;
  } catch {
    // Storage blocked (privacy mode): fall back to following the system.
    return DEFAULT_THEME_PREFERENCE;
  }
}

export function saveThemePreference(preference: ThemePreference): void {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    // Storage blocked: the choice still applies for this page view.
  }
}

/** Dark when chosen, or when following a system that prefers dark. */
export function isDarkTheme(preference: ThemePreference, prefersDark: boolean): boolean {
  return preference === 'dark' || (preference === 'system' && prefersDark);
}

export function systemPrefersDark(): boolean {
  return window.matchMedia(DARK_MEDIA_QUERY).matches;
}

export function applyTheme(
  preference: ThemePreference,
  prefersDark: boolean = systemPrefersDark(),
): void {
  document.documentElement.classList.toggle('dark', isDarkTheme(preference, prefersDark));
}
