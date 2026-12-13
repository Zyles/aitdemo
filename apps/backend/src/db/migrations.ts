import { type Kysely, sql } from 'kysely';
import { type Migration, type MigrationProvider, Migrator } from 'kysely/migration';
import type { AppDb } from './types.ts';

/**
 * In-code migrations, keyed by name (run in name order). They are run on server start and by the
 * seed command. Migrations use `Kysely<unknown>`: they describe the schema as it was at that
 * point and must not depend on the current `Database` interface.
 *
 * Every ID column and every foreign key to an ID is a plain INTEGER (SPEC section 5). The display
 * prefix (`M-`, `C-`, `U-`) never reaches the database. `INTEGER PRIMARY KEY` makes the ID the
 * SQLite rowid, which only accepts integers (SQLite's INTEGER is already 64 bit, there is no
 * separate bigint type); the CHECKs keep text out of the integer foreign key columns (SQLite
 * would otherwise store text there). No key has a range CHECK: the display form simply gets
 * longer (`M-1000000000`).
 *
 * `AUTOINCREMENT` on members, campaigns, transactions and users: SQLite hands out the next number
 * itself and never reuses one, even after a delete. The high-water mark lives in SQLite's own
 * `sqlite_sequence` table (there is no counter table of ours).
 *
 * Transactions have two identifiers (SPEC section 22): the integer `id` (internal, for joins and
 * ordering, never in the API) and `transaction_id`, the text ID the caller sends. The UNIQUE
 * index on `transaction_id` is the idempotency guard: `INSERT ... ON CONFLICT DO NOTHING` writes
 * nothing for a known ID and the service answers with the first transaction instead.
 */
/**
 * The five running totals of every KPI table: non-negative integers, 0 by default. Plain SQL so
 * the three tables share one definition.
 */
const KPI_TOTAL_COLUMNS = sql.raw(`
  transaction_count integer not null default 0 check (transaction_count >= 0),
  amount_minor integer not null default 0 check (amount_minor >= 0),
  points integer not null default 0 check (points >= 0),
  bonus_points integer not null default 0 check (bonus_points >= 0),
  campaign_transaction_count integer not null default 0
    check (campaign_transaction_count between 0 and transaction_count)`);

/** `YYYY-MM` with a real month number. */
const MONTH_FORMAT_CHECK = sql.raw(
  `check (month glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]' and substr(month, 6, 2) between '01' and '12')`,
);

