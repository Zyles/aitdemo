import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vite-plus/test';
import { type TSchema, Type } from 'typebox';
import { API, createTestApp, errorBody, parseBody, recordOf, type TestContext } from './helpers.ts';

const operationSchema = Type.Object({
  tags: Type.Array(Type.String(), { minItems: 1 }),
  summary: Type.String({ minLength: 1 }),
  responses: recordOf(Type.Unknown()),
  requestBody: Type.Optional(Type.Unknown()),
  parameters: Type.Optional(Type.Array(Type.Unknown())),
});

const openApiSchema = Type.Object({
  openapi: Type.String({ pattern: '^3\\.1\\.' }),
  info: Type.Object({ title: Type.String(), version: Type.String() }),
  paths: recordOf(recordOf(operationSchema)),
});

/** PUT/PATCH/DELETE on transactions are documented, and answer 401, 403 or 405 (SPEC section 15). */
const IMMUTABLE_OPERATIONS = ['put', 'patch', 'delete'].map((method) => ({
  method,
  codes: ['400', '401', '403', '405', '500'],
}));

const EXPECTED_OPERATIONS: Record<string, { method: string; codes: string[] }[]> = {
  '/api/v1/health': [{ method: 'get', codes: ['200', '400', '500'] }],
  '/api/v1/auth/login': [{ method: 'post', codes: ['200', '400', '401', '403', '500'] }],
  '/api/v1/auth/logout': [{ method: 'post', codes: ['204', '400', '403', '500'] }],
  '/api/v1/auth/me': [{ method: 'get', codes: ['200', '400', '401', '500'] }],
  '/api/v1/dashboard': [{ method: 'get', codes: ['200', '400', '401', '500'] }],
  '/api/v1/tiers': [
    { method: 'get', codes: ['200', '400', '401', '500'] },
    { method: 'post', codes: ['201', '400', '401', '403', '409', '500'] },
  ],
  '/api/v1/tiers/{code}': [{ method: 'patch', codes: ['200', '400', '401', '403', '404', '500'] }],
  '/api/v1/members': [
    { method: 'get', codes: ['200', '400', '401', '403', '500'] },
    { method: 'post', codes: ['201', '400', '401', '403', '409', '500'] },
  ],
  '/api/v1/members/{id}': [
    { method: 'get', codes: ['200', '400', '401', '404', '500'] },
    { method: 'patch', codes: ['200', '400', '401', '403', '404', '500'] },
    { method: 'delete', codes: ['204', '400', '401', '403', '404', '409', '500'] },
  ],
  '/api/v1/campaigns': [
    { method: 'get', codes: ['200', '400', '401', '500'] },
    { method: 'post', codes: ['201', '400', '401', '403', '409', '500'] },
  ],
  '/api/v1/campaigns/{id}': [
    { method: 'get', codes: ['200', '400', '401', '404', '500'] },
    { method: 'patch', codes: ['200', '400', '401', '403', '404', '500'] },
    { method: 'delete', codes: ['204', '400', '401', '403', '404', '409', '500'] },
  ],
  '/api/v1/transactions': [
    { method: 'get', codes: ['200', '400', '401', '403', '500'] },
    { method: 'post', codes: ['200', '201', '400', '401', '403', '409', '500'] },
    ...IMMUTABLE_OPERATIONS,
  ],
  '/api/v1/transactions/{id}': [
    { method: 'get', codes: ['200', '400', '401', '404', '500'] },
    ...IMMUTABLE_OPERATIONS,
  ],
  '/api/v1/points/preview': [{ method: 'post', codes: ['200', '400', '401', '403', '500'] }],
};

/** An operation with a JSON request body whose schema matches schema. */
function bodySchema<S extends TSchema>(schema: S) {
  return Type.Object({
    requestBody: Type.Object({
      content: Type.Object({ 'application/json': Type.Object({ schema }) }),
    }),
  });
}

