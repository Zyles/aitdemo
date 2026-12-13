import { type FieldErrors, formatId, type IdPrefix, parseId } from '@aitdemo/shared';
import { notFound, validationError } from '../errors.ts';

/**
 * The single boundary between stored IDs and display IDs (SPEC section 5).
 *
 * The database stores every ID as a plain integer (`members.id = 1`). JSON carries the display
 * form (`"M-001"`). Repositories format integers on the way out with `toDisplayId`; routes parse
 * incoming display IDs with `parseDisplayId` and friends. Services only see integers.
 */

/**
 * Entities with a sequential display ID. Transactions are not here: their public ID is the one
 * the caller sends (SPEC section 22) and their integer key never leaves the database.
 */
export type IdEntity = 'member' | 'campaign' | 'user';

/** Display prefix per entity. Lives in code only, never in the database. */
export const ENTITY_PREFIX = {
  member: 'M',
  campaign: 'C',
  user: 'U',
} as const satisfies Record<IdEntity, IdPrefix>;

/** Name used in messages: "Member M-404 was not found". */
export const ENTITY_NAME: Record<IdEntity, string> = {
  member: 'Member',
  campaign: 'Campaign',
  user: 'User',
};

/** `toDisplayId('member', 7) -> "M-007"`. */
export function toDisplayId(entity: IdEntity, n: number): string {
  return formatId(ENTITY_PREFIX[entity], n);
}

/** `toDisplayId` for nullable foreign keys. */
export function toDisplayIdOrNull(entity: IdEntity, n: number | null): string | null {
  return n === null ? null : toDisplayId(entity, n);
}

/**
 * `"M-007"` and `"M-0007"` -> `7`. Returns `null` unless the value matches
 * `^<PREFIX>-\d{3,}$` for this entity and the number is a safe integer from 1.
 */
export function parseDisplayId(entity: IdEntity, value: string): number | null {
  const parsed = parseId(value, ENTITY_PREFIX[entity]);
  if (parsed === null) {
    return null;
  }
  return parsed.value;
}

/** The user-facing message for an ID that does not parse. */
export function invalidIdMessage(entity: IdEntity): string {
  return `${ENTITY_NAME[entity]} ID must look like ${toDisplayId(entity, 1)}`;
}

/**
 * Parses several display IDs from one request body and reports every bad one at once as a
 * 400 `VALIDATION_ERROR` keyed by request field. Call `assertValid()` before using the numbers.
 */
export class IncomingIds {
  readonly #errors: FieldErrors = {};

  /** The parsed number, or 0 after recording a field error (never used: see `assertValid`). */
  parse(field: string, entity: IdEntity, value: string): number {
    const n = parseDisplayId(entity, value);
    if (n === null) {
      this.#errors[field] = [invalidIdMessage(entity)];
      return 0;
    }
    return n;
  }

  /** Throws the collected field errors, if any. */
  assertValid(): void {
    if (Object.keys(this.#errors).length > 0) {
      throw validationError({ ...this.#errors });
    }
  }
}

/** Parses one request field (body or query), throwing a 400 on that field when it does not parse. */
export function parseFieldId(field: string, entity: IdEntity, value: string): number {
  const ids = new IncomingIds();
  const n = ids.parse(field, entity, value);
  ids.assertValid();
  return n;
}

/**
 * Parses an ID from the URL path. A path ID that does not parse cannot name an existing
 * resource, so it is a 404, exactly like an unknown ID.
 */
export function parsePathId(entity: IdEntity, value: string): number {
  const n = parseDisplayId(entity, value);
  if (n === null) {
    throw notFound(`${ENTITY_NAME[entity]} ${value} was not found`);
  }
  return n;
}
