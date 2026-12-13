import { loadConfig } from '../config.ts';
import { openDatabase } from '../db/connection.ts';
import { migrateToLatest } from '../db/migrations.ts';
import { checkKpiConsistency, rebuildKpis } from '../modules/dashboard/kpi.repository.ts';

/**
 * `pnpm --filter @aitdemo/backend kpi:rebuild`: recomputes the three KPI aggregate tables from
 * `transactions` in one DB transaction (the only full scan), then runs the consistency check.
 * Safe to run on a live database: readers see the old numbers until the rebuild commits.
 */
const config = loadConfig();
const db = openDatabase(config.dbPath);
try {
  await migrateToLatest(db);
  const started = performance.now();
  const result = await rebuildKpis(db);
  const ms = Math.round(performance.now() - started);
  console.log(`Database: ${config.dbPath}`);
  console.log(
    `Rebuilt KPI aggregates from ${String(result.transactions)} transaction(s) in ${String(ms)} ms: ` +
      `${String(result.monthTierRows)} kpi_month_tier, ${String(result.memberMonthRows)} ` +
      `kpi_member_month, ${String(result.memberTotalRows)} kpi_member_total row(s).`,
  );
  const check = await checkKpiConsistency(db);
  if (check.consistent) {
    console.log('KPI aggregates consistent');
  } else {
    console.error('KPI aggregates INCONSISTENT after rebuild:');
    for (const line of check.differences) {
      console.error(`  ${line}`);
    }
    process.exitCode = 1;
  }
} catch (error) {
  console.error('KPI rebuild failed:', error);
  process.exitCode = 1;
} finally {
  await db.destroy();
}
