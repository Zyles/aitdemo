import { BASE_MULTIPLIER_MILLI, calculatePoints, POINTS_DIVISOR } from '@aitdemo/shared';
import { sql } from 'kysely';
import type {
  AppDb,
  DbExecutor,
  KpiMemberMonthTable,
  KpiMemberTotalTable,
  KpiMonthTierTable,
  KpiTotals,
} from '../../db/types.ts';

/**
 * KPI aggregate tables (SPEC section 14, "Aggregate tables"): running totals of `transactions`
 * so the dashboard never scans that table.
 *
 * - `addTransactionToKpis` is the incremental path. The transaction service calls it in the same
 *   DB transaction as the insert: three upserts that only add. A rejected registration rolls
 *   them back with the insert.
 * - `rebuildKpis` recomputes everything from `transactions` (the only full scan).
 * - `checkKpiConsistency` compares the tables with a `GROUP BY` over `transactions`.
 * - The `read*` functions are what the dashboard uses; none of them touches `transactions`.
 */

/** The snapshot fields of a registered transaction that the aggregates need. */
export interface KpiTransaction {
  readonly memberId: number;
  /** `YYYY-MM-DD`. */
  readonly transactionDate: string;
  /** Tier snapshot. */
  readonly tierCode: string;
  readonly amountMinor: number;
  /** Earn rate snapshot. */
  readonly earnRateMilli: number;
  readonly campaignId: number | null;
  readonly points: number;
}

/** `2026-03-10 -> 2026-03`. Months come from the date string: no `Date`, no time zones. */
export function monthOf(date: string): string {
  return date.slice(0, 7);
}

/**
 * Points above what the transaction would earn without a campaign, from the row's own snapshot
 * with the shared formula (so it never changes when configuration changes, and is never < 0).
 */
export function bonusPointsOf(
  tx: Pick<KpiTransaction, 'amountMinor' | 'earnRateMilli' | 'points'>,
) {
  const base = calculatePoints({
    amountMinor: tx.amountMinor,
    earnRateMilli: tx.earnRateMilli,
    multiplierMilli: BASE_MULTIPLIER_MILLI,
  });
  return Math.max(0, tx.points - base);
}

/** The amounts one transaction adds to every table it touches. */
export function kpiDeltaOf(tx: KpiTransaction): KpiTotals {
  return {
    transaction_count: 1,
    amount_minor: tx.amountMinor,
    points: tx.points,
    bonus_points: bonusPointsOf(tx),
    campaign_transaction_count: tx.campaignId === null ? 0 : 1,
  };
}

/** `ON CONFLICT DO UPDATE SET col = col + excluded.col` for the five totals. */
const ADD_EXCLUDED = {
  transaction_count: sql<number>`transaction_count + excluded.transaction_count`,
  amount_minor: sql<number>`amount_minor + excluded.amount_minor`,
  points: sql<number>`points + excluded.points`,
  bonus_points: sql<number>`bonus_points + excluded.bonus_points`,
  campaign_transaction_count: sql<number>`campaign_transaction_count + excluded.campaign_transaction_count`,
};

/**
 * Adds one registered transaction to the three aggregate tables. Must run in the same DB
 * transaction as the insert of the row. The only incremental writer of these tables.
 */
export async function addTransactionToKpis(db: DbExecutor, tx: KpiTransaction): Promise<void> {
  const delta = kpiDeltaOf(tx);
  const month = monthOf(tx.transactionDate);
  await db
    .insertInto('kpi_month_tier')
    .values({ month, tier_code: tx.tierCode, ...delta })
    .onConflict((oc) => oc.columns(['month', 'tier_code']).doUpdateSet(ADD_EXCLUDED))
    .execute();
  await db
    .insertInto('kpi_member_month')
    .values({ member_id: tx.memberId, month, tier_code: tx.tierCode, ...delta })
    .onConflict((oc) => oc.columns(['member_id', 'month', 'tier_code']).doUpdateSet(ADD_EXCLUDED))
    .execute();
  await db
    .insertInto('kpi_member_total')
    .values({ member_id: tx.memberId, ...delta })
    .onConflict((oc) => oc.column('member_id').doUpdateSet(ADD_EXCLUDED))
    .execute();
}

// ---------------------------------------------------------------------------------------------
// Rebuild and consistency check
// ---------------------------------------------------------------------------------------------

function emptyTotals(): KpiTotals {
  return {
    transaction_count: 0,
    amount_minor: 0,
    points: 0,
    bonus_points: 0,
    campaign_transaction_count: 0,
  };
}

