import type { Generated, Kysely, Selectable, Transaction } from 'kysely';

/**
 * Kysely table types. Column names are the SQL names (snake_case). Every ID and foreign key to an
 * ID is a plain integer; repositories map rows to the camelCase DTOs from `@aitdemo/shared` and
 * format IDs for display there (`db/id-mapping.ts`).
 */

export interface TiersTable {
  code: string;
  name: string;
  earn_rate_milli: number;
  sort_order: number;
}

export interface MembersTable {
  /** Plain integer, assigned by SQLite (AUTOINCREMENT). Shown as `M-001` in JSON. */
  id: Generated<number>;
  name: string;
  tier_code: string;
  created_at: string;
}

export interface CampaignsTable {
  /** Plain integer, assigned by SQLite (AUTOINCREMENT). Shown as `C-001` in JSON. */
  id: Generated<number>;
  name: string;
  start_date: string;
  end_date: string;
  multiplier_milli: number;
  /** JSON array of tier codes, at least one (CHECK). There is no "every tier" shortcut. */
  tier_codes: string;
  /** 0 or 1. */
  active: number;
}

export interface TransactionsTable {
  /**
   * Internal key, assigned by SQLite (AUTOINCREMENT). Used for joins and ordering. Never in the
   * API: the public ID of a transaction is `transaction_id` (SPEC section 22).
   */
  id: Generated<number>;
  /**
   * The ID the caller sent (a shop, a till, an admin): unique, 1 to 64 characters. It is the
   * transaction's public ID and its idempotency key.
   */
  transaction_id: string;
  transaction_date: string;
  member_id: number;
  /** Snapshot: the member's tier when the transaction was registered. */
  tier_code: string;
  amount_minor: number;
  /** Snapshot: the tier earn rate used. */
  earn_rate_milli: number;
  /** Snapshot: the campaign applied, or null. */
  campaign_id: number | null;
  /** Snapshot: the multiplier used (1000 when no campaign applied). */
  multiplier_milli: number;
  points: number;
  created_at: string;
}

export interface UsersTable {
  /** Plain integer, assigned by SQLite (AUTOINCREMENT). Shown as `U-001` in JSON. */
  id: Generated<number>;
  /** Stored lower case; unique. */
  username: string;
  display_name: string;
  /** `scrypt$N$r$p$salt$hash`. Never logged or returned. */
  password_hash: string;
  /** `ADMIN` or `MEMBER`. */
  role: string;
  /** Set for `MEMBER`, null for `ADMIN` (CHECK). */
  member_id: number | null;
  created_at: string;
}

export interface SessionsTable {
  /** 32 random bytes as 64 hex characters: the value of the `sid` cookie. */
  id: string;
  user_id: number;
  created_at: string;
  /** ISO timestamp; the session is ignored from this moment on. */
  expires_at: string;
}

/**
 * The five running totals every KPI table holds (SPEC section 14, "Aggregate tables"). Derived
 * from `transactions`; written only by the transaction service and by `rebuildKpis`.
 */
export interface KpiTotals {
  transaction_count: number;
  amount_minor: number;
  points: number;
  /** Points above what the same transaction earns at multiplier 1000. */
  bonus_points: number;
  campaign_transaction_count: number;
}

/** ALL scope: one row per month and tier snapshot. */
export interface KpiMonthTierTable extends KpiTotals {
  /** `YYYY-MM`. */
  month: string;
  tier_code: string;
}

/** MEMBER scope: one row per member, month and tier snapshot. */
export interface KpiMemberMonthTable extends KpiTotals {
  member_id: number;
  month: string;
  tier_code: string;
}

/** One row per member with transactions: member totals and the top members list. */
export interface KpiMemberTotalTable extends KpiTotals {
  member_id: number;
}

export interface Database {
  tiers: TiersTable;
  members: MembersTable;
  campaigns: CampaignsTable;
  transactions: TransactionsTable;
  users: UsersTable;
  sessions: SessionsTable;
  kpi_month_tier: KpiMonthTierTable;
  kpi_member_month: KpiMemberMonthTable;
  kpi_member_total: KpiMemberTotalTable;
}

/** The app's Kysely instance. */
export type AppDb = Kysely<Database>;

/** Anything queries can run on: the root instance or an open DB transaction. */
export type DbExecutor = Kysely<Database> | Transaction<Database>;

export type TierRow = Selectable<TiersTable>;
export type MemberRow = Selectable<MembersTable>;
export type CampaignRow = Selectable<CampaignsTable>;
export type TransactionRow = Selectable<TransactionsTable>;
