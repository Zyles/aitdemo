import {
  apiErrorBodySchema,
  createTransactionRequestSchema,
  idParamsSchema,
  transactionDtoSchema,
  transactionListQuerySchema,
  transactionListResponseSchema,
} from '@aitdemo/shared';
import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { parseFieldId } from '../../db/id-mapping.ts';
import { IMMUTABLE_TRANSACTION_MESSAGE, immutableTransaction } from '../../errors.ts';
import {
  baseErrorResponses,
  conflictResponses,
  COOKIE_AUTH_SECURITY,
  notFoundResponses,
  restrictedResponses,
  signedInResponses,
} from '../../http/responses.ts';
import {
  ADMIN_GUARDS,
  IMMUTABLE_TRANSACTION_ROUTE_GUARDS,
  SIGNED_IN_GUARDS,
  scopeOfRequest,
} from '../../http/route-guards.ts';
import type { TransactionsService } from './transactions.service.ts';

const tags = ['Transactions'];

/** Methods that work on the collection and on one transaction (the `Allow` header of the 405). */
const COLLECTION_ALLOW = 'GET, POST';
const ITEM_ALLOW = 'GET';

const IMMUTABLE_METHODS = ['PUT', 'PATCH', 'DELETE'] as const;

/** Set to `true` on the 200 answer to a repeated `POST /transactions` (SPEC section 22). */
export const IDEMPOTENT_REPLAYED_HEADER = 'Idempotent-Replayed';

export const transactionsRoutes: FastifyPluginAsyncTypebox<{ service: TransactionsService }> = (
  app,
  { service },
) => {
  app.get(
    '/transactions',
    {
      onRequest: [...SIGNED_IN_GUARDS],
      schema: {
        tags,
        summary: 'List transactions',
        description:
          'Sorted by transaction date (newest first), then by registration order (newest first). ' +
          'Optional filters: ' +
          '`memberId`, and an inclusive `dateFrom`/`dateTo` range. A member user always gets only ' +
          'their own transactions; a `memberId` filter for anyone else is a 403.',
        security: COOKIE_AUTH_SECURITY,
        querystring: transactionListQuerySchema,
        response: {
          200: transactionListResponseSchema,
          ...baseErrorResponses,
          ...restrictedResponses,
        },
      },
    },
    (request) => {
      const { memberId, dateFrom, dateTo } = request.query;
      return service
        .list(
          {
            memberId:
              memberId === undefined ? undefined : parseFieldId('memberId', 'member', memberId),
            dateFrom,
            dateTo,
          },
          scopeOfRequest(request),
        )
        .then((items) => ({ items }));
    },
  );

  app.post(
    '/transactions',
    {
      onRequest: [...ADMIN_GUARDS],
      schema: {
        tags,
        summary: 'Register a transaction (idempotent)',
        security: COOKIE_AUTH_SECURITY,
        description:
          'Idempotent by transaction ID. `id` is the transaction ID the caller chooses (a shop, a ' +
          'till, an admin): it is the transaction’s public ID and its idempotency key, and it is ' +
          'matched exactly (case sensitive, trimmed). A new ID is written and answered with ' +
          '**201**. Sending the same ID again with the same `memberId`, `transactionDate` and ' +
          '`amount` (`100` and `100.00` are equal) writes nothing and answers **200** with the ' +
          'first transaction exactly as stored, and the header `Idempotent-Replayed: true`, so a ' +
          'retry after a timeout can never award points twice. The same ID with a different ' +
          'member, date or amount is a **409 TRANSACTION_ID_REUSED**. Two requests with the same ' +
          'ID at the same time give one transaction. `amount` is a decimal SEK string such as ' +
          '"99.99" (a JSON number is rejected). The points are calculated from the member’s ' +
          'current tier and the active campaigns and stored with a snapshot of the rate and ' +
          'multiplier; a replay never recalculates them. An unknown member is a 400 on ' +
          '`memberId`. Transactions can never be changed or deleted afterwards. Admin only.',
        body: createTransactionRequestSchema,
        response: {
          200: transactionDtoSchema,
          201: transactionDtoSchema,
          ...conflictResponses,
          ...restrictedResponses,
        },
      },
    },
    async (request, reply) => {
      const memberId = parseFieldId('memberId', 'member', request.body.memberId);
      const { transaction, replayed } = await service.create({
        ...request.body,
        memberId,
      });
      if (replayed) {
        reply.code(200).header(IDEMPOTENT_REPLAYED_HEADER, 'true');
      } else {
        reply.code(201);
      }
      return transaction;
    },
  );

  app.get(
    '/transactions/:id',
    {
      onRequest: [...SIGNED_IN_GUARDS],
      schema: {
        tags,
        summary: 'Get a transaction',
        description:
          'The ID is the transaction ID the caller sent when registering it. A member user can ' +
          'read only their own transactions; any other ID is a 404, exactly like an ID that does ' +
          'not exist.',
        security: COOKIE_AUTH_SECURITY,
        params: idParamsSchema,
        response: { 200: transactionDtoSchema, ...notFoundResponses, ...signedInResponses },
      },
    },
    (request) => service.get(request.params.id, scopeOfRequest(request)),
  );

  // Transactions are immutable (SPEC section 15). These routes exist so the rule is explicit,
  // documented in Swagger and answered with the error envelope instead of a bare 404. The guards
  // run first: 401 without a session, 403 for a member user (or a missing CSRF header), then 405.
  const immutableDescription =
    'Order of checks: 401 without a session, 403 for a member user, then for an admin always ' +
    `405 IMMUTABLE_TRANSACTION with an \`Allow\` header: "${IMMUTABLE_TRANSACTION_MESSAGE}"`;

  app.route({
    method: [...IMMUTABLE_METHODS],
    url: '/transactions',
    onRequest: [...IMMUTABLE_TRANSACTION_ROUTE_GUARDS],
    schema: {
      tags,
      summary: 'Not allowed: transactions are immutable',
      description: `${immutableDescription} (\`Allow: ${COLLECTION_ALLOW}\`).`,
      security: COOKIE_AUTH_SECURITY,
      response: { 405: apiErrorBodySchema, ...baseErrorResponses, ...restrictedResponses },
    },
    handler: () => {
      throw immutableTransaction(COLLECTION_ALLOW);
    },
  });

  app.route({
    method: [...IMMUTABLE_METHODS],
    url: '/transactions/:id',
    onRequest: [...IMMUTABLE_TRANSACTION_ROUTE_GUARDS],
    schema: {
      tags,
      summary: 'Not allowed: transactions are immutable',
      description:
        `${immutableDescription} (\`Allow: ${ITEM_ALLOW}\`). To adjust an amount, register a ` +
        'new transaction with its own transaction ID.',
      security: COOKIE_AUTH_SECURITY,
      params: idParamsSchema,
      response: { 405: apiErrorBodySchema, ...baseErrorResponses, ...restrictedResponses },
    },
    handler: () => {
      throw immutableTransaction(ITEM_ALLOW);
    },
  });

  return Promise.resolve();
};
