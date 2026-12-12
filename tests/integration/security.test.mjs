import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp, CONTENT_SECURITY_POLICY } from '../../src/server/index.js';
import { createConfig, isLoopbackHost, validateConfig } from '../../src/server/config.js';
import { isAllowedOrigin } from '../../src/server/middleware.js';
import { backupBeforeReplace } from '../../src/server/storage/backup.js';

const ROOT = path.resolve(import.meta.dirname, '..', '..');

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
    const preflight = (origin) =>
      fetch(`${srv.baseUrl}/api/v1/import`, {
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

// ---------------- Startup validation ----------------

test('isLoopbackHost recognizes loopback addresses only', () => {
  for (const host of ['127.0.0.1', '127.1.2.3', 'localhost', 'LOCALHOST', '::1', '[::1]']) {
    assert.equal(isLoopbackHost(host), true, host);
  }
  for (const host of ['0.0.0.0', '::', '100.64.1.2', '192.168.1.10', 'lifestyle-assistant', '']) {
    assert.equal(isLoopbackHost(host), false, host);
  }
});

test('validateConfig accepts the defaults without errors or warnings', () => {
  assert.deepEqual(validateConfig(createConfig({ env: {} })), { errors: [], warnings: [] });
});

test('validateConfig requires API_TOKEN on a non-loopback HOST unless ALLOW_NO_TOKEN=1', () => {
  const open = validateConfig(createConfig({ env: { HOST: '0.0.0.0' } }));
  assert.equal(open.errors.length, 1);
  assert.match(open.errors[0], /API_TOKEN is required/);

  const accepted = validateConfig(createConfig({ env: { HOST: '0.0.0.0', ALLOW_NO_TOKEN: '1' } }));
  assert.deepEqual(accepted.errors, []);
  assert.equal(accepted.warnings.length, 1);
  assert.match(accepted.warnings[0], /ALLOW_NO_TOKEN=1/);

  const token = 'a'.repeat(64);
  assert.deepEqual(validateConfig(createConfig({ env: { HOST: '100.64.1.2', API_TOKEN: token } })), {
    errors: [],
    warnings: [],
  });
  assert.deepEqual(validateConfig(createConfig({ env: { HOST: '::1' } })).errors, []);
});

test('validateConfig rejects invalid ports instead of falling back to 4321', () => {
  for (const port of ['abc', '0', '65536', '70000', '4321.5', '-1', '80x']) {
    const { errors } = validateConfig(createConfig({ env: { PORT: port } }));
    assert.equal(errors.length, 1, `PORT=${port}`);
    assert.match(errors[0], /PORT/);
  }
  for (const port of ['1', '8080', '65535', ' 4321 ']) {
    assert.deepEqual(validateConfig(createConfig({ env: { PORT: port } })).errors, [], `PORT=${port}`);
  }
  assert.equal(createConfig({ env: {} }).port, 4321);
});

test('validateConfig warns about short tokens and wildcard CORS settings', () => {
  const short = validateConfig(createConfig({ env: { API_TOKEN: 'secret' } }));
  assert.deepEqual(short.errors, []);
  assert.match(short.warnings[0], /shorter than 32/);

  const wildcard = validateConfig(createConfig({ env: { CORS_ORIGINS: '*' } }));
  assert.match(wildcard.warnings[0], /ignored/);

  const any = validateConfig(createConfig({ env: { CORS_ALLOW_ANY: '1' } }));
  assert.match(any.warnings[0], /CORS_ALLOW_ANY=1/);
});

test('server.js refuses to start on a non-loopback HOST without API_TOKEN, before touching the data folder', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lifestyle-startup-test-'));
  try {
    const env = { ...process.env, HOST: '0.0.0.0', PORT: '0', DATA_DIR: dir };
    for (const key of ['API_TOKEN', 'ALLOW_NO_TOKEN', 'DB_FILE', 'LEGACY_DB_FILE']) delete env[key];

    const result = spawnSync(process.execPath, ['server.js'], { cwd: ROOT, env, encoding: 'utf8', timeout: 15_000 });
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /Configuration error: HOST=0\.0\.0\.0 .*API_TOKEN is required/);
    assert.deepEqual(fs.readdirSync(dir), []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---------------- Error masking ----------------

test('Unexpected errors are logged server-side and answered with a generic 500', async () => {
  const srv = await startTestServer();
  const logged = mock.method(console, 'error', () => {});
  try {
    srv.app.repo.getFullDocument = () => {
      throw new Error('SQLITE_IOERR: disk I/O error at /home/secret/lifestyle.db');
    };
    const res = await fetch(`${srv.baseUrl}/api/v1/export`);
    assert.equal(res.status, 500);
    const text = await res.text();
    assert.deepEqual(JSON.parse(text), { error: 'Internal server error' });
    assert.doesNotMatch(text, /SQLITE|secret/);
    assert.equal(logged.mock.callCount(), 1);
    assert.match(String(logged.mock.calls[0].arguments[0]?.stack), /SQLITE_IOERR/);
  } finally {
    logged.mock.restore();
    await srv.cleanup();
  }
});

test('Unexpected errors inside a sync mutation are masked in rejectedMutations', async () => {
  const srv = await startTestServer();
  const logged = mock.method(console, 'error', () => {});
  try {
    srv.app.repo.patchSettings = () => {
      throw new Error('SQLITE_FULL: /home/secret');
    };
    const body = await (
      await fetch(
        `${srv.baseUrl}/api/v1/sync`,
        jsonRequest('POST', {
          clientId: 'c1',
          mutations: [{ id: 'm1', type: 'settings.patch', sections: { profile: { name: 'x' } } }],
        }),
      )
    ).json();
    assert.deepEqual(body.rejectedMutations, [{ id: 'm1', error: 'Internal server error' }]);
    assert.equal(logged.mock.callCount(), 1);
  } finally {
    logged.mock.restore();
    await srv.cleanup();
  }
});

test('Expected failures keep a 4xx status and a useful message', async () => {
  const srv = await startTestServer();
  try {
    const badJson = await fetch(`${srv.baseUrl}/api/v1/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{not json',
    });
    assert.equal(badJson.status, 400);
    assert.deepEqual(await badJson.json(), { error: 'Invalid JSON' });

    // A non-object patch used to throw a plain Error inside the repository and come back as a 500.
    const arrayPatch = await fetch(`${srv.baseUrl}/api/v1/entries/2026-12-01`, jsonRequest('PATCH', []));
    assert.equal(arrayPatch.status, 400);
    assert.match((await arrayPatch.json()).error, /plain object/);

    const settingsPatch = await fetch(`${srv.baseUrl}/api/v1/settings`, jsonRequest('PATCH', []));
    assert.equal(settingsPatch.status, 400);

    const badDoc = await fetch(`${srv.baseUrl}/api/v1/import`, jsonRequest('POST', { document: { entries: [] } }));
    assert.equal(badDoc.status, 400);
    assert.deepEqual(await badDoc.json(), { error: 'Invalid data document' });

    const sync = await (
      await fetch(
        `${srv.baseUrl}/api/v1/sync`,
        jsonRequest('POST', {
          mutations: [{ id: 'm1', type: 'nope' }],
        }),
      )
    ).json();
    assert.deepEqual(sync.rejectedMutations, [{ id: 'm1', error: 'Unknown mutation type: nope' }]);
  } finally {
    await srv.cleanup();
  }
});

// ---------------- Legacy endpoints ----------------

test('The legacy /api/data endpoints are gone', async () => {
  const srv = await startTestServer();
  try {
    assert.equal((await fetch(`${srv.baseUrl}/api/data`)).status, 404);
    const put = await fetch(`${srv.baseUrl}/api/data`, jsonRequest('PUT', { entries: {} }));
    assert.equal(put.status, 404);
  } finally {
    await srv.cleanup();
  }
});

// ---------------- Pre-import backup ----------------

function preImportFiles(backupDir) {
  if (!fs.existsSync(backupDir)) return [];
  return fs
    .readdirSync(backupDir)
    .filter((f) => f.startsWith('pre-import-'))
    .sort();
}

test('A replace-mode import first saves the previous data to a pre-import backup', async () => {
  const srv = await startTestServer();
  try {
    await fetch(`${srv.baseUrl}/api/v1/entries/2026-12-01`, jsonRequest('PATCH', { fields: { wake: '07:00' } }));

    const res = await fetch(
      `${srv.baseUrl}/api/v1/import`,
      jsonRequest('POST', {
        mode: 'replace',
        document: { entries: { '2026-12-05': { wake: '06:00' } } },
      }),
    );
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.match(body.backup, /^pre-import-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.\d{3}Z\.json$/);

    assert.deepEqual(preImportFiles(srv.backupDir), [body.backup]);
    const saved = JSON.parse(fs.readFileSync(path.join(srv.backupDir, body.backup), 'utf8'));
    assert.equal(saved.entries['2026-12-01'].wake, '07:00');
    assert.equal(saved.entries['2026-12-05'], undefined);
  } finally {
    await srv.cleanup();
  }
});

test('A merge-mode import creates no pre-import backup', async () => {
  const srv = await startTestServer();
  try {
    const res = await fetch(
      `${srv.baseUrl}/api/v1/import`,
      jsonRequest('POST', {
        mode: 'merge',
        document: { entries: { '2026-12-05': { wake: '06:00' } } },
      }),
    );
    assert.equal(res.status, 200);
    assert.equal((await res.json()).backup, undefined);
    assert.deepEqual(preImportFiles(srv.backupDir), []);
  } finally {
    await srv.cleanup();
  }
});

test('backupBeforeReplace keeps only the newest 10 pre-import backups and leaves daily backups alone', () => {
  const backupDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lifestyle-backup-test-'));
  try {
    fs.writeFileSync(path.join(backupDir, 'data-2026-12-01.json'), '{}');
    const repo = { getFullDocument: () => ({ version: 1, entries: {} }) };
    const names = [];
    for (let i = 0; i < 12; i += 1) {
      names.push(backupBeforeReplace(repo, { backupDir, now: new Date(Date.UTC(2026, 11, 12, 9, i)) }));
    }
    assert.equal(names[0], 'pre-import-2026-12-12T09-00-00.000Z.json');
    assert.deepEqual(preImportFiles(backupDir), names.slice(2));
    assert.ok(fs.existsSync(path.join(backupDir, 'data-2026-12-01.json')));
  } finally {
    fs.rmSync(backupDir, { recursive: true, force: true });
  }
});

// ---------------- Security headers ----------------

test('Static responses carry the security headers and Content-Security-Policy', async () => {
  const srv = await startTestServer();
  try {
    for (const route of ['/', '/js/app.js', '/sw.js', '/does-not-exist.js']) {
      const res = await fetch(`${srv.baseUrl}${route}`);
      await res.arrayBuffer();
      assert.equal(res.headers.get('content-security-policy'), CONTENT_SECURITY_POLICY, route);
      assert.equal(res.headers.get('x-content-type-options'), 'nosniff', route);
      assert.equal(res.headers.get('referrer-policy'), 'no-referrer', route);
      assert.equal(res.headers.get('x-frame-options'), 'DENY', route);
    }
    assert.match(CONTENT_SECURITY_POLICY, /script-src 'self';/);
    assert.match(CONTENT_SECURITY_POLICY, /frame-ancestors 'none'/);
  } finally {
    await srv.cleanup();
  }
});

test('index.html has no inline scripts or inline event handlers that the CSP would block', () => {
  const html = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
  assert.ok(scripts.length > 0);
  for (const [tag, attrs, body] of scripts) {
    assert.match(attrs, /\bsrc=/, `inline script: ${tag.slice(0, 80)}`);
    assert.equal(body.trim(), '', tag);
  }
  assert.doesNotMatch(html, /\son[a-z]+\s*=/i, 'inline event handler attribute');
  assert.doesNotMatch(html, /javascript:/i);

  const sw = fs.readFileSync(path.join(ROOT, 'public', 'sw.js'), 'utf8');
  assert.match(sw, /'\.\/js\/theme-init\.js'/);
});
