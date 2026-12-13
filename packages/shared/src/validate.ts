/**
 * The one validation entry point (SPEC section 21, decision 2): `validate(schema, value)` returns
 * `Result<Static<T>, FieldErrors>` with the shared messages, for the backend (request bodies,
 * query strings, path params), the frontend (form resolvers) and tests.
 *
 * How it works:
 *
 * 1. `normalize` copies the input along the schema: unknown properties are dropped (decision 6)
 *    and strings whose rules say `trim` are trimmed (decision 4), so `'   '` is still "required".
 * 2. A walk over schema and value checks the JSON Schema keywords and the custom rules from
 *    `schema-rules.ts`, in a fixed order and with fixed stop rules, and collects the messages from `messages.ts`.
 * 3. The schema compiled with TypeBox `Compile` (once per schema object, cached) gives the final
 *    answer and the static type. If it rejects a value the walk accepted (a keyword the walk does
 *    not model), its own errors are reported, so nothing invalid ever passes.
 */
import type { Static, TSchema } from 'typebox';
import { Compile, type Validator } from 'typebox/compile';
import { isValidDateString } from './dates.ts';
import { messages } from './messages.ts';
import { err, ok, type Result } from './result.ts';
import {
  isList,
  isRecord,
  keyword,
  listKeyword,
  numberKeyword,
  propertiesOf,
  requiredOf,
  rulesOf,
  schemaKeyword,
  stringKeyword,
  type Message,
  type RuleKeyword,
  type SchemaRules,
} from './schema-rules.ts';

/** `fieldErrors` of the API error envelope: `{ amount: ['Amount must be greater than 0'] }`. */
export type FieldErrors = Record<string, string[]>;

/** Key used in `fieldErrors` for issues that are not attached to a field (the value itself). */
export const FORM_ERROR_KEY = '_form';

/** An issue located by path segments: `['tierCodes', 0]`, `[]` for the value itself. */
export interface PathIssue {
  readonly path: readonly (string | number)[];
  readonly message: string;
}

/**
 * An issue as TypeBox (`Validator.Errors`) and Ajv report it: a JSON Pointer `instancePath`
 * (`/tierCodes/0`), the keyword and its params. A `required` error points at the object; the
 * missing names are in `params.requiredProperties` (TypeBox) or `params.missingProperty` (Ajv).
 */
export interface PointerIssue {
  readonly instancePath: string;
  readonly keyword?: string;
  readonly params?: unknown;
  readonly message?: string | undefined;
}

export type ValidationIssue = PathIssue | PointerIssue;

function joinPath(path: readonly (string | number)[]): string {
  return path.length === 0 ? FORM_ERROR_KEY : path.map(String).join('.');
}

/** `/tierCodes/0` -> `['tierCodes', '0']` (JSON Pointer, with `~1` and `~0` decoded). */
function pointerSegments(pointer: string): string[] {
  if (pointer === '') {
    return [];
  }
  return pointer
    .slice(1)
    .split('/')
    .map((segment) => segment.replaceAll('~1', '/').replaceAll('~0', '~'));
}

/** The `fieldErrors` keys of a pointer issue (several for one TypeBox `required` error). */
function pointerKeys(issue: PointerIssue): string[] {
  const base = pointerSegments(issue.instancePath);
  if (issue.keyword !== 'required' || !isRecord(issue.params)) {
    return [joinPath(base)];
  }
  const { requiredProperties, missingProperty } = issue.params;
  const missing = isList(requiredProperties) ? requiredProperties : [missingProperty];
  return missing
    .filter((name): name is string => typeof name === 'string')
    .map((name) => joinPath([...base, name]));
}

/**
 * Groups issues into `fieldErrors`: nested paths are joined with `.` (`tierCodes.0`), issues on
 * the value itself go under `FORM_ERROR_KEY`, a message appears once per field. Accepts the
 * issues `validate` produces and TypeBox or Ajv errors (`instancePath`), for example Fastify's
 * `error.validation`.
 */
export function toFieldErrors(issues: readonly ValidationIssue[]): FieldErrors {
  const result: FieldErrors = {};
  for (const issue of issues) {
    const keys = 'path' in issue ? [joinPath(issue.path)] : pointerKeys(issue);
    const message = issue.message ?? messages.defaults.invalid;
    for (const key of keys) {
      const existing = result[key];
      if (existing === undefined) {
        result[key] = [message];
      } else if (!existing.includes(message)) {
        existing.push(message);
      }
    }
  }
  return result;
}

