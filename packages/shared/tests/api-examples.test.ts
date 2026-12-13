import { describe, expect, it } from 'vite-plus/test';
import type { TSchema } from 'typebox';
import {
  MAX_SORT_ORDER,
  campaignDtoSchema,
  campaignIdSchema,
  createCampaignRequestSchema,
  createMemberRequestSchema,
  createTransactionRequestSchema,
  dashboardDtoSchema,
  dateStringSchema,
  formatId,
  loginResponseSchema,
  nameSchema,
  memberDtoSchema,
  memberIdSchema,
  parse,
  parseId,
  pointsBreakdownDtoSchema,
  pointsPreviewRequestSchema,
  safeParse,
  tierDtoSchema,
  timestampSchema,
  transactionDtoSchema,
  transactionIdSchema,
  transactionListQuerySchema,
  updateTierRequestSchema,
  userIdSchema,
} from '../src/index.ts';

/**
 * Every schema the Swagger UI shows (request bodies and query strings as `input`, responses as
 * `output`). A value the UI has no example for is invented by the UI.
 */
const DOCUMENTED = {
  createTransactionRequest: [createTransactionRequestSchema, 'input'],
  pointsPreviewRequest: [pointsPreviewRequestSchema, 'input'],
  transactionListQuery: [transactionListQuerySchema, 'input'],
  createCampaignRequest: [createCampaignRequestSchema, 'input'],
  createMemberRequest: [createMemberRequestSchema, 'input'],
  updateTierRequest: [updateTierRequestSchema, 'input'],
  transactionDto: [transactionDtoSchema, 'output'],
  pointsBreakdownDto: [pointsBreakdownDtoSchema, 'output'],
  memberDto: [memberDtoSchema, 'output'],
  campaignDto: [campaignDtoSchema, 'output'],
  tierDto: [tierDtoSchema, 'output'],
  dashboardDto: [dashboardDtoSchema, 'output'],
  loginResponse: [loginResponseSchema, 'output'],
} as const;

type Json = Record<string, unknown>;

/** The schema as the OpenAPI document sees it: plain JSON (TypeBox schemas are JSON Schema). */
function toJson(schema: TSchema): Json {
  const json: unknown = JSON.parse(JSON.stringify(schema));
  return isJson(json) ? json : {};
}

