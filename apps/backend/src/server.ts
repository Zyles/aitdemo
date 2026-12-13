import { buildApp } from './app.ts';
import { loadConfig } from './config.ts';
import { openDatabase } from './db/connection.ts';
import { migrateToLatest } from './db/migrations.ts';
import { listTiers } from './modules/tiers/tiers.repository.ts';

/**
 * Process entry point: open and migrate the database, build the app, listen, and close
 * everything on SIGINT/SIGTERM.
 */
const config = loadConfig();
const db = openDatabase(config.dbPath);
await migrateToLatest(db);

const app = await buildApp({
  db,
  logger: { level: config.logLevel },
  frontendDistDir: config.isProduction ? config.frontendDistDir : undefined,
  cookieSecure: config.cookieSecure,
});

let shuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  app.log.info(`${signal} received, shutting down`);
  let exitCode = 0;
  try {
    await app.close();
  } catch (error) {
    app.log.error({ err: error }, 'Error while closing the HTTP server');
    exitCode = 1;
  }
  try {
    await db.destroy();
  } catch (error) {
    app.log.error({ err: error }, 'Error while closing the database');
    exitCode = 1;
  }
  process.exit(exitCode);
}

process.once('SIGINT', () => void shutdown('SIGINT'));
process.once('SIGTERM', () => void shutdown('SIGTERM'));

try {
  await app.listen({ port: config.port, host: config.host });
  app.log.info(
    `Database ${config.dbPath} (${config.nodeEnv}). API http://${config.host}:${String(config.port)}/api/v1, ` +
      `Swagger UI http://${config.host}:${String(config.port)}/docs`,
  );
  if ((await listTiers(db)).length === 0) {
    app.log.warn('The database has no tiers yet. Run `pnpm seed` to create the demo data.');
  }
} catch (error) {
  app.log.error({ err: error }, 'Failed to start the server');
  await db.destroy();
  process.exit(1);
}
