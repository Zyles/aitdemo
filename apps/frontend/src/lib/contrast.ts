/**
 * WCAG 2.x contrast helpers used by the token checks (src/styles/tokens.test.ts) and by
 * `scripts/contrast.ts`. They read colours from tokens.css at run time, so no colour literal
 * lives outside that file.
 */

export interface Rgb {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

const HEX_PATTERN = /^#([0-9a-f]{6})$/i;

/** Parses a six-digit hex colour (`#rrggbb`). Returns null for anything else. */
export function parseHexColor(value: string): Rgb | null {
  const match = HEX_PATTERN.exec(value.trim());
  const digits = match?.[1];
  if (digits === undefined) {
    return null;
  }
  return {
    r: Number.parseInt(digits.slice(0, 2), 16),
    g: Number.parseInt(digits.slice(2, 4), 16),
    b: Number.parseInt(digits.slice(4, 6), 16),
  };
}

function channel(value: number): number {
  const srgb = value / 255;
  return srgb <= 0.039_28 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
}

/** WCAG relative luminance (0 = black, 1 = white). */
export function relativeLuminance(color: Rgb): number {
  return 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b);
}

/** WCAG contrast ratio between two colours, from 1 to 21. */
export function contrastRatio(a: Rgb, b: Rgb): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const [light, dark] = la >= lb ? [la, lb] : [lb, la];
  return (light + 0.05) / (dark + 0.05);
}

function collectDeclarations(target: Map<string, string>, block: string): void {
  for (const match of block.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    const [, name, value] = match;
    if (name !== undefined && value !== undefined) {
      target.set(name, value.trim());
    }
  }
}

