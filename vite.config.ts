import { defineConfig } from 'vite-plus';

/**
 * Workspace-root Vite+ config.
 *
 * `vp check` (each package's `lint` script, run by `pnpm lint` through turbo) always uses the
 * `lint` and `fmt` blocks from THIS file, even when it runs inside a package. Package-specific
 * lint/format settings go into `overrides` below, never into a package's own vite.config.ts
 * (nested lint/fmt configs are ignored by Vite+).
 *
 * Tests and builds are configured per package (`test` / `pack` / Vite blocks in
 * `<package>/vite.config.ts`); turbo (`turbo.json`) orchestrates and caches them.
 */
export default defineConfig({
  fmt: {
    singleQuote: true,
    semi: true,
    printWidth: 100,
    trailingComma: 'all',
    ignorePatterns: [
      '**/dist/**',
      '**/coverage/**',
      '**/.turbo/**',
      'pnpm-lock.yaml',
      'docs/SPEC.md',
      'assets/**',
    ],
  },
  lint: {
    plugins: ['eslint', 'typescript', 'unicorn', 'oxc', 'import', 'promise'],
    categories: {
      correctness: 'error',
      suspicious: 'error',
      perf: 'warn',
    },
    options: {
      // Type-aware rules (tsgolint) plus full TypeScript diagnostics, so `vp check` is also the
      // type checker for every package.
      typeAware: true,
      typeCheck: true,
      reportUnusedDisableDirectives: 'error',
    },
    ignorePatterns: ['**/dist/**', '**/coverage/**', '**/.turbo/**', '**/node_modules/**'],
    rules: {
      // --- `any` is banned (SPEC section 2) ---
      'typescript/no-explicit-any': 'error',
      'typescript/no-unsafe-argument': 'error',
      'typescript/no-unsafe-assignment': 'error',
      'typescript/no-unsafe-call': 'error',
      'typescript/no-unsafe-member-access': 'error',
      'typescript/no-unsafe-return': 'error',
      'typescript/no-unsafe-type-assertion': 'error',
      'typescript/no-unsafe-function-type': 'error',
      'typescript/no-unsafe-unary-minus': 'error',
      // `@ts-ignore` / `@ts-nocheck` banned; `@ts-expect-error` only with a description.
      'typescript/ban-ts-comment': [
        'error',
        {
          'ts-expect-error': 'allow-with-description',
          'ts-ignore': true,
          'ts-nocheck': true,
          'ts-check': false,
          minimumDescriptionLength: 10,
        },
      ],
      'typescript/prefer-ts-expect-error': 'error',

      // --- type-aware correctness ---
      'typescript/await-thenable': 'error',
      'typescript/no-floating-promises': 'error',
      'typescript/no-misused-promises': 'error',
      'typescript/only-throw-error': 'error',
      'typescript/prefer-promise-reject-errors': 'error',
      'typescript/no-base-to-string': 'error',
      'typescript/restrict-template-expressions': 'error',
      'typescript/restrict-plus-operands': 'error',
      'typescript/switch-exhaustiveness-check': 'error',
      'typescript/no-unnecessary-type-assertion': 'error',
      'typescript/no-non-null-assertion': 'error',
      'typescript/no-for-in-array': 'error',
      'typescript/no-deprecated': 'error',

      // --- style that the codebase relies on ---
      'typescript/consistent-type-imports': 'error',
      'typescript/no-import-type-side-effects': 'error',
      'eslint/eqeqeq': 'error',
      'eslint/no-var': 'error',
      'eslint/prefer-const': 'error',
      'eslint/no-unused-vars': 'error',
      'import/no-cycle': 'error',
    },
    overrides: [
      {
        // Frontend (React 19 + shadcn/ui): React and accessibility rules on top of the base set.
        files: ['apps/frontend/**/*.ts', 'apps/frontend/**/*.tsx'],
        plugins: ['react', 'jsx-a11y'],
        env: { browser: true },
        rules: {
          'react/jsx-key': 'error',
          'react/jsx-no-duplicate-props': 'error',
          'react/jsx-no-target-blank': 'error',
          'react/jsx-no-useless-fragment': 'error',
          'react/no-array-index-key': 'off',
          'react/no-children-prop': 'error',
          'react/no-danger': 'error',
          'react/no-direct-mutation-state': 'error',
          'react/no-unknown-property': 'error',
          'react/self-closing-comp': 'error',
          'react/rules-of-hooks': 'error',
          'react/exhaustive-deps': 'error',
          'react/react-in-jsx-scope': 'off',
          // Stylesheets are imported for their side effect (`import './index.css'`).
          'import/no-unassigned-import': ['error', { allow: ['**/*.css'] }],
          'jsx-a11y/alt-text': 'error',
          'jsx-a11y/anchor-is-valid': 'error',
          'jsx-a11y/aria-props': 'error',
          'jsx-a11y/aria-proptypes': 'error',
          'jsx-a11y/aria-role': 'error',
          'jsx-a11y/aria-unsupported-elements': 'error',
          'jsx-a11y/click-events-have-key-events': 'error',
          'jsx-a11y/heading-has-content': 'error',
          'jsx-a11y/html-has-lang': 'error',
          'jsx-a11y/label-has-associated-control': 'error',
          'jsx-a11y/no-autofocus': 'error',
          'jsx-a11y/no-noninteractive-tabindex': 'error',
          'jsx-a11y/no-static-element-interactions': 'error',
          'jsx-a11y/role-has-required-aria-props': 'error',
          'jsx-a11y/role-supports-aria-props': 'error',
          'jsx-a11y/scope': 'error',
          'jsx-a11y/tabindex-no-positive': 'error',
        },
      },
      {
        files: ['**/*.test.ts', '**/*.test.tsx', '**/tests/**'],
        plugins: ['vitest'],
        rules: {
          'vitest/no-focused-tests': 'error',
          'vitest/no-disabled-tests': 'error',
          'vitest/no-identical-title': 'error',
          'vitest/expect-expect': 'error',
          'vitest/valid-expect': 'error',
          // Tests may assert on indexed results they just checked the length of.
          'typescript/no-non-null-assertion': 'off',
        },
      },
    ],
  },
});
