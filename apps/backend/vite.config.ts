import { defineConfig } from 'vite-plus';

// Package-level config: `pack` (server build) and `test` (Vitest).
// Lint and format settings live in the workspace-root vite.config.ts.
export default defineConfig({
  pack: {
    entry: {
      server: 'src/server.ts',
      seed: 'src/scripts/seed.ts',
      'kpi-rebuild': 'src/scripts/kpi-rebuild.ts',
    },
    format: ['esm'],
    platform: 'node',
    outDir: 'dist',
    sourcemap: true,
    dts: false,
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      // Process entry points (listen, signals, CLI argument handling) are exercised by the
      // live checks, not by the in-process test suite.
      exclude: ['src/server.ts', 'src/scripts/**'],
      reporter: ['text', 'html'],
      thresholds: {
        lines: 90,
        functions: 90,
        branches: 85,
        statements: 90,
      },
    },
  },
});