// ---------------------------------------------------------------------------------------------
// normalize
// ---------------------------------------------------------------------------------------------

/** The one non-null branch of a nullable `anyOf: [T, { type: 'null' }]`, else `undefined`. */
function nullableBranch(branches: readonly unknown[]): object | undefined {
  const nonNull = branches.filter((branch) => !isRecord(branch) || branch.type !== 'null');
  const [only] = nonNull;
  return nonNull.length === 1 && isRecord(only) ? only : undefined;
}

function normalizeNode(schema: object, value: unknown): unknown {
  const branches = listKeyword(schema, 'anyOf');
  if (branches !== undefined) {
    const inner = nullableBranch(branches);
    return value === null || inner === undefined ? value : normalizeNode(inner, value);
  }
  const type = keyword(schema, 'type');
  if (type === 'object' && isRecord(value)) {
    return normalizeObject(schema, value);
  }
  if (type === 'array' && isList(value)) {
    const items = schemaKeyword(schema, 'items');
    return value.map((item) => (items === undefined ? item : normalizeNode(items, item)));
  }
  if (typeof value === 'string' && rulesOf(schema)?.trim === true) {
    return value.trim();
  }
  return value;
}

function normalizeObject(schema: object, value: Readonly<Record<string, unknown>>): unknown {
  const result: Record<string, unknown> = {};
  const properties = propertiesOf(schema);
  for (const [name, child] of properties) {
    // `undefined` (a form field without a value) is the same as a missing property, as in JSON.
    const field = value[name];
    if (field !== undefined) {
      result[name] = normalizeNode(child, field);
    }
  }
  const additional = schemaKeyword(schema, 'additionalProperties');
  if (additional !== undefined) {
    const known = new Set(properties.map(([name]) => name));
    for (const [name, item] of Object.entries(value)) {
      if (!known.has(name)) {
        result[name] = normalizeNode(additional, item);
      }
    }
  }
  return result;
}

/**
 * Copies `value` along `schema` before validation: properties the schema does not list are
 * dropped (unless `additionalProperties` is a schema, as in a record), properties set to
 * `undefined` are dropped, and strings whose rules say `trim` (names, the login username) are
 * trimmed. Values of the wrong type are kept as they
 * are, so `validate` can report them. Never throws; does not modify `value`.
 */
export function normalize(schema: TSchema, value: unknown): unknown {
  return normalizeNode(schema, value);
}

// ---------------------------------------------------------------------------------------------
// The rule walk: the checks run in a fixed order, with stop rules
// ---------------------------------------------------------------------------------------------

interface Issue extends PathIssue {
  /** `false` stops the remaining checks of every enclosing node (a non-continuable issue). */
  readonly continuable: boolean;
}

/** A failed keyword check, before its message is looked up. */
interface Failure {
  readonly keyword: RuleKeyword;
  readonly fallback: string;
  readonly abort?: boolean;
}

function text(message: Message, value: unknown): string {
  return typeof message === 'string' ? message : message(value);
}

const patterns = new Map<string, RegExp>();

function matches(pattern: string, value: string): boolean {
  let regex = patterns.get(pattern);
  if (regex === undefined) {
    regex = new RegExp(pattern, 'u');
    patterns.set(pattern, regex);
  }
  return regex.test(value);
}

function stringFailures(schema: object, value: string): Failure[] {
  const failures: Failure[] = [];
  const minLength = numberKeyword(schema, 'minLength');
  if (minLength !== undefined && value.length < minLength) {
    failures.push({
      keyword: 'minLength',
      fallback: messages.defaults.minLength(minLength),
    });
  }
  const maxLength = numberKeyword(schema, 'maxLength');
  if (maxLength !== undefined && value.length > maxLength) {
    failures.push({
      keyword: 'maxLength',
      fallback: messages.defaults.maxLength(maxLength),
    });
  }
  const pattern = stringKeyword(schema, 'pattern');
  if (pattern !== undefined && !matches(pattern, value)) {
    failures.push({
      keyword: 'pattern',
      fallback: messages.defaults.pattern(pattern),
    });
  }
  // `date` is the only format checked here (a real calendar date); TypeBox checks the others.
  const format = stringKeyword(schema, 'format');
  if (format === 'date' && !isValidDateString(value)) {
    failures.push({
      keyword: 'format',
      fallback: messages.defaults.format(format),
    });
  }
  return failures;
}