export const migrations: Readonly<Record<string, Migration>> = {
  '0001_initial': {
    async up(db: Kysely<unknown>): Promise<void> {
      await db.schema
        .createTable('tiers')
        .addColumn('code', 'text', (col) => col.primaryKey().notNull())
        .addColumn('name', 'text', (col) => col.notNull())
        .addColumn('earn_rate_milli', 'integer', (col) => col.notNull())
        .addColumn('sort_order', 'integer', (col) => col.notNull().defaultTo(0))
        .addCheckConstraint('tiers_earn_rate_positive', sql`earn_rate_milli > 0`)
        .addCheckConstraint('tiers_sort_order_range', sql`sort_order between 0 and 999`)
        .addCheckConstraint('tiers_name_not_blank', sql`length(trim(name)) > 0`)
        .execute();

      await db.schema
        .createTable('members')
        .addColumn('id', 'integer', (col) => col.primaryKey().autoIncrement().notNull())
        .addColumn('name', 'text', (col) => col.notNull())
        .addColumn('tier_code', 'text', (col) => col.notNull().references('tiers.code'))
        .addColumn('created_at', 'text', (col) => col.notNull())
        .addCheckConstraint('members_name_not_blank', sql`length(trim(name)) > 0`)
        .execute();

      await db.schema
        .createTable('campaigns')
        .addColumn('id', 'integer', (col) => col.primaryKey().autoIncrement().notNull())
        .addColumn('name', 'text', (col) => col.notNull())
        .addColumn('start_date', 'text', (col) => col.notNull())
        .addColumn('end_date', 'text', (col) => col.notNull())
        .addColumn('multiplier_milli', 'integer', (col) => col.notNull())
        .addColumn('tier_codes', 'text', (col) => col.notNull())
        .addColumn('active', 'integer', (col) => col.notNull().defaultTo(1))
        .addCheckConstraint('campaigns_date_order', sql`start_date <= end_date`)
        .addCheckConstraint('campaigns_multiplier_min', sql`multiplier_milli >= 1000`)
        .addCheckConstraint('campaigns_active_bool', sql`active in (0, 1)`)
        // A JSON array with at least one tier code (SPEC section 17: no "empty means every tier").
        // The CASE keeps json_array_length from running on text that is not JSON, so bad JSON is
        // a plain CHECK failure too.
        .addCheckConstraint(
          'campaigns_tier_codes_non_empty',
          sql`case when json_valid(tier_codes) then json_array_length(tier_codes) >= 1 else 0 end`,
        )
        .execute();

      await db.schema
        .createTable('transactions')
        .addColumn('id', 'integer', (col) => col.primaryKey().autoIncrement().notNull())
        .addColumn('transaction_id', 'text', (col) => col.notNull().unique())
        .addColumn('transaction_date', 'text', (col) => col.notNull())
        .addColumn('member_id', 'integer', (col) =>
          col.notNull().references('members.id').onDelete('restrict'),
        )
        .addColumn('tier_code', 'text', (col) =>
          col.notNull().references('tiers.code').onDelete('restrict'),
        )
        .addColumn('amount_minor', 'integer', (col) => col.notNull())
        .addColumn('earn_rate_milli', 'integer', (col) => col.notNull())
        .addColumn('campaign_id', 'integer', (col) =>
          col.references('campaigns.id').onDelete('restrict'),
        )
        .addColumn('multiplier_milli', 'integer', (col) => col.notNull())
        .addColumn('points', 'integer', (col) => col.notNull())
        .addColumn('created_at', 'text', (col) => col.notNull())
        // No range CHECK on `id`: it is internal, never printed, so it has no display width to
        // protect and keeps SQLite's full 64-bit range (about 9.2 * 10^18).
        // The caller's ID (shared TRANSACTION_ID_PATTERN): 1 to 64 characters, starts with a letter
        // or digit, then letters, digits or . _ : / - (GLOB is case sensitive and ASCII only).
        .addCheckConstraint(
          'transactions_transaction_id_format',
          sql`typeof(transaction_id) = 'text'
            and length(transaction_id) between 1 and 64
            and transaction_id glob '[A-Za-z0-9]*'
            and transaction_id not glob '*[^A-Za-z0-9._:/-]*'`,
        )
        .addCheckConstraint('transactions_member_id_integer', sql`typeof(member_id) = 'integer'`)
        .addCheckConstraint(
          'transactions_campaign_id_integer',
          sql`campaign_id is null or typeof(campaign_id) = 'integer'`,
        )
        .addCheckConstraint('transactions_amount_positive', sql`amount_minor > 0`)
        .addCheckConstraint('transactions_earn_rate_positive', sql`earn_rate_milli > 0`)
        .addCheckConstraint('transactions_multiplier_min', sql`multiplier_milli >= 1000`)
        .addCheckConstraint('transactions_points_non_negative', sql`points >= 0`)
        .execute();

      // Transactions are immutable (SPEC section 15): the database itself refuses UPDATE and
      // DELETE, whatever code path tries it. The seed resets by replacing the database file.
      await sql`
        create trigger transactions_no_update before update on transactions
        begin
          select raise(abort, 'transactions are immutable');
        end`.execute(db);
      await sql`
        create trigger transactions_no_delete before delete on transactions
        begin
          select raise(abort, 'transactions are immutable');
        end`.execute(db);

      // Newest first: the list endpoint and the dashboard's "5 most recent" (LIMIT 5) walk these
      // indexes in order and stop, instead of scanning and sorting the table. The member index
      // also serves the member_id foreign key.
      await sql`create index transactions_recent_idx
        on transactions (transaction_date desc, id desc)`.execute(db);
      await sql`create index transactions_member_recent_idx
        on transactions (member_id, transaction_date desc, id desc)`.execute(db);
      await db.schema
        .createIndex('transactions_campaign_idx')
        .on('transactions')
        .column('campaign_id')
        .execute();

      // Login (SPEC section 12). A MEMBER user is linked to exactly one member; an ADMIN to none.
      await db.schema
        .createTable('users')
        .addColumn('id', 'integer', (col) => col.primaryKey().autoIncrement().notNull())
        .addColumn('username', 'text', (col) => col.notNull().unique())
        .addColumn('display_name', 'text', (col) => col.notNull())
        .addColumn('password_hash', 'text', (col) => col.notNull())
        .addColumn('role', 'text', (col) => col.notNull())
        .addColumn('member_id', 'integer', (col) =>
          col.references('members.id').onDelete('restrict'),
        )
        .addColumn('created_at', 'text', (col) => col.notNull())
        .addCheckConstraint(
          'users_username_lower',
          sql`username = lower(username) and length(username) between 1 and 64`,
        )
        .addCheckConstraint('users_role_known', sql`role in ('ADMIN', 'MEMBER')`)
        .addCheckConstraint(
          'users_member_link',
          sql`(role = 'MEMBER' and typeof(member_id) = 'integer') or (role = 'ADMIN' and member_id is null)`,
        )
        .addCheckConstraint('users_password_hash_scrypt', sql`password_hash like 'scrypt$%'`)
        .execute();

      await db.schema
        .createTable('sessions')
        .addColumn('id', 'text', (col) => col.primaryKey().notNull())
        .addColumn('user_id', 'integer', (col) =>
          col.notNull().references('users.id').onDelete('cascade'),
        )
        .addColumn('created_at', 'text', (col) => col.notNull())
        .addColumn('expires_at', 'text', (col) => col.notNull())
        .addCheckConstraint('sessions_id_hex', sql`length(id) = 64 and id not glob '*[^0-9a-f]*'`)
        .execute();
      await db.schema.createIndex('sessions_user_idx').on('sessions').column('user_id').execute();
      await db.schema
        .createIndex('sessions_expires_idx')
        .on('sessions')
        .column('expires_at')
        .execute();

      // KPI aggregates (SPEC section 14, "Aggregate tables"). DERIVED DATA, NOT IMMUTABLE:
      // running totals of `transactions`, so the dashboard never scans that table. They are
      // written in the same DB transaction as each registered transaction (only incremented,
      // because transactions never change), and by `rebuildKpis`, which recomputes them from
      // `transactions`. Nothing else writes them. `tier_code` is the tier snapshot on the
      // transaction. Rebuildable at any time with `pnpm --filter @aitdemo/backend kpi:rebuild`.
      await sql`create table kpi_month_tier (
        month text not null ${MONTH_FORMAT_CHECK},
        tier_code text not null references tiers (code) on delete restrict,
        ${KPI_TOTAL_COLUMNS},
        primary key (month, tier_code)
      ) without rowid`.execute(db);

      await sql`create table kpi_member_month (
        member_id integer not null references members (id) on delete restrict
          check (typeof(member_id) = 'integer'),
        month text not null ${MONTH_FORMAT_CHECK},
        tier_code text not null references tiers (code) on delete restrict,
        ${KPI_TOTAL_COLUMNS},
        primary key (member_id, month, tier_code)
      ) without rowid`.execute(db);

      await sql`create table kpi_member_total (
        member_id integer primary key not null references members (id) on delete restrict,
        ${KPI_TOTAL_COLUMNS}
      )`.execute(db);
      // Top members: walk this index from the top and stop after 5.
      await sql`create index kpi_member_total_points_idx
        on kpi_member_total (points desc, member_id)`.execute(db);
    },
    async down(db: Kysely<unknown>): Promise<void> {
      await db.schema.dropTable('kpi_member_total').execute();
      await db.schema.dropTable('kpi_member_month').execute();
      await db.schema.dropTable('kpi_month_tier').execute();
      await db.schema.dropTable('sessions').execute();
      await db.schema.dropTable('users').execute();
      await sql`drop trigger if exists transactions_no_delete`.execute(db);
      await sql`drop trigger if exists transactions_no_update`.execute(db);
      await db.schema.dropTable('transactions').execute();
      await db.schema.dropTable('campaigns').execute();
      await db.schema.dropTable('members').execute();
      await db.schema.dropTable('tiers').execute();
    },
  },
};

/**
 * Runs every pending migration. Throws when one fails. Returns the names that were applied.
 * `source` is only overridden by tests.
 */
export async function migrateToLatest(
  db: AppDb,
  source: Readonly<Record<string, Migration>> = migrations,
): Promise<string[]> {
  const provider: MigrationProvider = { getMigrations: () => Promise.resolve({ ...source }) };
  const migrator = new Migrator({ db, provider });
  const { error, results = [] } = await migrator.migrateToLatest();
  const failed = results.find((result) => result.status === 'Error');
  if (error !== undefined || failed !== undefined) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Database migration failed${failed === undefined ? '' : ` at ${failed.migrationName}`}: ${reason}`,
      { cause: error },
    );
  }
  return results.filter((result) => result.status === 'Success').map((r) => r.migrationName);
}
