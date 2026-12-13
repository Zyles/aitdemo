import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vite-plus/test';
import {
  checkContrast,
  contrastFailures,
  contrastRatio,
  parseHexColor,
  readCustomProperties,
  readThemeProperties,
  resolveColor,
  THEMES,
  WHITE_ON_ORANGE_EXCEPTION,
} from '@/lib/contrast';

// The string form: jsdom replaces the global URL class, which fileURLToPath rejects.
const SRC = dirname(dirname(fileURLToPath(import.meta.url)));
const TOKENS_FILE = join('styles', 'tokens.css');
const tokensCss = readFileSync(join(SRC, TOKENS_FILE), 'utf8');

/** Hex colours (#rgb, #rgba, #rrggbb, #rrggbbaa) and functional colour notations. */
const COLOR_LITERAL =
  /(?<![\w&])#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/gi;

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.(?:tsx?|css)$/.test(entry.name) ? [path] : [];
  });
}

function colorLiterals(text: string): string[] {
  return [...text.matchAll(COLOR_LITERAL)].map((match) => match[0]);
}

describe('design tokens', () => {
  it('keeps raw colour values out of every src file except styles/tokens.css', () => {
    const offenders = sourceFiles(SRC)
      .map((file) => relative(SRC, file))
      .filter((file) => file !== TOKENS_FILE)
      .flatMap((file) => {
        const found = colorLiterals(readFileSync(join(SRC, file), 'utf8'));
        return found.length === 0 ? [] : [`${file.split(sep).join('/')}: ${found.join(', ')}`];
      });
    expect(offenders).toEqual([]);
  });

  it('the colour-literal guard recognises the notations it bans', () => {
    // Built from pieces so this file itself stays free of colour literals.
    const hash = '#';
    const samples = [
      `${hash}fff`,
      `${hash}F99D1C`,
      `${hash}11223344`,
      ['rgb', '(0 0 0)'].join(''),
      ['rgba', '(0,0,0,.5)'].join(''),
      ['hsl', '(0 0% 0%)'].join(''),
      ['oklch', '(0.5 0.1 40)'].join(''),
    ];
    for (const sample of samples) {
      expect(colorLiterals(`color: ${sample};`)).toHaveLength(1);
    }
    expect(colorLiterals('href="#main" id="#form-item" var(--color-bg)')).toEqual([]);
  });

  it('tokens.css does contain the colour values', () => {
    expect(colorLiterals(tokensCss).length).toBeGreaterThan(20);
  });

  it('uses the sampled logo orange (249, 157, 28) as the brand and accent 500 step', () => {
    const properties = readCustomProperties(tokensCss);
    const orange = { r: 249, g: 157, b: 28 };
    expect(resolveColor(properties, '--color-brand-500')).toEqual(orange);
    expect(resolveColor(properties, '--color-accent-500')).toEqual(orange);
    expect(resolveColor(properties, '--color-primary')).toEqual(orange);
  });

  it.each(THEMES)(
    'puts white text on the unchanged brand orange in the %s theme (owner decision)',
    (theme) => {
      const properties = readThemeProperties(tokensCss, theme);
      const white = { r: 255, g: 255, b: 255 };
      expect(resolveColor(properties, '--color-primary')).toEqual({ r: 249, g: 157, b: 28 });
      expect(resolveColor(properties, '--color-primary-foreground')).toEqual(white);
      expect(resolveColor(properties, '--color-nav-active-text')).toEqual(white);
      expect(contrastRatio(white, resolveColor(properties, '--color-primary'))).toBeCloseTo(
        2.13,
        2,
      );
    },
  );

  it('keeps Gold clearly different from the brand orange', () => {
    const properties = readCustomProperties(tokensCss);
    const gold = resolveColor(properties, '--color-tier-gold');
    const orange = resolveColor(properties, '--color-brand-500');
    const distance = Math.hypot(gold.r - orange.r, gold.g - orange.g, gold.b - orange.b);
    expect(distance).toBeGreaterThan(50);
  });

  it.each(THEMES)('meets WCAG AA for every listed token pair in the %s theme', (theme) => {
    const failures = contrastFailures(checkContrast(tokensCss, theme)).map(
      (result) => `${result.label}: ${result.ratio.toFixed(2)} < ${String(result.minimum)}`,
    );
    expect(failures).toEqual([]);
  });

  it.each(THEMES)(
    'records white on orange as the only accepted exception in the %s theme',
    (theme) => {
      const accepted = checkContrast(tokensCss, theme).filter((result) => result.accepted);
      expect(accepted.map((result) => result.label)).toEqual([
        'primary button text (white on orange 500)',
        'primary button hover (white on orange 400)',
        'sidebar active item (white on orange)',
        'sidebar active item on hover',
      ]);
      for (const result of accepted) {
        expect(result.acceptedException).toBe(WHITE_ON_ORANGE_EXCEPTION);
        expect(result.ratio).toBeLessThan(2.2);
      }
    },
  );

  it('fails a pair below its minimum unless it is an accepted exception', () => {
    const hash = '#';
    const css = `:root { --fg: ${hash}777777; --bg: ${hash}888888; }`;
    const pair = { label: 'grey on grey', foreground: '--fg', background: '--bg', minimum: 4.5 };
    expect(contrastFailures(checkContrast(css, 'light', [pair]))).toHaveLength(1);
    expect(
      contrastFailures(
        checkContrast(css, 'light', [{ ...pair, acceptedException: 'documented reason' }]),
      ),
    ).toEqual([]);
  });

  it('reads the dark theme as :root plus the .dark block, and primitives stay the same', () => {
    const hash = '#';
    const css = `:root { --a: ${hash}111111; --b: var(--a); } .dark { --b: ${hash}eeeeee; }`;
    expect(resolveColor(readThemeProperties(css, 'light'), '--b')).toEqual({
      r: 17,
      g: 17,
      b: 17,
    });
    expect(resolveColor(readThemeProperties(css, 'dark'), '--b')).toEqual({
      r: 238,
      g: 238,
      b: 238,
    });

    const light = readThemeProperties(tokensCss, 'light');
    const dark = readThemeProperties(tokensCss, 'dark');
    const redefined = [...dark.keys()].filter((name) => dark.get(name) !== light.get(name));
    expect(redefined.length).toBeGreaterThan(10);
    // Only semantic and domain tokens change: no primitive scale step is redefined.
    expect(
      redefined.filter((name) =>
        /^--color-(?:brand|accent|neutral|slate|gold|teal|green|red|amber)-\d+$/.test(name),
      ),
    ).toEqual([]);
  });

  it('computes WCAG ratios correctly', () => {
    const black = { r: 0, g: 0, b: 0 };
    const white = { r: 255, g: 255, b: 255 };
    expect(parseHexColor(['#', '000000'].join(''))).toEqual(black);
    expect(parseHexColor(['#', 'FFFFFF'].join(''))).toEqual(white);
    expect(contrastRatio(black, white)).toBeCloseTo(21, 5);
    expect(contrastRatio(white, white)).toBe(1);
    expect(parseHexColor('teal')).toBeNull();
    expect(() => resolveColor(new Map([['--a', 'var(--b)']]), '--a')).toThrow('Unknown token --b');
    expect(() => resolveColor(new Map([['--a', 'teal']]), '--a')).toThrow('not a hex colour');
  });
});
