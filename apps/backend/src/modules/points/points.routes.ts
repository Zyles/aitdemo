import { pointsBreakdownDtoSchema, pointsPreviewRequestSchema } from '@aitdemo/shared';
import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { parseFieldId } from '../../db/id-mapping.ts';
import {
  baseErrorResponses,
  COOKIE_AUTH_SECURITY,
  restrictedResponses,
} from '../../http/responses.ts';
import { ADMIN_GUARDS } from '../../http/route-guards.ts';
import type { PointsService } from './points.service.ts';

export const pointsRoutes: FastifyPluginAsyncTypebox<{ service: PointsService }> = (
  app,
  { service },
) => {
  app.post(
    '/points/preview',
    {
      onRequest: [...ADMIN_GUARDS],
      schema: {
        tags: ['Points'],
        security: COOKIE_AUTH_SECURITY,
        summary: 'Preview the points for a transaction',
        description:
          'Same body as `POST /transactions` without `id`. Returns the rate, the campaign that ' +
          'would apply and the points. Writes nothing. An unknown member is a 400 on `memberId`. ' +
          'Admin only.',
        body: pointsPreviewRequestSchema,
        response: { 200: pointsBreakdownDtoSchema, ...baseErrorResponses, ...restrictedResponses },
      },
    },
    (request) =>
      service.preview({
        ...request.body,
        memberId: parseFieldId('memberId', 'member', request.body.memberId),
      }),
  );

  return Promise.resolve();
};
