import { existsSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';

/** Runtime configuration, read from environment variables with defaults. No secrets. */
export interface AppConfig {
  /** `NODE_ENV`, default `development`. */
  readonly nodeEnv: string;
  /** True when `NODE_ENV=production`: the server then also serves the built frontend. */
  readonly isProduction: boolean;
  /** `HOST`, default `127.0.0.1`. */
  readonly host: string;
  /** `PORT`, default `3001`. */
  readonly port: number;
  /**
   * Absolute path of the SQLite file. `DB_PATH`, default `data/aitdemo.sqlite`. Relative paths
   * are resolved against the backend package directory, never against the current directory.
   */
  readonly dbPath: string;
  /** Built frontend served in production: `<repo>/apps/frontend/dist`. */
  readonly frontendDistDir: string;
  /** Fastify (pino) log level. `LOG_LEVEL`, default `info`. */
  readonly logLevel: string;
  /** `COOKIE_SECURE=true` adds `Secure` to the session cookie (https only). Default false. */
  readonly cookieSecure: boolean;
}

export const DEFAULT_PORT = 3001;
export const DEFAULT_HOST = '127.0.0.1';
export const DEFAULT_DB_RELATIVE_PATH = join('data', 'aitdemo.sqlite');

/**
 * Walks up from `startDir` to the nearest directory that contains a `package.json`. Works from
 * `src/` (dev, tests) and from `dist/` (built server) alike.
 */
export function findPackageRoot(
  startDir: string,
  fileExists: (path: string) => boolean = existsSync,
): string {
  let current = resolve(startDir);
  for (;;) {
    if (fileExists(join(current, 'package.json'))) {
      return current;
    }
    const parent = dirname(current);
    if (parent === current) {
      throw new Error(`No package.json found above ${startDir}`);
    }
    current = parent;
  }
}

/** The `apps/backend` directory. */
export const BACKEND_ROOT = findPackageRoot(import.meta.dirname);

function parsePort(value: string | undefined): number {
  if (value === undefined || value.trim() === '') {
    return DEFAULT_PORT;
  }
  const port = Number(value);
  if (!Number.isInteger(port) || port < 0 || port > 65_535) {
    throw new Error(`PORT must be an integer from 0 to 65535, got "${value}"`);
  }
  return port;
}

function nonEmpty(value: string | undefined): string | undefined {
  return value === undefined || value.trim() === '' ? undefined : value.trim();
}

/** Resolves a DB path the way the server and the seed command do. `:memory:` is kept as is. */
export function resolveDbPath(value: string | undefined, backendRoot: string = BACKEND_ROOT) {
  const raw = nonEmpty(value) ?? DEFAULT_DB_RELATIVE_PATH;
  if (raw === ':memory:' || isAbsolute(raw)) {
    return raw;
  }
  return resolve(backendRoot, raw);
}

export function loadConfig(
  env: Readonly<Record<string, string | undefined>> = process.env,
  backendRoot: string = BACKEND_ROOT,
): AppConfig {
  const nodeEnv = nonEmpty(env['NODE_ENV']) ?? 'development';
  return {
    nodeEnv,
    isProduction: nodeEnv === 'production',
    host: nonEmpty(env['HOST']) ?? DEFAULT_HOST,
    port: parsePort(env['PORT']),
    dbPath: resolveDbPath(env['DB_PATH'], backendRoot),
    frontendDistDir: resolve(backendRoot, '..', 'frontend', 'dist'),
    logLevel: nonEmpty(env['LOG_LEVEL']) ?? 'info',
    cookieSecure: nonEmpty(env['COOKIE_SECURE'])?.toLowerCase() === 'true',
  };
}
