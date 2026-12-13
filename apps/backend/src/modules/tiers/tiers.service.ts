import {
  type CreateTierRequest,
  MAX_SORT_ORDER,
  type Tier,
  type TierDto,
  type UpdateTierRequest,
} from '@aitdemo/shared';
import { constraintKind, isUniqueViolation } from '../../db/sqlite-errors.ts';
import type { AppDb, DbExecutor } from '../../db/types.ts';
import { conflict, notFound } from '../../errors.ts';
import { findTier, insertTierLast, listTiers, updateTier } from './tiers.repository.ts';

export interface TiersService {
  list(): Promise<TierDto[]>;
  create(input: CreateTierRequest): Promise<TierDto>;
  update(code: string, input: UpdateTierRequest): Promise<TierDto>;
}

/** 409 when the next display position would be above 999 (the `tiers_sort_order_range` CHECK). */
export const SORT_ORDER_EXHAUSTED_MESSAGE = `No room for another tier: sortOrder ends at ${String(MAX_SORT_ORDER)}`;

export function tierAlreadyExistsMessage(code: string): string {
  return `Tier ${code} already exists`;
}

function isSortOrderRangeViolation(error: unknown): boolean {
  return (
    constraintKind(error) === 'check' &&
    error instanceof Error &&
    error.message.includes('tiers_sort_order_range')
  );
}

async function requireTier(db: DbExecutor, code: string): Promise<Tier> {
  const tier = await findTier(db, code);
  if (tier === undefined) {
    throw notFound(`Tier ${code} was not found`);
  }
  return tier;
}

export function createTiersService(db: AppDb): TiersService {
  return {
    list: () => listTiers(db),

    /**
     * Adds a tier last in display order. No pre-check: the primary key rejects a duplicate code
     * (also when two requests race) and the CHECK rejects a position above 999; both are 409.
     */
    async create(input) {
      try {
        return await insertTierLast(db, input);
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw conflict(tierAlreadyExistsMessage(input.code));
        }
        if (isSortOrderRangeViolation(error)) {
          throw conflict(SORT_ORDER_EXHAUSTED_MESSAGE);
        }
        throw error;
      }
    },

    update(code, input) {
      return db.transaction().execute(async (trx) => {
        await requireTier(trx, code);
        // Stored transactions keep their snapshot (tier code and earn rate); only transactions
        // registered from now on use the new values.
        await updateTier(trx, code, input);
        return requireTier(trx, code);
      });
    },
  };
}
