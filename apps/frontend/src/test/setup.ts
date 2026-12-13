import { cleanup } from '@testing-library/react';
import { afterAll, afterEach, beforeAll } from 'vite-plus/test';
import { matchMediaStub, resetMediaQueries } from '@/test/media-query';
import { server } from '@/test/server';

/*
 * jsdom does not implement a few browser APIs that Radix UI and sonner call. Minimal no-op
 * stand-ins for the tests.
 */
class ResizeObserverStub {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

globalThis.ResizeObserver = ResizeObserverStub;
Element.prototype.hasPointerCapture = () => false;
Element.prototype.setPointerCapture = () => undefined;
Element.prototype.releasePointerCapture = () => undefined;
Element.prototype.scrollIntoView = () => undefined;
window.matchMedia = matchMediaStub;

beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
});

afterEach(() => {
  cleanup();
  server.resetHandlers();
  resetMediaQueries();
  window.localStorage.clear();
  document.documentElement.classList.remove('dark');
});

afterAll(() => {
  server.close();
});