function stripComments(css: string): string {
  return css.replaceAll(/\/\*[\s\S]*?\*\//g, '');
}

/** Collects every `--name: value;` declaration from a CSS source (last one wins). */
export function readCustomProperties(css: string): Map<string, string> {
  const properties = new Map<string, string>();
  collectDeclarations(properties, stripComments(css));
  return properties;
}

export const THEMES = ['light', 'dark'] as const;
export type Theme = (typeof THEMES)[number];

/**
 * The tokens in effect for one theme: the `:root` declarations, and for `dark` the `.dark`
 * block on top (exactly what the browser sees with the `dark` class on <html>).
 */
export function readThemeProperties(css: string, theme: Theme): Map<string, string> {
  const blocks = [...stripComments(css).matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((match) => ({
    selector: (match[1] ?? '').trim(),
    body: match[2] ?? '',
  }));
  const properties = new Map<string, string>();
  for (const block of blocks.filter((candidate) => candidate.selector === ':root')) {
    collectDeclarations(properties, block.body);
  }
  if (theme === 'dark') {
    for (const block of blocks.filter((candidate) => candidate.selector === '.dark')) {
      collectDeclarations(properties, block.body);
    }
  }
  return properties;
}

/** Follows `var(--x)` references until a hex colour is reached. Throws if it cannot. */
export function resolveColor(properties: ReadonlyMap<string, string>, name: string): Rgb {
  let current = name;
  for (let depth = 0; depth < 10; depth += 1) {
    const value = properties.get(current);
    if (value === undefined) {
      throw new Error(`Unknown token ${current}`);
    }
    const reference = /^var\((--[\w-]+)\)$/.exec(value)?.[1];
    if (reference === undefined) {
      const color = parseHexColor(value);
      if (color === null) {
        throw new Error(`Token ${current} is not a hex colour: ${value}`);
      }
      return color;
    }
    current = reference;
  }
  throw new Error(`Token ${name} has too many var() hops`);
}

/** A foreground/background pair that must meet a minimum contrast ratio. */
export interface ContrastPair {
  readonly label: string;
  readonly foreground: string;
  readonly background: string;
  readonly minimum: number;
  /**
   * Set only for a documented, deliberate failure. The pair is still measured and reported,
   * but does not fail the check. Every other pair must pass.
   */
  readonly acceptedException?: string;
}

/** Body text needs 4.5:1 (WCAG AA); non-text UI such as a focus ring needs 3:1. */
export const AA_TEXT = 4.5;
export const AA_NON_TEXT = 3;

/** SPEC 13 item 1: white text on the brand orange is the owner's explicit choice. */
export const WHITE_ON_ORANGE_EXCEPTION =
  'Owner decision (SPEC 13.1): white text on the brand orange. See the README accessibility note.';

export const CONTRAST_PAIRS: readonly ContrastPair[] = [
  {
    label: 'primary button text (white on orange 500)',
    foreground: '--color-primary-foreground',
    background: '--color-primary',
    minimum: AA_TEXT,
    acceptedException: WHITE_ON_ORANGE_EXCEPTION,
  },
  {
    label: 'primary button hover (white on orange 400)',
    foreground: '--color-primary-foreground',
    background: '--color-primary-hover',
    minimum: AA_TEXT,
    acceptedException: WHITE_ON_ORANGE_EXCEPTION,
  },
  { label: 'text on bg', foreground: '--color-text', background: '--color-bg', minimum: AA_TEXT },
  {
    label: 'text on surface',
    foreground: '--color-text',
    background: '--color-surface',
    minimum: AA_TEXT,
  },
  {
    label: 'muted text on bg',
    foreground: '--color-text-muted',
    background: '--color-bg',
    minimum: AA_TEXT,
  },
  {
    label: 'muted text on surface-muted',
    foreground: '--color-text-muted',
    background: '--color-surface-muted',
    minimum: AA_TEXT,
  },
  {
    label: 'muted text on surface',
    foreground: '--color-text-muted',
    background: '--color-surface',
    minimum: AA_TEXT,
  },
  {
    label: 'text on hover rows / menu items',
    foreground: '--color-text',
    background: '--color-surface-hover',
    minimum: AA_TEXT,
  },
  {
    label: 'text on primary-subtle (points preview)',
    foreground: '--color-text',
    background: '--color-primary-subtle',
    minimum: AA_TEXT,
  },
  {
    label: 'muted text on primary-subtle (points preview)',
    foreground: '--color-text-muted',
    background: '--color-primary-subtle',
    minimum: AA_TEXT,
  },
  {
    label: 'focus ring on surface',
    foreground: '--color-focus-ring',
    background: '--color-surface',
    minimum: AA_NON_TEXT,
  },
  {
    label: 'focus ring on bg',
    foreground: '--color-focus-ring',
    background: '--color-bg',
    minimum: AA_NON_TEXT,
  },
  {
    label: 'text on inverse (ink) brand band',
    foreground: '--color-inverse-text',
    background: '--color-inverse-surface',
    minimum: AA_TEXT,
  },
  {
    label: 'muted text on inverse (ink) brand band',
    foreground: '--color-inverse-text-muted',
    background: '--color-inverse-surface',
    minimum: AA_TEXT,
  },
  {
    label: 'focus ring (inverse) on ink brand band',
    foreground: '--color-focus-ring-inverse',
    background: '--color-inverse-surface',
    minimum: AA_NON_TEXT,
  },
  {
    label: 'top bar title and icons (inverse text on the ink strip)',
    foreground: '--color-inverse-text',
    background: '--color-inverse-surface',
    minimum: AA_TEXT,
  },
  {
    label: 'top bar icon button hover / open (inverse text on inverse hover)',
    foreground: '--color-inverse-text',
    background: '--color-inverse-hover',
    minimum: AA_TEXT,
  },
  {
    label: 'top bar focus ring on a hovered icon button',
    foreground: '--color-focus-ring-inverse',
    background: '--color-inverse-hover',
    minimum: AA_NON_TEXT,
  },
  {
    label: 'sidebar nav text',
    foreground: '--color-nav-text',
    background: '--color-nav-bg',
    minimum: AA_TEXT,
  },
  {
    label: 'sidebar nav text on hover',
    foreground: '--color-nav-text',
    background: '--color-nav-hover',
    minimum: AA_TEXT,
  },
  {
    label: 'sidebar active item (white on orange)',
    foreground: '--color-nav-active-text',
    background: '--color-nav-active',
    minimum: AA_TEXT,
    acceptedException: WHITE_ON_ORANGE_EXCEPTION,
  },
  {
    label: 'sidebar active item on hover',
    foreground: '--color-nav-active-text',
    background: '--color-nav-active-hover',
    minimum: AA_TEXT,
    acceptedException: WHITE_ON_ORANGE_EXCEPTION,
  },
  {
    label: 'sidebar active edge against the sidebar surface',
    foreground: '--color-nav-active-edge',
    background: '--color-nav-bg',
    minimum: AA_NON_TEXT,
  },
  {
    label: 'tier Silver badge',
    foreground: '--color-tier-silver-foreground',
    background: '--color-tier-silver-subtle',
    minimum: AA_TEXT,
  },
  {
    label: 'tier Gold badge',
    foreground: '--color-tier-gold-foreground',
    background: '--color-tier-gold-subtle',
    minimum: AA_TEXT,
  },
  {
    label: 'campaign badge',
    foreground: '--color-campaign-foreground',
    background: '--color-campaign-subtle',
    minimum: AA_TEXT,
  },
  {
    label: 'danger text on surface',
    foreground: '--color-danger',
    background: '--color-surface',
    minimum: AA_TEXT,
  },
  {
    label: 'danger text on danger-subtle',
    foreground: '--color-danger',
    background: '--color-danger-subtle',
    minimum: AA_TEXT,
  },
  {
    label: 'danger button text',
    foreground: '--color-danger-foreground',
    background: '--color-danger',
    minimum: AA_TEXT,
  },
  {
    label: 'success text on surface',
    foreground: '--color-success',
    background: '--color-surface',
    minimum: AA_TEXT,
  },
  {
    label: 'success text on success-subtle',
    foreground: '--color-success',
    background: '--color-success-subtle',
    minimum: AA_TEXT,
  },
  {
    label: 'warning text on surface',
    foreground: '--color-warning',
    background: '--color-surface',
    minimum: AA_TEXT,
  },
  {
    label: 'secondary button text',
    foreground: '--color-secondary-foreground',
    background: '--color-secondary',
    minimum: AA_TEXT,
  },
  {
    label: 'secondary button hover',
    foreground: '--color-secondary-foreground',
    background: '--color-secondary-hover',
    minimum: AA_TEXT,
  },
  ...[1, 2, 3, 4, 5].map((n): ContrastPair => ({
    label: `dashboard chart colour ${String(n)} against the card surface`,
    foreground: `--color-chart-${String(n)}`,
    background: '--color-surface',
    minimum: AA_NON_TEXT,
  })),
  ...[1, 2, 3, 4].map((n): ContrastPair => ({
    label: `avatar ${String(n)} initials`,
    foreground: `--color-avatar-${String(n)}-foreground`,
    background: `--color-avatar-${String(n)}`,
    minimum: AA_TEXT,
  })),
];

export interface ContrastResult extends ContrastPair {
  readonly theme: Theme;
  readonly ratio: number;
  /** The ratio meets the minimum. */
  readonly passes: boolean;
  /** Below the minimum, but a documented accepted exception. */
  readonly accepted: boolean;
}

/** Computes every pair in `pairs` for `theme` against the tokens declared in `css`. */
export function checkContrast(
  css: string,
  theme: Theme = 'light',
  pairs: readonly ContrastPair[] = CONTRAST_PAIRS,
): ContrastResult[] {
  const properties = readThemeProperties(css, theme);
  return pairs.map((pair) => {
    const ratio = contrastRatio(
      resolveColor(properties, pair.foreground),
      resolveColor(properties, pair.background),
    );
    const passes = ratio >= pair.minimum;
    return {
      ...pair,
      theme,
      ratio,
      passes,
      accepted: !passes && pair.acceptedException !== undefined,
    };
  });
}

/** Pairs that fail and are not an accepted exception: must be empty. */
export function contrastFailures(results: readonly ContrastResult[]): ContrastResult[] {
  return results.filter((result) => !result.passes && !result.accepted);
}
