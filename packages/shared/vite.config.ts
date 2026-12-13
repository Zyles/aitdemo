import { defineConfig } from 'vite-plus';

// Package-level config: only `pack` (library build) and `test` (Vitest).
// Lint and format settings live in the workspace-root vite.config.ts.
export default defineConfig({
  pack: {
    entry: ['src/index.ts'],
    format: ['esm'],
    platform: 'neutral',
    dts: {
      generator: 'tsgo',
    },
    sourcemap: true,
  },
  test: {
    include: ['tests/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      reporter: ['text', 'html'],
      thresholds: {
        lines: 100,
        functions: 100,
        branches: 100,
        statements: 100,
      },
    },
  },
});