/** Adds `delta` to the row stored under `key`, creating it with `create` first if needed. */
function accumulate<R extends KpiTotals>(
  rows: Map<string, R>,
  key: string,
  create: () => R,
  delta: KpiTotals,
): void {
  const row = rows.get(key) ?? create();
  row.transaction_count += delta.transaction_count;
  row.amount_minor += delta.amount_minor;
  row.points += delta.points;
  row.bonus_points += delta.bonus_points;
  row.campaign_transaction_count += delta.campaign_transaction_count;
  rows.set(key, row);
}

/** Keys are joined with a character that cannot appear in a month, tier code or integer. */
const KEY_SEPARATOR = '|';

/** Rows read per page during a rebuild: memory stays bounded however large the table is. */
const REBUILD_PAGE_SIZE = 5000;
/** Rows per multi-row INSERT (8 columns each, far below SQLite's variable limit). */
const INSERT_CHUNK_SIZE = 500;

function chunks<T>(items: readonly T[], size: number): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    result.push(items.slice(i, i + size));
  }
  return result;
}

export interface KpiRebuildResult {
  /** Transactions read. */
  readonly transactions: number;
  readonly monthTierRows: number;
  readonly memberMonthRows: number;
  readonly memberTotalRows: number;
}

async function readTransactionPage(db: DbExecutor, afterId: number) {
  return db
    .selectFrom('transactions')
    .select([
      'id',
      'member_id',
      'transaction_date',
      'tier_code',
      'amount_minor',
      'earn_rate_milli',
      'campaign_id',
      'points',
    ])
    .where('id', '>', afterId)
    .orderBy('id')
    .limit(REBUILD_PAGE_SIZE)
    .execute();
}

/**
 * Empties the three aggregate tables and recomputes them from `transactions`, in one DB
 * transaction (readers see either the old or the new numbers). The only full scan of
 * `transactions` in the KPI code, paged by primary key. Uses the stored snapshot fields and the
 * same `kpiDeltaOf` as the incremental path.
 */
export function rebuildKpis(db: AppDb): Promise<KpiRebuildResult> {
  return db.transaction().execute(async (trx) => {
    await trx.deleteFrom('kpi_month_tier').execute();
    await trx.deleteFrom('kpi_member_month').execute();
    await trx.deleteFrom('kpi_member_total').execute();

    const monthTier = new Map<string, KpiMonthTierTable>();
    const memberMonth = new Map<string, KpiMemberMonthTable>();
    const memberTotal = new Map<string, KpiMemberTotalTable>();
    let count = 0;
    let afterId = 0;
    for (;;) {
      // Pages depend on the previous page's last ID, so they are read one after the other.
      // oxlint-disable-next-line no-await-in-loop
      const page = await readTransactionPage(trx, afterId);
      for (const row of page) {
        const delta = kpiDeltaOf({
          memberId: row.member_id,
          transactionDate: row.transaction_date,
          tierCode: row.tier_code,
          amountMinor: row.amount_minor,
          earnRateMilli: row.earn_rate_milli,
          campaignId: row.campaign_id,
          points: row.points,
        });
        const month = monthOf(row.transaction_date);
        const memberId = row.member_id;
        const tierCode = row.tier_code;
        accumulate(
          monthTier,
          [month, tierCode].join(KEY_SEPARATOR),
          () => ({ month, tier_code: tierCode, ...emptyTotals() }),
          delta,
        );
        accumulate(
          memberMonth,
          [String(memberId), month, tierCode].join(KEY_SEPARATOR),
          () => ({ member_id: memberId, month, tier_code: tierCode, ...emptyTotals() }),
          delta,
        );
        accumulate(
          memberTotal,
          String(memberId),
          () => ({ member_id: memberId, ...emptyTotals() }),
          delta,
        );
      }
      count += page.length;
      const last = page.at(-1);
      if (last === undefined || page.length < REBUILD_PAGE_SIZE) {
        break;
      }
      afterId = last.id;
    }

    // Chunks are written one after the other inside the same DB transaction.
    for (const chunk of chunks([...monthTier.values()], INSERT_CHUNK_SIZE)) {
      // oxlint-disable-next-line no-await-in-loop
      await trx.insertInto('kpi_month_tier').values(chunk).execute();
    }
    for (const chunk of chunks([...memberMonth.values()], INSERT_CHUNK_SIZE)) {
      // oxlint-disable-next-line no-await-in-loop
      await trx.insertInto('kpi_member_month').values(chunk).execute();
    }
    for (const chunk of chunks([...memberTotal.values()], INSERT_CHUNK_SIZE)) {
      // oxlint-disable-next-line no-await-in-loop
      await trx.insertInto('kpi_member_total').values(chunk).execute();
    }
    return {
      transactions: count,
      monthTierRows: monthTier.size,
      memberMonthRows: memberMonth.size,
      memberTotalRows: memberTotal.size,
    };
  });
}

