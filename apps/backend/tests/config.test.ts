import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import {
  BACKEND_ROOT,
  DEFAULT_HOST,
  DEFAULT_PORT,
  findPackageRoot,
  loadConfig,
  resolveDbPath,
} from '../src/config.ts';

const ROOT = resolve('/srv/aitdemo/apps/backend');

describe('loadConfig', () => {
  it('uses the defaults', () => {
    const config = loadConfig({}, ROOT);
    expect(config).toEqual({
      nodeEnv: 'development',
      isProduction: false,
      host: DEFAULT_HOST,
      port: DEFAULT_PORT,
      dbPath: join(ROOT, 'data', 'aitdemo.sqlite'),
      frontendDistDir: resolve(ROOT, '..', 'frontend', 'dist'),
      logLevel: 'info',
      cookieSecure: false,
    });
    expect(DEFAULT_PORT).toBe(3001);
    expect(DEFAULT_HOST).toBe('127.0.0.1');
  });

  it('reads the environment', () => {
    const config = loadConfig(
      {
        NODE_ENV: 'production',
        HOST: '0.0.0.0',
        PORT: '8080',
        DB_PATH: 'other/db.sqlite',
        LOG_LEVEL: 'warn',
      },
      ROOT,
    );
    expect(config.isProduction).toBe(true);
    expect(config.host).toBe('0.0.0.0');
    expect(config.port).toBe(8080);
    expect(config.dbPath).toBe(join(ROOT, 'other', 'db.sqlite'));
    expect(config.logLevel).toBe('warn');
  });

  it('sets the Secure cookie flag only for COOKIE_SECURE=true', () => {
    expect(loadConfig({ COOKIE_SECURE: 'true' }, ROOT).cookieSecure).toBe(true);
    expect(loadConfig({ COOKIE_SECURE: ' TRUE ' }, ROOT).cookieSecure).toBe(true);
    expect(loadConfig({ COOKIE_SECURE: 'false' }, ROOT).cookieSecure).toBe(false);
    expect(loadConfig({ COOKIE_SECURE: '1' }, ROOT).cookieSecure).toBe(false);
  });

  it('treats blank values as unset', () => {
    const config = loadConfig({ NODE_ENV: ' ', PORT: '', HOST: '' }, ROOT);
    expect(config.nodeEnv).toBe('development');
    expect(config.port).toBe(DEFAULT_PORT);
    expect(config.host).toBe(DEFAULT_HOST);
  });

  it('rejects an invalid port', () => {
    expect(() => loadConfig({ PORT: 'abc' }, ROOT)).toThrow(/PORT/);
    expect(() => loadConfig({ PORT: '70000' }, ROOT)).toThrow(/PORT/);
    expect(() => loadConfig({ PORT: '-1' }, ROOT)).toThrow(/PORT/);
  });

  it('defaults to the real backend package directory', () => {
    expect(loadConfig({}).dbPath).toBe(join(BACKEND_ROOT, 'data', 'aitdemo.sqlite'));
  });
});

describe('resolveDbPath', () => {
  it('keeps :memory: and absolute paths, resolves relative ones against the package', () => {
    expect(resolveDbPath(':memory:', ROOT)).toBe(':memory:');
    const absolute = resolve('/tmp/x.sqlite');
    expect(resolveDbPath(absolute, ROOT)).toBe(absolute);
    expect(resolveDbPath('./a.sqlite', ROOT)).toBe(join(ROOT, 'a.sqlite'));
    expect(resolveDbPath(undefined, ROOT)).toBe(join(ROOT, 'data', 'aitdemo.sqlite'));
  });
});

describe('findPackageRoot', () => {
  it('finds the backend package from src/', () => {
    expect(findPackageRoot(join(BACKEND_ROOT, 'src', 'db'))).toBe(BACKEND_ROOT);
    expect(BACKEND_ROOT.endsWith(join('apps', 'backend'))).toBe(true);
  });

  it('throws when there is no package.json above the directory', () => {
    expect(() => findPackageRoot(ROOT, () => false)).toThrow(/No package.json/);
  });
});
