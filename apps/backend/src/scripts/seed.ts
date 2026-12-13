import { rmSync } from 'node:fs';
import { loadConfig } from '../config.ts';
import { MEMORY_DB_PATH, openDatabase } from '../db/connection.ts';
import { migrateToLatest } from '../db/migrations.ts';
import { seedDemoData, toTransactionTable, toUserTable } from '../demo-seed.ts';
import { checkKpiConsistency } from '../modules/dashboard/kpi.repository.ts';

/**
 * `pnpm seed`: deletes the database file at the configured path (`DB_PATH`, default
 * `apps/backend/data/aitdemo.sqlite`), recreates and migrates it, inserts the demo data through
 * the service layer (including the demo users), prints the resulting transactions, checks the
 * KPI aggregates against the raw table and prints the demo accounts.
 *
 * Refuses to run with `NODE_ENV=production` unless `--force` is passed. Stop a running server
 * first: the seed replaces the file under it.
 */
const config = loadConfig();
const force = process.argv.slice(2).includes('--force');

if (config.isProduction && !force) {
  console.error(
    'Refusing to reset the database with NODE_ENV=production. Pass --force to do it anyway.',
  );
  process.exit(1);
}

if (config.dbPath !== MEMORY_DB_PATH) {
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    rmSync(`${config.dbPath}${suffix}`, { force: true });
  }
}

const db = openDatabase(config.dbPath);
try {
  const applied = await migrateToLatest(db);
  const transactions = await seedDemoData(db);
  console.log(`Database: ${config.dbPath}`);
  console.log(`Migrations applied: ${applied.join(', ')}`);
  console.log('Seeded tiers, members, campaigns and transactions:');
  console.table(toTransactionTable(transactions));
  const kpis = await checkKpiConsistency(db);
  if (!kpis.consistent) {
    throw new Error(`KPI aggregates are inconsistent: ${kpis.differences.join('; ')}`);
  }
  console.log('KPI aggregates consistent');
  console.log('Demo users (DEMO ONLY: public passwords, remove for any real use):');
  console.table(toUserTable());
} catch (error) {
  console.error('Seeding failed:', error);
  process.exitCode = 1;
} finally {
  await db.destroy();
}
