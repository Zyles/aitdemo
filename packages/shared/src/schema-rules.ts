/**
 * Validation rules that JSON Schema cannot express: the user-visible message for each keyword
 * (taken from `messages.ts`), which failures stop further checks on a field ("abort"), whether a
 * string is trimmed first, and custom checks (ID number, SEK amount, date order, ...).
 *
 * Rules are attached to a TypeBox schema under a symbol key. Symbol keys are invisible to
 * `JSON.stringify`, Ajv, fast-json-stringify and `@fastify/swagger`, so the OpenAPI document
 * stays plain JSON Schema; they survive `Type.Optional` (which copies the schema with spread).
 * They are lost if a schema is cloned through JSON: `validate` then falls back to the generic
 * `messages.defaults`.
 *
 * This file is also the one place that reads JSON Schema keywords from a `TSchema` (whose
 * TypeScript type does not list them): `keyword()` and the typed readers below narrow the
 * `unknown` value instead of casting.
 */
import type { TSchema } from 'typebox';

/** A message, or a function of the rejected value (the SEK amount names the exact problem). */
export type Message = string | ((value: unknown) => string);

/** JSON Schema keywords `validate` checks itself, in the order it checks them. */
export type RuleKeyword =
  | 'minLength'
  | 'maxLength'
  | 'pattern'
  | 'format'
  | 'integer'
  | 'exclusiveMinimum'
  | 'minimum'
  | 'exclusiveMaximum'
  | 'maximum'
  | 'minItems'
  | 'maxItems'
  | 'uniqueItems'
  | 'minProperties';

/** A custom check that runs after the keyword checks of the same schema node. */
export interface Refinement {
  /** Called with a value that already has the schema's JSON type. `false` means invalid. */
  readonly check: (value: unknown) => boolean;
  readonly message: Message;
  /** Object refinements: report the message on this property instead of on the object. */
  readonly path?: string;
  /** Stop checking this node after a failure (default: continue). */
  readonly abort?: boolean;
}

export interface SchemaRulesInit {
  /** Message when the value is missing (`undefined`). */
  readonly required?: Message;
  /** Message when the value has the wrong JSON type (or, for an enum, is not one of the values). */
  readonly type?: Message;
  /** Message per failed keyword. Keywords without a message use `messages.defaults`. */
  readonly keywords?: Partial<Record<RuleKeyword, Message>>;
  /** Keywords whose failure stops the remaining checks of this node (the rest of the checks are skipped). */
  readonly abort?: readonly RuleKeyword[];
  /** Trim the string before it is checked (`normalize`). */
  readonly trim?: boolean;
  readonly refine?: readonly Refinement[];
}

/** The rules of one schema node. A class so `rulesOf` can recognise it without a cast. */
export class SchemaRules implements SchemaRulesInit {
  readonly required?: Message;
  readonly type?: Message;
  readonly keywords: Partial<Record<RuleKeyword, Message>>;
  readonly abort: readonly RuleKeyword[];
  readonly trim: boolean;
  readonly refine: readonly Refinement[];

  constructor(init: SchemaRulesInit) {
    if (init.required !== undefined) {
      this.required = init.required;
    }
    if (init.type !== undefined) {
      this.type = init.type;
    }
    this.keywords = init.keywords ?? {};
    this.abort = init.abort ?? [];
    this.trim = init.trim ?? false;
    this.refine = init.refine ?? [];
  }
}

const RULES = Symbol('@aitdemo/shared/rules');

/** Attaches validation rules to a schema (mutates and returns the same schema object). */
export function withRules<T extends TSchema>(schema: T, rules: SchemaRulesInit): T {
  return Object.defineProperty(schema, RULES, {
    value: new SchemaRules(rules),
    enumerable: true,
    configurable: true,
    writable: true,
  });
}

/** The rules attached with `withRules`, or `undefined`. */
export function rulesOf(schema: object): SchemaRules | undefined {
  const value: unknown = Reflect.get(schema, RULES);
  return value instanceof SchemaRules ? value : undefined;
}

/** True for a JSON object (not `null`, not an array). */
export function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** `Array.isArray` that narrows to `unknown[]` instead of `any[]`. */
export function isList(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}

/** Reads one JSON Schema keyword. */
export function keyword(schema: object, name: string): unknown {
  const value: unknown = Reflect.get(schema, name);
  return value;
}

export function numberKeyword(schema: object, name: string): number | undefined {
  const value = keyword(schema, name);
  return typeof value === 'number' ? value : undefined;
}

export function stringKeyword(schema: object, name: string): string | undefined {
  const value = keyword(schema, name);
  return typeof value === 'string' ? value : undefined;
}

/** A keyword whose value is a schema (`items`, `additionalProperties`). */
export function schemaKeyword(schema: object, name: string): object | undefined {
  const value = keyword(schema, name);
  return isRecord(value) ? value : undefined;
}

/** `properties` as `[name, schema]` pairs. */
export function propertiesOf(schema: object): [string, object][] {
  const value = keyword(schema, 'properties');
  if (!isRecord(value)) {
    return [];
  }
  return Object.entries(value).filter((entry): entry is [string, object] => isRecord(entry[1]));
}

/** `required` as a list of property names. */
export function requiredOf(schema: object): string[] {
  const value = keyword(schema, 'required');
  return isList(value) ? value.filter((name): name is string => typeof name === 'string') : [];
}

/** A keyword whose value is a list (`enum`, `anyOf`). */
export function listKeyword(schema: object, name: string): readonly unknown[] | undefined {
  const value = keyword(schema, name);
  return isList(value) ? value : undefined;
}