function isJson(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Every property schema (with its path) in a JSON Schema document, depth first. */
function properties(node: unknown, path: string): { path: string; schema: Json }[] {
  if (!isJson(node)) {
    return [];
  }
  const found: { path: string; schema: Json }[] = [];
  for (const [name, child] of Object.entries(isJson(node.properties) ? node.properties : {})) {
    if (isJson(child)) {
      found.push(
        { path: `${path}.${name}`, schema: child },
        ...properties(child, `${path}.${name}`),
      );
    }
  }
  if (isJson(node.items)) {
    found.push(...properties(node.items, `${path}[]`));
  }
  for (const key of ['anyOf', 'oneOf', 'allOf']) {
    const branches = node[key];
    if (Array.isArray(branches)) {
      for (const branch of branches) {
        found.push(...properties(branch, path));
      }
    }
  }
  return found;
}

/** The branches of a nullable property (`anyOf: [T, null]`), or the property itself. */
function branchesOf(schema: Json): Json[] {
  const branches = Array.isArray(schema.anyOf) ? schema.anyOf.filter(isJson) : [];
  return branches.length === 0 ? [schema] : branches.filter((branch) => branch.type !== 'null');
}

function exampleOf(schema: Json): unknown {
  return (
    schema.example ?? branchesOf(schema).find((branch) => branch.example !== undefined)?.example
  );
}

function hasPattern(schema: Json): boolean {
  return branchesOf(schema).some((branch) => 'pattern' in branch);
}

/** The type of a property, looking through `anyOf` (nullable fields). */
function leafType(schema: Json): unknown {
  if (typeof schema.type === 'string') {
    return schema.type;
  }
  const branches = Array.isArray(schema.anyOf) ? schema.anyOf : [];
  return branches.filter(isJson).find((branch) => branch.type !== 'null')?.type;
}

describe('IDs have no cap, only the safe-integer limit', () => {
  it('accepts a number past one billion', () => {
    expect(safeParse(memberIdSchema, 'M-1000000000').success).toBe(true);
    expect(safeParse(campaignIdSchema, 'C-1000000000').success).toBe(true);
    expect(safeParse(userIdSchema, 'U-1000000000').success).toBe(true);
  });

  it('rejects an 80 digit ID and the number 0', () => {
    expect(safeParse(memberIdSchema, `M-${'9'.repeat(80)}`).success).toBe(false);
    expect(safeParse(memberIdSchema, 'M-000').success).toBe(false);
    expect(parseId('M-1000000000')).toEqual({ prefix: 'M', value: 1_000_000_000 });
    expect(parseId('M-9007199254740991')?.value).toBe(Number.MAX_SAFE_INTEGER);
    expect(parseId('M-9007199254740992')).toBeNull();
  });

  it('formatId writes long numbers and refuses what is not a safe whole number', () => {
    expect(formatId('M', 1_000_000_000)).toBe('M-1000000000');
    expect(() => formatId('M', Number.MAX_SAFE_INTEGER + 1)).toThrow(RangeError);
  });
});

describe('sortOrder is never negative', () => {
  it('rejects negative and too large values', () => {
    const tier = { code: 'GOLD', name: 'Gold', earnRateMilli: 1500, sortOrder: 1 };
    expect(safeParse(tierDtoSchema, tier).success).toBe(true);
    expect(safeParse(tierDtoSchema, { ...tier, sortOrder: 0 }).success).toBe(true);
    expect(safeParse(tierDtoSchema, { ...tier, sortOrder: -1 }).success).toBe(false);
    expect(safeParse(tierDtoSchema, { ...tier, sortOrder: MAX_SORT_ORDER + 1 }).success).toBe(
      false,
    );
  });

  it('documents the 0 to 999 range', () => {
    const json = toJson(tierDtoSchema);
    expect(json).toMatchObject({
      properties: { sortOrder: { minimum: 0, maximum: MAX_SORT_ORDER, example: 1 } },
    });
  });
});

describe('dates and timestamps', () => {
  it('business dates are YYYY-MM-DD', () => {
    expect(safeParse(dateStringSchema, '2026-03-01').success).toBe(true);
    expect(safeParse(dateStringSchema, '2026-03-01T00:00:00Z').success).toBe(false);
    expect(safeParse(dateStringSchema, '6724-63-78').success).toBe(false);
  });

  it('the creation time is an ISO 8601 UTC instant', () => {
    expect(safeParse(timestampSchema, '2026-03-10T12:00:00.000Z').success).toBe(true);
    expect(safeParse(timestampSchema, 'yesterday').success).toBe(false);
  });
});

describe('Swagger examples', () => {
  const documents = Object.entries(DOCUMENTED).map(([name, [schema]]) => ({
    name,
    nodes: properties(toJson(schema), name),
  }));

  it.each(documents)('$name has a realistic example on every string and number', ({ nodes }) => {
    const missing = nodes
      .filter(({ schema }) => {
        const type = leafType(schema);
        const needsExample =
          type === 'integer' || type === 'number' || (type === 'string' && hasPattern(schema));
        return needsExample && exampleOf(schema) === undefined;
      })
      .map(({ path }) => path);
    expect(missing).toEqual([]);
  });

  it.each(documents)('$name never shows a huge or negative example', ({ nodes }) => {
    const unrealistic = nodes
      .filter(({ schema }) => {
        const example = exampleOf(schema);
        if (typeof example === 'number') {
          return example < 0 || example >= 1_000_000_000;
        }
        return typeof example === 'string' && example.length > 30;
      })
      .map(({ path }) => path);
    expect(unrealistic).toEqual([]);
  });

  it('every example is accepted by its own schema', () => {
    const examples = {
      date: dateStringSchema,
      transactionId: transactionIdSchema,
      memberId: memberIdSchema,
      campaignId: campaignIdSchema,
      userId: userIdSchema,
      timestamp: timestampSchema,
    } as const;
    for (const schema of Object.values(examples)) {
      const json = toJson(schema);
      expect(json.example).toBeDefined();
      expect(safeParse(schema, json.example).success).toBe(true);
    }
  });
});

describe('name examples', () => {
  it('known labels get a realistic example, unknown labels still work', () => {
    expect(toJson(nameSchema('Member name'))).toMatchObject({ example: 'Anna Svensson' });
    expect(toJson(nameSchema('Something else'))).not.toHaveProperty('example');
    expect(parse(nameSchema('Something else'), '  Kim ')).toBe('Kim');
  });
});