function numberFailures(schema: object, integer: boolean, value: number): Failure[] {
  const failures: Failure[] = [];
  if (integer && !Number.isInteger(value)) {
    // A fraction stops every other check of the value (the integer check).
    return [{ keyword: 'integer', fallback: messages.defaults.integer, abort: true }];
  }
  if (integer && !Number.isSafeInteger(value)) {
    failures.push({ keyword: 'integer', fallback: messages.defaults.integer });
  }
  const exclusiveMinimum = numberKeyword(schema, 'exclusiveMinimum');
  if (exclusiveMinimum !== undefined && value <= exclusiveMinimum) {
    failures.push({
      keyword: 'exclusiveMinimum',
      fallback: messages.defaults.exclusiveMinimum(exclusiveMinimum),
    });
  }
  const minimum = numberKeyword(schema, 'minimum');
  if (minimum !== undefined && value < minimum) {
    failures.push({
      keyword: 'minimum',
      fallback: messages.defaults.minimum(minimum),
    });
  }
  const exclusiveMaximum = numberKeyword(schema, 'exclusiveMaximum');
  if (exclusiveMaximum !== undefined && value >= exclusiveMaximum) {
    failures.push({
      keyword: 'exclusiveMaximum',
      fallback: messages.defaults.exclusiveMaximum(exclusiveMaximum),
    });
  }
  // On an integer, `maximum: Number.MAX_SAFE_INTEGER` only documents the safe-integer check above.
  const maximum = numberKeyword(schema, 'maximum');
  const impliedBySafeInteger =
    integer && maximum !== undefined && maximum >= Number.MAX_SAFE_INTEGER;
  if (maximum !== undefined && !impliedBySafeInteger && value > maximum) {
    failures.push({
      keyword: 'maximum',
      fallback: messages.defaults.maximum(maximum),
    });
  }
  return failures;
}

function arrayFailures(schema: object, value: readonly unknown[]): Failure[] {
  const failures: Failure[] = [];
  const minItems = numberKeyword(schema, 'minItems');
  if (minItems !== undefined && value.length < minItems) {
    failures.push({
      keyword: 'minItems',
      fallback: messages.defaults.minItems(minItems),
    });
  }
  const maxItems = numberKeyword(schema, 'maxItems');
  if (maxItems !== undefined && value.length > maxItems) {
    failures.push({
      keyword: 'maxItems',
      fallback: messages.defaults.maxItems(maxItems),
    });
  }
  // Primitive items (tier codes) compare by value; object items are left to the compiled check.
  if (keyword(schema, 'uniqueItems') === true && new Set(value).size !== value.length) {
    failures.push({
      keyword: 'uniqueItems',
      fallback: messages.defaults.uniqueItems,
    });
  }
  return failures;
}

function objectFailures(schema: object, value: Readonly<Record<string, unknown>>): Failure[] {
  const minProperties = numberKeyword(schema, 'minProperties');
  // A property sent as `undefined` does not count (a form may hold one).
  const present = Object.values(value).filter((field) => field !== undefined).length;
  return minProperties !== undefined && present < minProperties
    ? [
        {
          keyword: 'minProperties',
          fallback: messages.defaults.minProperties(minProperties),
        },
      ]
    : [];
}

/** Message for a missing value or a value of the wrong JSON type. */
function typeMessage(rules: SchemaRules | undefined, expected: string, value: unknown): string {
  const labelled = value === undefined ? (rules?.required ?? rules?.type) : rules?.type;
  return labelled === undefined ? messages.defaults.type(expected, value) : text(labelled, value);
}

class Walk {
  readonly issues: Issue[] = [];

  /** True when an issue recorded since `start` stops further checks (an aborted check). */
  private abortedSince(start: number): boolean {
    return this.issues.slice(start).some((issue) => !issue.continuable);
  }

  private report(path: readonly (string | number)[], message: string, continuable: boolean): void {
    this.issues.push({ path, message, continuable });
  }

