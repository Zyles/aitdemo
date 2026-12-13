import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInThisContext } from 'node:vm';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { isDarkTheme, readThemePreference, THEME_STORAGE_KEY } from '@/lib/theme';
import { setSystemPrefersDark } from '@/test/media-query';

// apps/frontend/index.html (the string form: jsdom replaces the global URL class).
const INDEX_HTML = join(dirname(dirname(dirname(fileURLToPath(import.meta.url)))), 'index.html');

/** The inline `<script id="theme-init">` from index.html, run exactly as the browser would. */
function runThemeInitScript(): void {
  const html = readFileSync(INDEX_HTML, 'utf8');
  const code = /<script id="theme-init">([\s\S]*?)<\/script>/.exec(html)?.[1];
  if (code === undefined) throw new Error('index.html has no theme-init script');
  runInThisContext(code);
}

function isDark(): boolean {
  return document.documentElement.classList.contains('dark');
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('theme init script in index.html (before first paint)', () => {
  it.each([
    { stored: 'dark', systemDark: false, dark: true },
    { stored: 'light', systemDark: true, dark: false },
    { stored: 'system', systemDark: true, dark: true },
    { stored: 'system', systemDark: false, dark: false },
    { stored: null, systemDark: true, dark: true },
    { stored: null, systemDark: false, dark: false },
    { stored: 'purple', systemDark: true, dark: true },
  ])('stored $stored, system dark $systemDark -> dark $dark', ({ stored, systemDark, dark }) => {
    if (stored !== null) window.localStorage.setItem(THEME_STORAGE_KEY, stored);
    setSystemPrefersDark(systemDark);
    document.documentElement.classList.toggle('dark', !dark);

    runThemeInitScript();

    expect(isDark()).toBe(dark);
    // Same rule as the app code that takes over after load.
    expect(isDarkTheme(readThemePreference(), systemDark)).toBe(dark);
  });

  it('falls back to light without throwing when storage is blocked', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    document.documentElement.classList.add('dark');
    expect(runThemeInitScript).not.toThrow();
    expect(isDark()).toBe(false);
    expect(readThemePreference()).toBe('system');
  });

  it('runs in <head>, before the app bundle', () => {
    const html = readFileSync(INDEX_HTML, 'utf8');
    const head = html.slice(0, html.indexOf('</head>'));
    expect(head).toContain('<script id="theme-init">');
    expect(html.indexOf('theme-init')).toBeLessThan(html.indexOf('src="/src/main.tsx"'));
  });
});
