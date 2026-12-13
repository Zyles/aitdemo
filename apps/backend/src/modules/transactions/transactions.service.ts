import type { TransactionDto } from '@aitdemo/shared';
import type { DataScope } from '../../auth/scope.ts';
import { toDisplayId } from '../../db/id-mapping.ts';
import type { AppDb, DbExecutor } from '../../db/types.ts';
import { forbidden, notFound, transactionIdReused } from '../../errors.ts';
import { addTransactionToKpis } from '../dashboard/kpi.repository.ts';
import { calculateBreakdown, type PointsInput } from '../points/points.service.ts';
import {
  findTransaction,
  insertTransaction,
  listTransactions,
  type TransactionFilter,
} from './transactions.repository.ts';

/**
 * `POST /transactions` after the route parsed the member ID: `id` is the transaction ID the
 * caller chose (public ID and idempotency key, SPEC section 22), `memberId` the stored integer.
 */
export interface CreateTransactionInput extends PointsInput {
  readonly id: string;
}

/** What `create` did: wrote a new row, or answered a repeat of an earlier request. */
export interface CreateTransactionResult {
  /** The stored transaction: the new one, or on a replay the original, untouched. */
  readonly transaction: TransactionDto;
  /** True when the transaction ID already existed with the same details (nothing was written). */
  readonly replayed: boolean;
}

export interface TransactionsService {
  /**
   * A member user always gets their own transactions only; asking for another member's is a 403.
   */
  list(filter: TransactionFilter, scope: DataScope): Promise<TransactionDto[]>;
  /**
   * One transaction by its public ID (the one the caller sent). A member user can read only
   * their own; any other ID is a 404.
   */
  get(id: string, scope: DataScope): Promise<TransactionDto>;
  /**
   * Registers a transaction with its points snapshot, idempotently by transaction ID: a repeat
   * with the same member, date and amount returns the first transaction (`replayed`), a repeat
   * with different details is a 409. Transactions are never changed later.
   */
  create(input: CreateTransactionInput): Promise<CreateTransactionResult>;
}

export interface TransactionsServiceOptions {
  /** Clock for `createdAt`. Tests may pin it. */
  readonly now?: () => Date;
}

function transactionNotFound(id: string) {
  return notFound(`Transaction ${id} was not found`);
}

async function requireTransaction(db: DbExecutor, id: string): Promise<TransactionDto> {
  const tx = await findTransaction(db, id);
  if (tx === undefined) {
    throw transactionNotFound(id);
  }
  return tx;
}

/**
 * What identifies a request as "the same purchase": member, date and amount, nothing derived
 * (points, tier and campaign are calculated, so a changed rule never makes a repeat look new).
 */
function sameDetails(
  stored: TransactionDto,
  requested: { memberId: number; transactionDate: string; amountMinor: number },
): boolean {
  return (
    stored.memberId === toDisplayId('member', requested.memberId) &&
    stored.transactionDate === requested.transactionDate &&
    stored.amountMinor === requested.amountMinor
  );
}

export const OWN_TRANSACTIONS_ONLY_MESSAGE = 'You can only see your own transactions';

/** Applies the caller's scope to a list filter (403 when a member asks for someone else). */
export function scopeTransactionFilter(
  filter: TransactionFilter,
  scope: DataScope,
): TransactionFilter {
  if (scope.kind === 'ALL') {
    return filter;
  }
  if (filter.memberId !== undefined && filter.memberId !== scope.memberId) {
    throw forbidden(OWN_TRANSACTIONS_ONLY_MESSAGE);
  }
  return { ...filter, memberId: scope.memberId };
}

export function createTransactionsService(
  db: AppDb,
  options: TransactionsServiceOptions = {},
): TransactionsService {
  const now = options.now ?? (() => new Date());

  return {
    async list(filter, scope) {
      return listTransactions(db, scopeTransactionFilter(filter, scope));
    },

    async get(id, scope) {
      const tx = await requireTransaction(db, id);
      // Another member's transaction looks exactly like one that does not exist.
      if (scope.kind === 'MEMBER' && tx.memberId !== toDisplayId('member', scope.memberId)) {
        throw transactionNotFound(id);
      }
      return tx;
    },

    /**
     * One DB transaction: validate the member and amount (400 on the field), calculate the points
     * with the shared rules, then one statement, `INSERT ... ON CONFLICT (transaction_id) DO
     * NOTHING`. The UNIQUE index is the only check, so a normal registration costs no lookup
     * first and a race between two requests with the same new ID needs no special case: SQLite
     * runs the writes one after the other and the second one simply finds the row.
     * - New ID: the row is inserted with its snapshot and added to the three KPI aggregate
     *   tables in the same DB transaction (the aggregates can never disagree with the rows).
     * - Known ID: nothing was written. The stored row is returned when the member, date and
     *   amount match (a replay), otherwise the request is refused with a 409 and rolled back.
     */
    async create(input) {
      return db.transaction().execute(async (trx) => {
        const { memberId, tierCode, campaignKey, breakdown } = await calculateBreakdown(trx, input);
        const inserted = await insertTransaction(trx, {
          transactionId: input.id,
          transactionDate: input.transactionDate,
          memberId,
          tierCode,
          amountMinor: breakdown.amountMinor,
          earnRateMilli: breakdown.earnRateMilli,
          campaignId: campaignKey,
          multiplierMilli: breakdown.multiplierMilli,
          points: breakdown.points,
          createdAt: now().toISOString(),
        });
        const stored = await requireTransaction(trx, input.id);
        if (!inserted) {
          const requested = {
            memberId,
            transactionDate: input.transactionDate,
            amountMinor: breakdown.amountMinor,
          };
          if (!sameDetails(stored, requested)) {
            throw transactionIdReused(input.id);
          }
          return { transaction: stored, replayed: true };
        }
        await addTransactionToKpis(trx, {
          memberId,
          transactionDate: input.transactionDate,
          tierCode,
          amountMinor: breakdown.amountMinor,
          earnRateMilli: breakdown.earnRateMilli,
          campaignId: campaignKey,
          points: breakdown.points,
        });
        return { transaction: stored, replayed: false };
      });
    },
  };
}