  node(schema: object, value: unknown, path: readonly (string | number)[]): void {
    const branches = listKeyword(schema, 'anyOf');
    if (branches !== undefined) {
      // Only `T | null` is walked; any other union is left to the compiled check.
      const inner = nullableBranch(branches);
      if (inner !== undefined && value !== null) {
        this.node(inner, value, path);
      }
      return;
    }
    const rules = rulesOf(schema);
    const allowed = listKeyword(schema, 'enum');
    if (allowed !== undefined) {
      if (!allowed.includes(value)) {
        const message = rules?.type ?? messages.defaults.enum(allowed);
        this.report(path, text(message, value), false);
      }
      return;
    }
    const type = stringKeyword(schema, 'type') ?? '';
    const start = this.issues.length;
    let failures: Failure[];
    switch (type) {
      case 'string':
        if (typeof value !== 'string') {
          this.report(path, typeMessage(rules, type, value), false);
          this.lengthOfWrongType(schema, rules, ['minLength', 'maxLength'], value, path);
          return;
        }
        failures = stringFailures(schema, value);
        break;
      case 'number':
      case 'integer':
        if (typeof value !== 'number' || !Number.isFinite(value)) {
          this.report(path, typeMessage(rules, type, value), false);
          return;
        }
        failures = numberFailures(schema, type === 'integer', value);
        break;
      case 'boolean':
        if (typeof value !== 'boolean') {
          this.report(path, typeMessage(rules, type, value), false);
        }
        return;
      case 'array':
        if (!isList(value)) {
          this.report(path, typeMessage(rules, type, value), false);
          this.lengthOfWrongType(schema, rules, ['minItems', 'maxItems'], value, path);
          return;
        }
        this.items(schema, value, path);
        failures = arrayFailures(schema, value);
        break;
      case 'object':
        if (!isRecord(value)) {
          this.report(path, typeMessage(rules, type, value), false);
          return;
        }
        this.properties(schema, value, path);
        failures = objectFailures(schema, value);
        break;
      default:
        // No type (or `null`): left to the compiled check.
        return;
    }
    this.rules(rules, failures, value, path, start);
  }

  /**
   * The length checks run on any value that has a length, even
   * after a type error: `id: []` gave "Transaction ID must be a string" and "Transaction ID is
   * required". Kept so the messages for such input stay the same. The default text names what
   * was received (`expected array to have >=1 items` for an array sent as a string field).
   */
  private lengthOfWrongType(
    schema: object,
    rules: SchemaRules | undefined,
    [minKeyword, maxKeyword]: readonly [RuleKeyword, RuleKeyword],
    value: unknown,
    path: readonly (string | number)[],
  ): void {
    if (typeof value !== 'string' && !isList(value)) {
      return;
    }
    const isText = typeof value === 'string';
    const min = numberKeyword(schema, minKeyword);
    if (min !== undefined && value.length < min) {
      const fallback = isText ? messages.defaults.minLength(min) : messages.defaults.minItems(min);
      this.report(path, text(rules?.keywords[minKeyword] ?? fallback, value), true);
    }
    const max = numberKeyword(schema, maxKeyword);
    if (max !== undefined && value.length > max) {
      const fallback = isText ? messages.defaults.maxLength(max) : messages.defaults.maxItems(max);
      this.report(path, text(rules?.keywords[maxKeyword] ?? fallback, value), true);
    }
  }

  /** Keyword failures in order, then the custom refinements, until a check aborts. */
  private rules(
    rules: SchemaRules | undefined,
    failures: readonly Failure[],
    value: unknown,
    path: readonly (string | number)[],
    start: number,
  ): void {
    let aborted = this.abortedSince(start);
    for (const failure of failures) {
      if (aborted) {
        return;
      }
      const abort = failure.abort === true || rules?.abort.includes(failure.keyword) === true;
      const message = rules?.keywords[failure.keyword] ?? failure.fallback;
      this.report(path, text(message, value), !abort);
      aborted = abort;
    }
    for (const refinement of rules?.refine ?? []) {
      if (aborted) {
        return;
      }
      if (!refinement.check(value)) {
        const at = refinement.path === undefined ? path : [...path, refinement.path];
        const abort = refinement.abort === true;
        this.report(at, text(refinement.message, value), !abort);
        aborted = abort;
      }
    }
  }

  private items(schema: object, value: readonly unknown[], path: readonly (string | number)[]) {
    const items = schemaKeyword(schema, 'items');
    if (items !== undefined) {
      value.forEach((item, index) => {
        this.node(items, item, [...path, index]);
      });
    }
  }

