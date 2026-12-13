import type { TransactionDto } from '@aitdemo/shared';
import { toDisplayId, toDisplayIdOrNull } from '../../db/id-mapping.ts';
import type { DbExecutor } from '../../db/types.ts';

/**
 * Transactions are immutable (SPEC section 15): this repository can insert and read, and has
 * deliberately no update or delete function. The database triggers refuse both anyway.
 */

function transactionDtoQuery(db: DbExecutor) {
  return db
    .selectFrom('transactions')
    .innerJoin('members', 'members.id', 'transactions.member_id')
    .innerJoin('tiers', 'tiers.code', 'transactions.tier_code')
    .leftJoin('campaigns', 'campaigns.id', 'transactions.campaign_id')
    .select([
      'transactions.transaction_id',
      'transactions.transaction_date',
      'transactions.member_id',
      'members.name as member_name',
      'transactions.tier_code',
      'tiers.name as tier_name',
      'transactions.amount_minor',
      'transactions.earn_rate_milli',
      'transactions.campaign_id',
      'campaigns.name as campaign_name',
      'transactions.multiplier_milli',
      'transactions.points',
      'transactions.created_at',
    ]);
}

interface TransactionDtoRow {
  transaction_id: string;
  transaction_date: string;
  member_id: number;
  member_name: string;
  tier_code: string;
  tier_name: string;
  amount_minor: number;
  earn_rate_milli: number;
  campaign_id: number | null;
  campaign_name: string | null;
  multiplier_milli: number;
  points: number;
  created_at: string;
}

/**
 * Row to DTO. The transaction's public ID is the caller's `transaction_id`; its integer key is not
 * selected at all. Member and campaign integers become display IDs (`M-002`, `C-001`) here.
 */
function toTransactionDto(row: TransactionDtoRow): TransactionDto {
  return {
    id: row.transaction_id,
    transactionDate: row.transaction_date,
    memberId: toDisplayId('member', row.member_id),
    memberName: row.member_name,
    tierCode: row.tier_code,
    tierName: row.tier_name,
    amountMinor: row.amount_minor,
    earnRateMilli: row.earn_rate_milli,
    campaignId: toDisplayIdOrNull('campaign', row.campaign_id),
    campaignName: row.campaign_name,
    multiplierMilli: row.multiplier_milli,
    points: row.points,
    createdAt: row.created_at,
  };
}

export interface TransactionFilter {
  readonly memberId?: number | undefined;
  readonly dateFrom?: string | undefined;
  readonly dateTo?: string | undefined;
  /** At most this many rows (the newest). */
  readonly limit?: number | undefined;
}

/**
 * Transactions sorted by date (newest first), then by registration order (newest first, the
 * internal integer key). Optional filters on member and an inclusive date range.
 */
export async function listTransactions(
  db: DbExecutor,
  filter: TransactionFilter,
): Promise<TransactionDto[]> {
  let builder = transactionDtoQuery(db);
  if (filter.memberId !== undefined) {
    builder = builder.where('transactions.member_id', '=', filter.memberId);
  }
  if (filter.dateFrom !== undefined) {
    builder = builder.where('transactions.transaction_date', '>=', filter.dateFrom);
  }
  if (filter.dateTo !== undefined) {
    builder = builder.where('transactions.transaction_date', '<=', filter.dateTo);
  }
  builder = builder
    .orderBy('transactions.transaction_date', 'desc')
    .orderBy('transactions.id', 'desc');
  if (filter.limit !== undefined) {
    builder = builder.limit(filter.limit);
  }
  const rows = await builder.execute();
  return rows.map(toTransactionDto);
}

/** The transaction with this public ID (the caller's `transaction_id`), or undefined. */
export async function findTransaction(
  db: DbExecutor,
  transactionId: string,
): Promise<TransactionDto | undefined> {
  const row = await transactionDtoQuery(db)
    .where('transactions.transaction_id', '=', transactionId)
    .executeTakeFirst();
  return row === undefined ? undefined : toTransactionDto(row);
}

/** A new transaction row with its snapshot. Member and campaign are stored integers. */
export interface NewTransaction {
  /** The caller's transaction ID (public ID and idempotency key). */
  readonly transactionId: string;
  readonly transactionDate: string;
  readonly memberId: number;
  readonly tierCode: string;
  readonly amountMinor: number;
  readonly earnRateMilli: number;
  readonly campaignId: number | null;
  readonly multiplierMilli: number;
  readonly points: number;
  readonly createdAt: string;
}

/**
 * Inserts a transaction with its snapshot in one statement (SQLite assigns the internal key).
 * `ON CONFLICT (transaction_id) DO NOTHING` makes the UNIQUE index the only check: a known
 * transaction ID writes nothing and raises no error. Returns true for a new row, false when the
 * ID already existed. (A refused insert still uses up one internal key; the key is never shown
 * and has 64 bits, so that is a gap, not a cost.)
 */
export async function insertTransaction(db: DbExecutor, tx: NewTransaction): Promise<boolean> {
  const row = await db
    .insertInto('transactions')
    .values({
      transaction_id: tx.transactionId,
      transaction_date: tx.transactionDate,
      member_id: tx.memberId,
      tier_code: tx.tierCode,
      amount_minor: tx.amountMinor,
      earn_rate_milli: tx.earnRateMilli,
      campaign_id: tx.campaignId,
      multiplier_milli: tx.multiplierMilli,
      points: tx.points,
      created_at: tx.createdAt,
    })
    .onConflict((conflict) => conflict.column('transaction_id').doNothing())
    .returning('id')
    .executeTakeFirst();
  return row !== undefined;
}

export interface TransactionCountFilter {
  readonly memberId?: number;
  readonly campaignId?: number;
}

export async function countTransactions(
  db: DbExecutor,
  filter: TransactionCountFilter = {},
): Promise<number> {
  let builder = db.selectFrom('transactions').select((eb) => eb.fn.countAll<number>().as('count'));
  if (filter.memberId !== undefined) {
    builder = builder.where('member_id', '=', filter.memberId);
  }
  if (filter.campaignId !== undefined) {
    builder = builder.where('campaign_id', '=', filter.campaignId);
  }
  const row = await builder.executeTakeFirstOrThrow();
  return row.count;
}
