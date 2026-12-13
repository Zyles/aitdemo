import { dashboardDtoSchema } from '@aitdemo/shared';
import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import {
  baseErrorResponses,
  COOKIE_AUTH_SECURITY,
  signedInResponses,
} from '../../http/responses.ts';
import { SIGNED_IN_GUARDS, scopeOfRequest } from '../../http/route-guards.ts';
import type { DashboardService } from './dashboard.service.ts';

export const dashboardRoutes: FastifyPluginAsyncTypebox<{ service: DashboardService }> = (
  app,
  { service },
) => {
  app.get(
    '/dashboard',
    {
      onRequest: [...SIGNED_IN_GUARDS],
      schema: {
        tags: ['Dashboard'],
        summary: 'KPIs for the landing page',
        description:
          'Scoped by the session role only: an admin gets the whole shop (`scope: "ALL"`), a ' +
          'member user gets their own numbers (`scope: "MEMBER"`). Query parameters are ignored. ' +
          'All numbers come from pre-computed aggregate tables, so the cost does not grow with ' +
          'the number of transactions.',
        security: COOKIE_AUTH_SECURITY,
        response: { 200: dashboardDtoSchema, ...baseErrorResponses, ...signedInResponses },
      },
    },
    (request) => service.get(scopeOfRequest(request)),
  );

  return Promise.resolve();
};
