import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/server/index.js';
import { createConfig } from '../src/server/config.js';
import { isAllowedOrigin } from '../src/server/middleware.js';

const ROOT = path.resolve(import.meta.dirname, '..');

async function startTestServer(overrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lifestyle-security-test-'));
  const app = createApp({
    dataDir: dir,
    dbFile: path.join(dir, 'lifestyle.db'),
    legacyDataFile: path.join(dir, 'data.json'),
    backupDir: path.join(dir, 'backups'),
    heartbeatMs: 60_000,
    env: {},
    ...overrides,
  });

  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const { port } = app.server.address();

  return {
    baseUrl: `http://127.0.0.1:${port}`,
    app,
    backupDir: app.config.backupDir,
    async cleanup() {
      await app.close();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

function jsonRequest(method, body) {
  return { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
}

// ---------------- CORS ----------------

test('isAllowedOrigin only accepts exact allowlist matches unless CORS_ALLOW_ANY is set', () => {
  const config = createConfig({ env: { CORS_ORIGINS: 'https://app.example, *' } });
  assert.equal(isAllowedOrigin('https://localhost', config), true);
  assert.equal(isAllowedOrigin('capacitor://localhost', config), true);
  assert.equal(isAllowedOrigin('https://app.example', config), true);
  assert.equal(isAllowedOrigin('https://evil.tail1234.ts.net', config), false);
  assert.equal(isAllowedOrigin('http://localhost:5173', config), false);
  assert.equal(isAllowedOrigin('http://127.0.0.1:4321', config), false);
  assert.equal(isAllowedOrigin('*', config), false, '"*" in CORS_ORIGINS is ignored');
  assert.equal(isAllowedOrigin(undefined, config), false);

  const any = createConfig({ env: { CORS_ALLOW_ANY: '1' } });
  assert.equal(isAllowedOrigin('https://anything.example', any), true);
});

test('API responses only carry CORS headers for allowlisted origins', async () => {
  const srv = await startTestServer({ corsOrigins: ['https://app.example'] });
  try {
    const allowOrigin = async (origin) => {
      const res = await fetch(`${srv.baseUrl}/api/v1/health`, { headers: { Origin: origin } });
      assert.equal(res.status, 200);
      return res.headers.get('access-control-allow-origin');
    };

    assert.equal(await allowOrigin('https://evil.tail1234.ts.net'), null);
    assert.equal(await allowOrigin('http://localhost:5173'), null);
    assert.equal(await allowOrigin('https://localhost'), 'https://localhost');
    assert.equal(await allowOrigin('https://app.example'), 'https://app.example');
  } finally {
    await srv.cleanup();
  }
});

test('A preflight from a disallowed origin gets no CORS headers; an allowed one does', async () => {
  const srv = await startTestServer();
  try {
    const preflight = (origin) => fetch(`${srv.baseUrl}/api/v1/import`, {
      method: 'OPTIONS',
      headers: {
        Origin: origin,
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'content-type',
      },
    });

    const denied = await preflight('https://evil.tail1234.ts.net');
    assert.equal(denied.headers.get('access-control-allow-origin'), null);
    assert.equal(denied.headers.get('access-control-allow-methods'), null);
    assert.equal(denied.headers.get('access-control-allow-headers'), null);

    const allowed = await preflight('capacitor://localhost');
    assert.equal(allowed.headers.get('access-control-allow-origin'), 'capacitor://localhost');
    assert.match(allowed.headers.get('access-control-allow-methods'), /POST/);
  } finally {
    await srv.cleanup();
  }
});
