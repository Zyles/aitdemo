import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite-plus';

// Package-level config: the Vite app (`vp dev` / `vp build` / `vp preview`) and Vitest (`vp test`).
// Lint and format settings live in the workspace-root vite.config.ts.
//
// `vite-plus` (the `vp` binary, `vite-plus/test`) deliberately comes from the workspace root
// devDependencies, not from this package: msw is an optional peer of Vitest, so a frontend-local
// vite-plus would get its own Vitest copy and `vp test` then fails with "Vitest failed to find
// the runner" (the CLI and the test files load different Vitest instances).
// The backend API (SPEC: port 3001). `API_PROXY_TARGET` points the dev/preview proxy elsewhere.
const backend = process.env['API_PROXY_TARGET'] ?? 'http://127.0.0.1:3001';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': { target: backend, changeOrigin: true },
      '/docs': { target: backend, changeOrigin: true },
    },
  },
  preview: {
    port: 4173,
    proxy: {
      '/api': { target: backend, changeOrigin: true },
      '/docs': { target: backend, changeOrigin: true },
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rolldownOptions: {
      output: {
        // Long-lived vendor chunks, so an app change does not invalidate the libraries.
        codeSplitting: {
          groups: [
            {
              name: 'react',
              test: /node_modules[\\/](react|react-dom|react-router|scheduler)[\\/]/,
            },
            { name: 'ui', test: /node_modules[\\/](@radix-ui|radix-ui|lucide-react|sonner)[\\/]/ },
            // Dashboard charts: recharts and its d3 / redux dependencies.
            {
              name: 'charts',
              test: /node_modules[\\/](recharts|d3-[\w-]+|victory-vendor|@reduxjs|redux|react-redux|immer|reselect|decimal\.js-light|es-toolkit|eventemitter3|internmap)[\\/]/,
            },
            { name: 'vendor', test: /node_modules[\\/]/ },
          ],
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['./src/test/setup.ts'],
    css: false,
    restoreMocks: true,
  },
});
