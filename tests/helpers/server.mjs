// Starts the real app on a random port with its own temporary data folder. Used by integration and client tests.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../../src/server/index.js';

/** Creates an empty temporary folder; the caller removes it. */
export function makeTempDir(prefix = 'lifestyle-test-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

/**
 * @param {Parameters<typeof createApp>[0]} [overrides] Passed to createApp(); `env: {}` is the default so the
 *   developer's own environment variables (API_TOKEN, CORS_ORIGINS…) never leak into a test.
 */
export async function startTestServer(overrides = {}) {
  const dir = makeTempDir();
  const app = createApp({
    dataDir: dir,
    dbFile: path.join(dir, 'lifestyle.db'),
    legacyDataFile: path.join(dir, 'data.json'),
    backupDir: path.join(dir, 'backups'),
    heartbeatMs: 60_000,
    env: {},
    ...overrides,
  });

  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', () => resolve(undefined)));
  const address = app.server.address();
  if (!address || typeof address === 'string') throw new Error('Test server has no TCP address');

  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    dir,
    app,
    backupDir: app.config.backupDir,
    async cleanup() {
      await app.close();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

/** fetch() options for a JSON request. */
export function jsonRequest(method, body, headers = {}) {
  return { method, headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) };
}
