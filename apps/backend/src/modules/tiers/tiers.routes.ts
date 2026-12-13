import {
  createTierRequestSchema,
  tierCodeParamsSchema,
  tierDtoSchema,
  tierListResponseSchema,
  updateTierRequestSchema,
} from '@aitdemo/shared';
import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import {
  baseErrorResponses,
  conflictResponses,
  COOKIE_AUTH_SECURITY,
  notFoundResponses,
  restrictedResponses,
  signedInResponses,
} from '../../http/responses.ts';
import { ADMIN_GUARDS, SIGNED_IN_GUARDS } from '../../http/route-guards.ts';
import type { TiersService } from './tiers.service.ts';

const tags = ['Tiers'];

export const tiersRoutes: FastifyPluginAsyncTypebox<{ service: TiersService }> = (
  app,
  { service },
) => {
  app.get(
    '/tiers',
    {
      onRequest: [...SIGNED_IN_GUARDS],
      schema: {
        tags,
        summary: 'List tiers',
        description: 'All membership tiers with their earn rate, in display order.',
        security: COOKIE_AUTH_SECURITY,
        response: { 200: tierListResponseSchema, ...baseErrorResponses, ...signedInResponses },
      },
    },
    () => service.list().then((items) => ({ items })),
  );

  app.post(
    '/tiers',
    {
      onRequest: [...ADMIN_GUARDS],
      schema: {
        tags,
        summary: 'Create a tier',
        security: COOKIE_AUTH_SECURITY,
        description:
          'Add a tier with a permanent code (upper case letters, digits and `_`), a display name ' +
          'and an earn rate (thousandths of a point per SEK). The server puts it last: `sortOrder` ' +
          'is the highest existing value + 1 (0 for the first tier). 409 CONFLICT when the code ' +
          'already exists ("Tier PLATINUM already exists") or when `sortOrder` would pass 999. ' +
          'The new tier can be used for members and campaigns at once. Admin only.',
        body: createTierRequestSchema,
        response: { 201: tierDtoSchema, ...conflictResponses, ...restrictedResponses },
      },
    },
    (request, reply) => {
      reply.code(201);
      return service.create(request.body);
    },
  );

  app.patch(
    '/tiers/:code',
    {
      onRequest: [...ADMIN_GUARDS],
      schema: {
        tags,
        summary: 'Update a tier',
        security: COOKIE_AUTH_SECURITY,
        description:
          'Change the display name and/or the earn rate (thousandths of a point per SEK). ' +
          'Stored transactions keep the rate they were registered with. Admin only.',
        params: tierCodeParamsSchema,
        body: updateTierRequestSchema,
        response: { 200: tierDtoSchema, ...notFoundResponses, ...restrictedResponses },
      },
    },
    (request) => service.update(request.params.code, request.body),
  );

  return Promise.resolve();
};