/**
 * The bonus as SQL, for the independent cross-check only: the shared formula
 * `floor(amount * rate * multiplier / POINTS_DIVISOR)` at multiplier 1000, clamped at 0 per row
 * like `bonusPointsOf`. The constants are inlined as integer literals: a bound JS number is a
 * REAL in better-sqlite3, which would turn the division into a fractional one. With integer
 * operands SQLite's division truncates, which is the floor for these positive values. Products
 * stay below 2^63.
 */
const SQL_BONUS = sql<number>`sum(max(0, points - (amount_minor * earn_rate_milli * ${sql.lit(BASE_MULTIPLIER_MILLI)}) / ${sql.lit(POINTS_DIVISOR)}))`;

const TOTALS_FROM_TRANSACTIONS = sql`
  count(*) as transaction_count,
  sum(amount_minor) as amount_minor,
  sum(points) as points,
  ${SQL_BONUS} as bonus_points,
  count(campaign_id) as campaign_transaction_count`;

type KeyedTotals = Map<string, string>;

function totalsText(row: KpiTotals): string {
  return [
    row.transaction_count,
    row.amount_minor,
    row.points,
    row.bonus_points,
    row.campaign_transaction_count,
  ].join(',');
}

function byMonthTier(rows: readonly KpiMonthTierTable[]): KeyedTotals {
  return new Map(rows.map((r) => [[r.month, r.tier_code].join(KEY_SEPARATOR), totalsText(r)]));
}

function byMemberMonth(rows: readonly KpiMemberMonthTable[]): KeyedTotals {
  return new Map(
    rows.map((r) => [
      [String(r.member_id), r.month, r.tier_code].join(KEY_SEPARATOR),
      totalsText(r),
    ]),
  );
}

function byMember(rows: readonly KpiMemberTotalTable[]): KeyedTotals {
  return new Map(rows.map((r) => [String(r.member_id), totalsText(r)]));
}

function compareMaps(table: string, expected: KeyedTotals, actual: KeyedTotals): string[] {
  const differences: string[] = [];
  for (const [key, value] of expected) {
    const found = actual.get(key);
    if (found !== value) {
      differences.push(`${table}[${key}]: expected ${value}, found ${found ?? 'no row'}`);
    }
  }
  for (const [key, value] of actual) {
    if (!expected.has(key)) {
      differences.push(`${table}[${key}]: unexpected row ${value}`);
    }
  }
  return differences;
}

export interface KpiCheckResult {
  readonly consistent: boolean;
  /** One line per differing row (empty when consistent). */
  readonly differences: readonly string[];
}

/**
 * Compares the three aggregate tables with a `GROUP BY` over `transactions` (a full scan, so
 * for the seed command, tests and operations, never for a request). The bonus is recomputed in
 * SQL, independently of the JavaScript path that maintains the tables.
 */
export async function checkKpiConsistency(db: DbExecutor): Promise<KpiCheckResult> {
  const month = sql<string>`substr(transaction_date, 1, 7)`;
  const [monthTierExpected, memberMonthExpected, memberTotalExpected] = await Promise.all([
    sql<KpiMonthTierTable>`
      select ${month} as month, tier_code, ${TOTALS_FROM_TRANSACTIONS}
      from transactions group by 1, 2`.execute(db),
    sql<KpiMemberMonthTable>`
      select member_id, ${month} as month, tier_code, ${TOTALS_FROM_TRANSACTIONS}
      from transactions group by 1, 2, 3`.execute(db),
    sql<KpiMemberTotalTable>`
      select member_id, ${TOTALS_FROM_TRANSACTIONS}
      from transactions group by 1`.execute(db),
  ]);
  const [monthTierActual, memberMonthActual, memberTotalActual] = await Promise.all([
    db.selectFrom('kpi_month_tier').selectAll().execute(),
    db.selectFrom('kpi_member_month').selectAll().execute(),
    db.selectFrom('kpi_member_total').selectAll().execute(),
  ]);

  const differences = [
    ...compareMaps(
      'kpi_month_tier',
      byMonthTier(monthTierExpected.rows),
      byMonthTier(monthTierActual),
    ),
    ...compareMaps(
      'kpi_member_month',
      byMemberMonth(memberMonthExpected.rows),
      byMemberMonth(memberMonthActual),
    ),
    ...compareMaps(
      'kpi_member_total',
      byMember(memberTotalExpected.rows),
      byMember(memberTotalActual),
    ),
  ];
  return { consistent: differences.length === 0, differences };
}