  private properties(
    schema: object,
    value: Readonly<Record<string, unknown>>,
    path: readonly (string | number)[],
  ): void {
    const required = new Set(requiredOf(schema));
    const properties = propertiesOf(schema);
    for (const [name, child] of properties) {
      const field = value[name];
      if (field !== undefined || required.has(name)) {
        this.node(child, field, [...path, name]);
      }
    }
    const additional = schemaKeyword(schema, 'additionalProperties');
    if (additional !== undefined) {
      const known = new Set(properties.map(([name]) => name));
      for (const [name, field] of Object.entries(value)) {
        if (!known.has(name)) {
          this.node(additional, field, [...path, name]);
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Compiled validators and the public helpers
// ---------------------------------------------------------------------------------------------

const validators = new WeakMap<TSchema, Validator>();

/** The TypeBox validator for `schema`, compiled on first use and cached per schema object. */
function validatorFor(schema: TSchema): Validator {
  let validator = validators.get(schema);
  if (validator === undefined) {
    validator = Compile(schema);
    validators.set(schema, validator);
  }
  return validator;
}

/**
 * The one place where a runtime check vouches for a static type: true when the validator
 * compiled from `schema` accepts `value`, so `value` is a `Static<T>`. TypeBox's own
 * `Check` predicate is typed for the schema it was compiled from; the cache above stores
 * validators for any schema, so this predicate restores the link without a type assertion.
 */
function conforms<T extends TSchema>(schema: T, value: unknown): value is Static<T> {
  return validatorFor(schema).Check(value);
}

/**
 * Validates `value` against a shared TypeBox schema. Returns the normalized value (unknown
 * properties dropped, `trim` applied) or `fieldErrors` with the shared messages, for example
 * `{ amount: ['Amount must be greater than 0'] }`, `{ _form: [...] }` for errors on the value
 * itself, `{ 'tierCodes.0': [...] }` for nested ones.
 */
export function validate<T extends TSchema>(
  schema: T,
  value: unknown,
): Result<Static<T>, FieldErrors> {
  const input = normalize(schema, value);
  const walk = new Walk();
  walk.node(schema, input, []);
  if (walk.issues.length > 0) {
    return err(toFieldErrors(walk.issues));
  }
  if (conforms(schema, input)) {
    return ok(input);
  }
  return err(toFieldErrors(validatorFor(schema).Errors(input)));
}

/** Thrown by `parse`: the `fieldErrors` of the rejected value. */
export class SchemaValidationError extends Error {
  readonly fieldErrors: FieldErrors;

  constructor(fieldErrors: FieldErrors) {
    super(`Validation failed: ${JSON.stringify(fieldErrors)}`);
    this.name = 'SchemaValidationError';
    this.fieldErrors = fieldErrors;
  }
}

/** Like `validate`, but returns the value or throws `SchemaValidationError`. For tests and scripts. */
export function parse<T extends TSchema>(schema: T, value: unknown): Static<T> {
  const result = validate(schema, value);
  if (result.ok) {
    return result.value;
  }
  throw new SchemaValidationError(result.error);
}

export type SafeParseResult<T> =
  | { readonly success: true; readonly data: T }
  | { readonly success: false; readonly error: FieldErrors };

/** `validate` with a `safeParse` result shape (`success`, `data`, `error`). For tests. */
export function safeParse<T extends TSchema>(
  schema: T,
  value: unknown,
): SafeParseResult<Static<T>> {
  const result = validate(schema, value);
  return result.ok
    ? { success: true, data: result.value }
    : { success: false, error: result.error };
}

type OptionalKeys<T> = {
  [K in keyof T]-?: T extends Record<K, T[K]> ? never : K;
}[keyof T];

/**
 * `Static<T>` whose optional properties also accept `undefined` (`name?: string | undefined`)
 *  With `exactOptionalPropertyTypes`, this keeps code that
 *  passes `{ name: maybeName }` compiling. Shallow: nested objects keep `Static`'s optional keys.
 */
export type Infer<T extends TSchema> = OptionalAsUndefined<Static<T>>;

export type OptionalAsUndefined<T> = {
  [K in keyof T]: K extends OptionalKeys<T> ? T[K] | undefined : T[K];
};
