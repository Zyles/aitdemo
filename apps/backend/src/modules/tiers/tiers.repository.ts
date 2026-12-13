import type { Tier } from '@aitdemo/shared';
import { sql } from 'kysely';
import type { DbExecutor, TierRow, TiersTable } from '../../db/types.ts';

export function toTier(row: TierRow): Tier {
  return {
    code: row.code,
    name: row.name,
    earnRateMilli: row.earn_rate_milli,
    sortOrder: row.sort_order,
  };
}

export async function listTiers(db: DbExecutor): Promise<Tier[]> {
  const rows = await db
    .selectFrom('tiers')
    .selectAll()
    .orderBy('sort_order')
    .orderBy('code')
    .execute();
  return rows.map(toTier);
}

export async function findTier(db: DbExecutor, code: string): Promise<Tier | undefined> {
  const row = await db.selectFrom('tiers').selectAll().where('code', '=', code).executeTakeFirst();
  return row === undefined ? undefined : toTier(row);
}

export interface NewTier {
  readonly code: string;
  readonly name: string;
  readonly earnRateMilli: number;
}

/**
 * Inserts one tier last in display order (`POST /tiers`): `sort_order` is the highest existing
 * value + 1, or 0 when there are no tiers. One `INSERT ... SELECT` statement, so two concurrent
 * creates can never read the same highest value. The constraints are the guards: a duplicate code
 * is a primary key violation, and a position above 999 fails the `tiers_sort_order_range` CHECK.
 */
export async function insertTierLast(db: DbExecutor, tier: NewTier): Promise<Tier> {
  const row = await db
    .insertInto('tiers')
    .columns(['code', 'name', 'earn_rate_milli', 'sort_order'])
    .expression(
      db
        .selectFrom('tiers')
        .select((eb) => [
          eb.val(tier.code).as('code'),
          eb.val(tier.name).as('name'),
          eb.val(tier.earnRateMilli).as('earn_rate_milli'),
          sql<number>`coalesce(max(sort_order), -1) + 1`.as('sort_order'),
        ]),
    )
    .returningAll()
    .executeTakeFirstOrThrow();
  return toTier(row);
}

/** Inserts tiers in one statement with the given sort order (seed and tests). */
export async function insertTiers(db: DbExecutor, tiers: readonly Tier[]): Promise<void> {
  if (tiers.length === 0) {
    return;
  }
  await db
    .insertInto('tiers')
    .values(
      tiers.map((tier) => ({
        code: tier.code,
        name: tier.name,
        earn_rate_milli: tier.earnRateMilli,
        sort_order: tier.sortOrder,
      })),
    )
    .execute();
}

export interface TierPatch {
  readonly name?: string | undefined;
  readonly earnRateMilli?: number | undefined;
}

export async function updateTier(db: DbExecutor, code: string, patch: TierPatch): Promise<void> {
  const values: Partial<TiersTable> = {};
  if (patch.name !== undefined) {
    values.name = patch.name;
  }
  if (patch.earnRateMilli !== undefined) {
    values.earn_rate_milli = patch.earnRateMilli;
  }
  if (Object.keys(values).length === 0) {
    return;
  }
  await db.updateTable('tiers').set(values).where('code', '=', code).execute();
}
