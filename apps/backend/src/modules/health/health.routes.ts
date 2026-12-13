import { healthResponseSchema } from '@aitdemo/shared';
import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { baseErrorResponses } from '../../http/responses.ts';

export const healthRoutes: FastifyPluginAsyncTypebox = (app) => {
  app.get(
    '/health',
    {
      schema: {
        tags: ['Health'],
        summary: 'Health check',
        response: { 200: healthResponseSchema, ...baseErrorResponses },
      },
    },
    () => ({ status: 'ok' as const }),
  );

  return Promise.resolve();
};