// ---------------------------------------------------------------------------------------------
// Reads for the dashboard: aggregate tables only
// ---------------------------------------------------------------------------------------------

/** Sum of the five totals, 0 for an empty selection. */
const SUM_TOTALS = sql`
  coalesce(sum(transaction_count), 0) as transaction_count,
  coalesce(sum(amount_minor), 0) as amount_minor,
  coalesce(sum(points), 0) as points,
  coalesce(sum(bonus_points), 0) as bonus_points,
  coalesce(sum(campaign_transaction_count), 0) as campaign_transaction_count`;

export interface MonthTotals extends KpiTotals {
  readonly month: string;
}

export interface TierTotals {
  readonly tier_code: string;
  readonly transaction_count: number;
  readonly points: number;
}

/** ALL scope headline KPIs: a sum over `kpi_month_tier` (months x tiers rows). */
export function readShopTotalsQuery() {
  return sql<KpiTotals>`select ${SUM_TOTALS} from kpi_month_tier`;
}

export async function readShopTotals(db: DbExecutor): Promise<KpiTotals> {
  const { rows } = await readShopTotalsQuery().execute(db);
  return rows[0] ?? emptyTotals();
}

export function readShopMonthsQuery() {
  return sql<MonthTotals>`select month, ${SUM_TOTALS} from kpi_month_tier
    group by month order by month`;
}

export async function readShopMonths(db: DbExecutor): Promise<MonthTotals[]> {
  return (await readShopMonthsQuery().execute(db)).rows;
}

export function readShopTiersQuery() {
  return sql<TierTotals>`select tier_code, sum(transaction_count) as transaction_count,
    sum(points) as points from kpi_month_tier group by tier_code`;
}

export async function readShopTiers(db: DbExecutor): Promise<TierTotals[]> {
  return (await readShopTiersQuery().execute(db)).rows;
}

/** One member's totals: a primary-key lookup. */
export function readMemberTotalsQuery(memberId: number) {
  return sql<KpiTotals>`select ${SUM_TOTALS} from kpi_member_total where member_id = ${memberId}`;
}

export async function readMemberTotals(db: DbExecutor, memberId: number): Promise<KpiTotals> {
  const { rows } = await readMemberTotalsQuery(memberId).execute(db);
  return rows[0] ?? emptyTotals();
}

/** One member's months: a range read on the `member_id` prefix of the primary key. */
export function readMemberMonthsQuery(memberId: number) {
  return sql<MonthTotals>`select month, ${SUM_TOTALS} from kpi_member_month
    where member_id = ${memberId} group by month order by month`;
}

export async function readMemberMonths(db: DbExecutor, memberId: number): Promise<MonthTotals[]> {
  return (await readMemberMonthsQuery(memberId).execute(db)).rows;
}

export function readMemberTiersQuery(memberId: number) {
  return sql<TierTotals>`select tier_code, sum(transaction_count) as transaction_count,
    sum(points) as points from kpi_member_month where member_id = ${memberId} group by tier_code`;
}

export async function readMemberTiers(db: DbExecutor, memberId: number): Promise<TierTotals[]> {
  return (await readMemberTiersQuery(memberId).execute(db)).rows;
}

export interface TopMemberRow {
  readonly member_id: number;
  readonly member_name: string;
  readonly tier_name: string;
  readonly transaction_count: number;
  readonly points: number;
}

/** Top members by points, ties by member ID: walks `kpi_member_total_points_idx` and stops. */
export function readTopMembersQuery(limit: number) {
  return sql<TopMemberRow>`select k.member_id, m.name as member_name, t.name as tier_name,
      k.transaction_count, k.points
    from kpi_member_total k
    join members m on m.id = k.member_id
    join tiers t on t.code = m.tier_code
    order by k.points desc, k.member_id
    limit ${limit}`;
}

export async function readTopMembers(db: DbExecutor, limit: number): Promise<TopMemberRow[]> {
  return (await readTopMembersQuery(limit).execute(db)).rows;
}
