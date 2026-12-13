import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { API_BASE_PATH, configureAjv, SESSION_COOKIE_NAME, validate } from '@aitdemo/shared';
import fastifyCookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import fastifySwagger from '@fastify/swagger';
import fastifySwaggerUi from '@fastify/swagger-ui';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import Fastify, { type FastifyServerOptions } from 'fastify';
import type { TSchema } from 'typebox';
import type { AppDb } from './db/types.ts';
import {
  notFoundBody,
  registerErrorHandling,
  RequestValidationError,
} from './http/error-handler.ts';
import { COOKIE_AUTH_SCHEME } from './http/responses.ts';
import { registerSessionResolution } from './http/route-guards.ts';
import { authRoutes } from './modules/auth/auth.routes.ts';
import { createAuthService } from './modules/auth/auth.service.ts';
import { campaignsRoutes } from './modules/campaigns/campaigns.routes.ts';
import { createCampaignsService } from './modules/campaigns/campaigns.service.ts';
import { dashboardRoutes } from './modules/dashboard/dashboard.routes.ts';
import { createDashboardService } from './modules/dashboard/dashboard.service.ts';
import { healthRoutes } from './modules/health/health.routes.ts';
import { membersRoutes } from './modules/members/members.routes.ts';
import { createMembersService } from './modules/members/members.service.ts';
import { pointsRoutes } from './modules/points/points.routes.ts';
import { createPointsService } from './modules/points/points.service.ts';
import { tiersRoutes } from './modules/tiers/tiers.routes.ts';
import { createTiersService } from './modules/tiers/tiers.service.ts';
import { transactionsRoutes } from './modules/transactions/transactions.routes.ts';
import { createTransactionsService } from './modules/transactions/transactions.service.ts';

export const DOCS_PREFIX = '/docs';

export interface BuildAppOptions {
  /** Migrated Kysely instance. The caller owns it: `app.close()` does not destroy it. */
  readonly db: AppDb;
  /** Fastify logger option. Default: off (tests); the server passes its own. */
  readonly logger?: FastifyServerOptions['logger'];
  /**
   * Built frontend to serve with an SPA fallback (production). Ignored when the directory does
   * not exist or has no `index.html`.
   */
  readonly frontendDistDir?: string | undefined;
  /** Clock for `createdAt` timestamps and session expiry. Tests may pin it. */
  readonly now?: () => Date;
  /** Adds `Secure` to the session cookie (`COOKIE_SECURE=true`; needs https). Default false. */
  readonly cookieSecure?: boolean;
}

function isApiOrDocsPath(url: string): boolean {
  const path = url.split('?', 1)[0] ?? url;
  return (
    path === API_BASE_PATH ||
    path.startsWith(`${API_BASE_PATH}/`) ||
    path === DOCS_PREFIX ||
    path.startsWith(`${DOCS_PREFIX}/`)
  );
}

/**
 * Validates a request part (body, query string, path params) with the shared `validate`: the
 * shared messages, trimming, unknown properties dropped and the cross-field rules, exactly as the
 * frontend forms do. The normalized value replaces `request.body` / `query` / `params`; a failure
 * is a `RequestValidationError` that the error handler turns into a 400 with `fieldErrors`.
 */
function sharedValidatorCompiler({ schema }: { schema: TSchema }) {
  return (data: unknown) => {
    const result = validate(schema, data);
    return result.ok
      ? { value: result.value }
      : { error: new RequestValidationError(result.error) };
  };
}

/**
 * Builds the Fastify app: request validation with the shared TypeBox schemas, response
 * serialization (fast-json-stringify, from the same schemas), OpenAPI document and Swagger UI,
 * the REST routes under `/api/v1`, the error envelope and (when given) the built frontend.
 * Does not listen; `server.ts` does that, tests use `app.inject()`.
 */