describe('Swagger / OpenAPI', () => {
  let ctx: TestContext;

  beforeEach(async () => {
    ctx = await createTestApp({ seed: false });
  });

  afterEach(async () => {
    await ctx.close();
  });

  it('serves a valid OpenAPI 3.1 document at /docs/json with every route documented', async () => {
    const response = await ctx.inject({ method: 'GET', url: '/docs/json' });
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toMatch(/application\/json/);
    const doc = parseBody(openApiSchema, response);
    expect(Object.keys(doc.paths).toSorted()).toEqual(Object.keys(EXPECTED_OPERATIONS).toSorted());
    for (const [path, operations] of Object.entries(EXPECTED_OPERATIONS)) {
      const documented = doc.paths[path] ?? {};
      expect(Object.keys(documented).toSorted()).toEqual(
        operations.map((op) => op.method).toSorted(),
      );
      const documentedCodes = operations.map(({ method }) => ({
        method,
        codes: Object.keys(documented[method]?.responses ?? {}).toSorted(),
      }));
      expect({ path, operations: documentedCodes }).toEqual({ path, operations });
    }
  });

  it('gives every number and pattern string in the document a realistic example', async () => {
    const response = await ctx.inject({ method: 'GET', url: '/docs/json' });
    const missing: string[] = [];
    const unrealistic: string[] = [];
    const walk = (node: unknown, path: string): void => {
      if (Array.isArray(node)) {
        node.forEach((item, index) => walk(item, `${path}[${String(index)}]`));
        return;
      }
      if (typeof node !== 'object' || node === null) {
        return;
      }
      const record: Record<string, unknown> = Object.fromEntries(Object.entries(node));
      const isNumber = record['type'] === 'integer' || record['type'] === 'number';
      const isPatternString = record['type'] === 'string' && typeof record['pattern'] === 'string';
      if ((isNumber || isPatternString) && record['example'] === undefined) {
        missing.push(path);
      }
      const example = record['example'];
      if (typeof example === 'number' && (example < 0 || example >= 1_000_000_000)) {
        unrealistic.push(path);
      }
      if (typeof example === 'string' && example.length > 30) {
        unrealistic.push(path);
      }
      for (const [key, child] of Object.entries(record)) {
        walk(child, `${path}.${key}`);
      }
    };
    // A nullable field is `anyOf: [T, null]` with the example on T: look one level down for those.
    const document: unknown = JSON.parse(response.body);
    walk(document, 'document');
    expect(unrealistic).toEqual([]);
    expect(missing.filter((path) => !path.includes('.anyOf['))).toEqual([]);
  });

  it('documents the idempotent POST /transactions: 200, 201 and 409, the transaction ID', async () => {
    const response = await ctx.inject({ method: 'GET', url: '/docs/json' });
    const post = parseBody(
      Type.Object({
        paths: Type.Object({
          '/api/v1/transactions': Type.Object({
            post: Type.Object({
              summary: Type.String(),
              description: Type.String(),
              responses: recordOf(Type.Unknown()),
              requestBody: Type.Object({
                content: Type.Object({
                  'application/json': Type.Object({
                    schema: Type.Object({
                      properties: Type.Object({
                        id: Type.Object({
                          type: Type.Literal('string'),
                          example: Type.String(),
                          maxLength: Type.Number(),
                          pattern: Type.String(),
                          description: Type.String(),
                        }),
                      }),
                    }),
                  }),
                }),
              }),
            }),
          }),
        }),
      }),
      response,
    ).paths['/api/v1/transactions'].post;
    expect(Object.keys(post.responses)).toEqual(expect.arrayContaining(['200', '201', '409']));
    expect(post.summary).toContain('idempotent');
    expect(post.description).toContain('Idempotent-Replayed');
    expect(post.description).toContain('TRANSACTION_ID_REUSED');
    const id = post.requestBody.content['application/json'].schema.properties.id;
    expect(id.maxLength).toBe(64);
    expect(id.example).toBe('POS-17-88231');
    expect(id.description).toContain('same ID again');
  });

  it('documents amount as a string and the error envelope', async () => {
    const response = await ctx.inject({ method: 'GET', url: '/docs/json' });
    const text = response.body;
    expect(text).toContain('"TRANSACTION_ID_REUSED"');
    const doc = parseBody(
      Type.Object({
        paths: Type.Object({
          '/api/v1/transactions': Type.Object({
            post: Type.Object({
              requestBody: Type.Object({
                content: Type.Object({
                  'application/json': Type.Object({
                    schema: Type.Object({
                      properties: Type.Object({
                        amount: Type.Object({ type: Type.Literal('string') }),
                      }),
                      required: Type.Array(Type.String()),
                    }),
                  }),
                }),
              }),
            }),
          }),
        }),
      }),
      response,
    );
    const body = doc.paths['/api/v1/transactions'].post.requestBody.content['application/json'];
    expect(body.schema.required.toSorted()).toEqual([
      'amount',
      'id',
      'memberId',
      'transactionDate',
    ]);
  });

  it('publishes the shared schemas as they are (no transform): date format, PATCH rules, 204', async () => {
    const response = await ctx.inject({ method: 'GET', url: '/docs/json' });
    const doc = parseBody(
      Type.Object({
        info: Type.Object({ description: Type.String() }),
        paths: Type.Object({
          '/api/v1/transactions': Type.Object({
            post: bodySchema(
              Type.Object({
                properties: Type.Object({
                  transactionDate: Type.Object({ format: Type.String() }),
                  amount: Type.Object({ pattern: Type.String(), example: Type.String() }),
                }),
              }),
            ),
          }),
          '/api/v1/tiers/{code}': Type.Object({
            patch: bodySchema(Type.Object({ minProperties: Type.Number() })),
          }),
          '/api/v1/members/{id}': Type.Object({
            delete: Type.Object({ responses: Type.Object({ '204': Type.Unknown() }) }),
          }),
        }),
      }),
      response,
    );
    const transactionBody =
      doc.paths['/api/v1/transactions'].post.requestBody.content['application/json'].schema;
    expect(transactionBody.properties.transactionDate.format).toBe('date');
    expect(transactionBody.properties.amount.example).toBe('99.99');
    const tierPatch =
      doc.paths['/api/v1/tiers/{code}'].patch.requestBody.content['application/json'].schema;
    expect(tierPatch.minProperties).toBe(1);
    // A 204 documents no body (`Type.Null()` is not published as JSON content).
    expect(doc.paths['/api/v1/members/{id}'].delete.responses['204']).toEqual({
      description: 'Default Response',
    });
    expect(doc.info.description).toContain('returned in öre');
  });

  it('serves the Swagger UI at /docs', async () => {
    const response = await ctx.inject({ method: 'GET', url: '/docs' });
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toMatch(/text\/html/);
    expect(response.body).toContain('swagger-ui');
  });

  it('is public and documents the sid cookie as the cookieAuth security scheme', async () => {
    const response = await ctx.inject({ method: 'GET', url: '/docs/json', as: null });
    expect(response.statusCode).toBe(200);
    const doc = parseBody(
      Type.Object({
        components: Type.Object({
          securitySchemes: Type.Object({
            cookieAuth: Type.Object({
              type: Type.String(),
              in: Type.String(),
              name: Type.String(),
            }),
          }),
        }),
        paths: recordOf(
          recordOf(Type.Object({ security: Type.Optional(Type.Array(Type.Unknown())) })),
        ),
      }),
      response,
    );
    expect(doc.components.securitySchemes.cookieAuth).toEqual({
      type: 'apiKey',
      in: 'cookie',
      name: 'sid',
    });
    expect(doc.paths['/api/v1/dashboard']?.['get']?.security).toEqual([{ cookieAuth: [] }]);
    expect(doc.paths['/api/v1/health']?.['get']?.security).toBeUndefined();
    expect(doc.paths['/api/v1/auth/login']?.['post']?.security).toBeUndefined();
  });
});

