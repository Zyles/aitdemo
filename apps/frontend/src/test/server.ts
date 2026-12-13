import { setupServer } from 'msw/node';

/** MSW server for every test. Tests install handlers with `mockApi()` (see mock-api.ts). */
export const server = setupServer();