export async function buildApp(options: BuildAppOptions) {
  const { db } = options;
  const app = Fastify({
    logger: options.logger ?? false,
    // Only a safety net: requests are validated by `sharedValidatorCompiler`. Any schema that
    // still reaches Fastify's Ajv accepts `example` and checks `date` as `validate` does.
    ajv: { onCreate: configureAjv },
  }).withTypeProvider<TypeBoxTypeProvider>();

  app.setValidatorCompiler<TSchema>(sharedValidatorCompiler);
  // No serializer compiler: Fastify's default (fast-json-stringify) serializes the response
  // schemas. Responses are shaped by the schema (unknown properties dropped), not validated.
  registerErrorHandling(app);
  await app.register(fastifyCookie);

  await app.register(fastifySwagger, {
    openapi: {
      openapi: '3.1.0',
      info: {
        title: 'Rewards points API',
        description:
          'Register purchase transactions for members and see the points they earn. Amounts are ' +
          'sent as decimal SEK strings and returned in öre (`amountMinor`); rates and multipliers ' +
          'are integer thousandths (`Milli`). Every non-2xx response uses the `{ error: { code, ' +
          'message, fieldErrors? } }` envelope. Sign in with `POST /api/v1/auth/login`: the ' +
          'browser then sends the `sid` session cookie. Every POST, PUT, PATCH and DELETE also ' +
          'needs the header `X-Requested-With: aitdemo` (CSRF guard).',
        version: '1.0.0',
      },
      components: {
        securitySchemes: {
          [COOKIE_AUTH_SCHEME]: {
            type: 'apiKey',
            in: 'cookie',
            name: SESSION_COOKIE_NAME,
            description: 'Session cookie set by `POST /api/v1/auth/login` (HttpOnly, 8 hours).',
          },
        },
      },
      tags: [
        { name: 'Auth', description: 'Sign in, sign out and the current user' },
        { name: 'Dashboard', description: 'KPIs for the landing page' },
        { name: 'Transactions', description: 'Register and list purchase transactions' },
        { name: 'Points', description: 'Points preview (writes nothing)' },
        { name: 'Members', description: 'Members and their tier' },
        { name: 'Campaigns', description: 'Time-limited point multipliers' },
        { name: 'Tiers', description: 'Membership tiers and earn rates' },
        { name: 'Health', description: 'Liveness' },
      ],
    },
    // No transform: the shared TypeBox schemas are plain JSON Schema already.
  });
  await app.register(fastifySwaggerUi, { routePrefix: DOCS_PREFIX });

  const now = options.now;
  const clock = now === undefined ? {} : { now };
  const services = {
    tiers: createTiersService(db),
    members: createMembersService(db, clock),
    campaigns: createCampaignsService(db),
    transactions: createTransactionsService(db, clock),
    points: createPointsService(db),
    auth: createAuthService(db, clock),
    dashboard: createDashboardService(db),
  };

  await app.register(
    async (api) => {
      registerSessionResolution(api, services.auth);
      await api.register(healthRoutes);
      await api.register(authRoutes, {
        service: services.auth,
        cookieSecure: options.cookieSecure ?? false,
      });
      await api.register(dashboardRoutes, { service: services.dashboard });
      await api.register(tiersRoutes, { service: services.tiers });
      await api.register(membersRoutes, { service: services.members });
      await api.register(campaignsRoutes, { service: services.campaigns });
      await api.register(transactionsRoutes, { service: services.transactions });
      await api.register(pointsRoutes, { service: services.points });
    },
    { prefix: API_BASE_PATH },
  );

  const distDir = options.frontendDistDir;
  const serveFrontend = distDir !== undefined && existsSync(join(distDir, 'index.html'));
  if (serveFrontend) {
    await app.register(fastifyStatic, { root: distDir, prefix: '/', wildcard: true });
  }

  app.setNotFoundHandler((request, reply) => {
    const isPageRequest = request.method === 'GET' || request.method === 'HEAD';
    if (serveFrontend && isPageRequest && !isApiOrDocsPath(request.url)) {
      // SPA fallback: client-side routes such as /members get the app shell.
      return reply.type('text/html').sendFile('index.html');
    }
    return reply.status(404).send(notFoundBody(request.method, request.url));
  });

  return app;
}

export type App = Awaited<ReturnType<typeof buildApp>>;
