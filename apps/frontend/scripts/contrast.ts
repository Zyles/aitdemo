/**
 * Prints the WCAG contrast ratio of every token pair in CONTRAST_PAIRS for the light and the dark
 * theme, read from tokens.css. Run with `pnpm --filter @aitdemo/frontend contrast` (Node strips
 * the types natively). Accepted exceptions (white on the brand orange, an owner decision) are
 * reported as "ACCEPTED"; any other pair below its minimum is "FAIL" and exits with code 1.
 */
import { readFileSync } from 'node:fs';
import { checkContrast, contrastFailures, THEMES } from '../src/lib/contrast.ts';

const css = readFileSync(new URL('../src/styles/tokens.css', import.meta.url), 'utf8');

let failed = false;
for (const theme of THEMES) {
  console.log(`\n${theme} theme`);
  const results = checkContrast(css, theme);
  for (const result of results) {
    const status = result.passes ? 'ok      ' : result.accepted ? 'ACCEPTED' : 'FAIL    ';
    console.log(
      `${status} ${result.ratio.toFixed(2).padStart(5)}:1 (min ${String(result.minimum)}) ${result.label}`,
    );
  }
  const accepted = results.filter((result) => result.accepted);
  if (accepted.length > 0) {
    console.log(
      `  accepted exceptions: ${String(accepted.length)} (${accepted[0]?.acceptedException ?? ''})`,
    );
  }
  failed ||= contrastFailures(results).length > 0;
}

if (failed) {
  process.exitCode = 1;
}