describe('static frontend (production)', () => {
  let distDir: string;
  let ctx: TestContext;

  beforeAll(() => {
    distDir = mkdtempSync(join(tmpdir(), 'aitdemo-dist-'));
    mkdirSync(join(distDir, 'assets'));
    writeFileSync(join(distDir, 'index.html'), '<!doctype html><title>app shell</title>');
    writeFileSync(join(distDir, 'assets', 'app.js'), 'console.log("app")');
  });

  afterAll(() => {
    rmSync(distDir, { recursive: true, force: true });
  });

  beforeEach(async () => {
    ctx = await createTestApp({ seed: false, frontendDistDir: distDir });
  });

  afterEach(async () => {
    await ctx.close();
  });

  it('serves index.html and assets', async () => {
    const root = await ctx.inject({ method: 'GET', url: '/' });
    expect(root.statusCode).toBe(200);
    expect(root.body).toContain('app shell');
    const asset = await ctx.inject({ method: 'GET', url: '/assets/app.js' });
    expect(asset.statusCode).toBe(200);
    expect(asset.headers['content-type']).toMatch(/javascript/);
  });

  it('falls back to index.html for client-side routes', async () => {
    const response = await ctx.inject({ method: 'GET', url: '/campaigns?tab=active' });
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toMatch(/text\/html/);
    expect(response.body).toContain('app shell');
  });

  it('never falls back for /api or /docs paths or non-GET requests', async () => {
    const responses = await Promise.all(
      [`${API}/nope`, API, '/docs/nope'].map((url) => ctx.inject({ method: 'GET', url })),
    );
    expect(responses.map((response) => response.statusCode)).toEqual([404, 404, 404]);
    expect(responses.map((response) => errorBody(response).error.code)).toEqual([
      'NOT_FOUND',
      'NOT_FOUND',
      'NOT_FOUND',
    ]);
    const post = await ctx.inject({ method: 'POST', url: '/members' });
    expect(post.statusCode).toBe(404);
    const api = await ctx.inject({ method: 'GET', url: `${API}/health` });
    expect(api.body).toBe('{"status":"ok"}');
  });

  it('does nothing when the dist directory does not exist', async () => {
    const other = await createTestApp({ seed: false, frontendDistDir: join(distDir, 'missing') });
    try {
      const response = await other.inject({ method: 'GET', url: '/' });
      expect(response.statusCode).toBe(404);
    } finally {
      await other.close();
    }
  });
});
