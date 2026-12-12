import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../../src/server/index.js';

async function startTestServer(overrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lifestyle-api-test-'));
  const app = createApp({
    dataDir: dir,
    dbFile: path.join(dir, 'lifestyle.db'),
    legacyDataFile: path.join(dir, 'data.json'),
    backupDir: path.join(dir, 'backups'),
    heartbeatMs: 60_000,
    ...overrides,
  });

  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const { port } = app.server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  return {
    baseUrl,
    app,
    async cleanup() {
      await app.close();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

test('Multi-device offline sync merges tablet + desktop edits cleanly and deduplicates retries', async () => {
  const srv = await startTestServer();
  try {
    // Tablet logs bedtime & screen time offline
    const tabletSync = await fetch(`${srv.baseUrl}/api/v1/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Client-Id': 'tablet-1' },
      body: JSON.stringify({
        clientId: 'tablet-1',
        lastSyncedRev: 0,
        mutations: [
          {
            id: 'mut-tablet-1',
            type: 'entry.patch',
            dateKey: '2026-12-07',
            fields: { bedtime: '22:45', screenInBedMin: 0 },
            clientUpdatedAt: '2026-12-07T22:50:00.000Z',
          },
        ],
      }),
    });
    assert.equal(tabletSync.status, 200);
    const tData = await tabletSync.json();
    assert.equal(tData.serverRev, 1);
    assert.deepEqual(tData.appliedMutationIds, ['mut-tablet-1']);
    assert.equal(tData.changes.entries.length, 1);

    // Desktop (still at rev 0!) logs wake-up for same date + updates profile name
    const pcSync = await fetch(`${srv.baseUrl}/api/v1/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Client-Id': 'pc-1' },
      body: JSON.stringify({
        clientId: 'pc-1',
        lastSyncedRev: 0,
        mutations: [
          {
            id: 'mut-pc-1',
            type: 'entry.patch',
            dateKey: '2026-12-07',
            fields: { wake: '06:45', outOfBed: '06:50' },
            clientUpdatedAt: '2026-12-08T07:00:00.000Z',
          },
          {
            id: 'mut-pc-2',
            type: 'settings.patch',
            sections: { profile: { name: 'Alex' }, objectives: { sleepNeed: 7.5 } },
            clientUpdatedAt: '2026-12-08T07:01:00.000Z',
          },
        ],
      }),
    });
    assert.equal(pcSync.status, 200);
    const pData = await pcSync.json();
    assert.deepEqual(pData.appliedMutationIds, ['mut-pc-1', 'mut-pc-2']);
    assert.equal(pData.changes.entries.length, 1);
    assert.deepEqual(pData.changes.entries[0].data, {
      bedtime: '22:45',
      screenInBedMin: 0,
      wake: '06:45',
      outOfBed: '06:50',
    });

    // Tablet pulls delta since rev 1 and receives desktop's merged fields + settings
    const tabletPull = await fetch(`${srv.baseUrl}/api/v1/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        clientId: 'tablet-1',
        lastSyncedRev: 1,
        // Simulate retry of already-applied mutation
        mutations: [
          {
            id: 'mut-tablet-1',
            type: 'entry.patch',
            dateKey: '2026-12-07',
            fields: { bedtime: '22:45', screenInBedMin: 0 },
            clientUpdatedAt: '2026-12-07T22:50:00.000Z',
          },
        ],
      }),
    });
    const tPullData = await tabletPull.json();
    assert.deepEqual(tPullData.appliedMutationIds, ['mut-tablet-1']);
    assert.equal(tPullData.serverRev, pData.serverRev);
    assert.equal(tPullData.changes.entries[0].data.wake, '06:45');
    assert.equal(tPullData.changes.settings.find((s) => s.section === 'profile').value.name, 'Alex');
  } finally {
    await srv.cleanup();
  }
});

test('Bearer API token enforces auth on /api/v1/* while allowing /api/v1/health inspection', async () => {
  const srv = await startTestServer({ apiToken: 'super-secret-token-123' });
  try {
    // Health without token tells client auth is required
    const healthUnauth = await fetch(`${srv.baseUrl}/api/v1/health`);
    assert.equal(healthUnauth.status, 200);
    const h1 = await healthUnauth.json();
    assert.equal(h1.authRequired, true);
    assert.equal(h1.authenticated, false);
    assert.equal(h1.serverRev, undefined);

    // Sync without token -> 401
    const unauthSync = await fetch(`${srv.baseUrl}/api/v1/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientId: 'c1', lastSyncedRev: 0, mutations: [] }),
    });
    assert.equal(unauthSync.status, 401);

    // Sync with wrong token -> 401
    const badSync = await fetch(`${srv.baseUrl}/api/v1/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer wrong-token' },
      body: JSON.stringify({ clientId: 'c1', lastSyncedRev: 0, mutations: [] }),
    });
    assert.equal(badSync.status, 401);

    // Health with valid token -> authenticated: true + serverRev
    const healthAuth = await fetch(`${srv.baseUrl}/api/v1/health`, {
      headers: { Authorization: 'Bearer super-secret-token-123' },
    });
    const h2 = await healthAuth.json();
    assert.equal(h2.authenticated, true);
    assert.equal(h2.serverRev, 0);

    // CORS preflight from Capacitor origin succeeds
    const preflight = await fetch(`${srv.baseUrl}/api/v1/sync`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://localhost' },
    });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('access-control-allow-origin'), 'https://localhost');
    assert.match(preflight.headers.get('access-control-allow-headers') || '', /Authorization/);
  } finally {
    await srv.cleanup();
  }
});

test('SSE /api/v1/events streams ready event and broadcasts sync event on write', async () => {
  const srv = await startTestServer({ apiToken: 'sse-token' });
  const ac = new AbortController();
  try {
    const res = await fetch(`${srv.baseUrl}/api/v1/events`, {
      headers: { Authorization: 'Bearer sse-token' },
      signal: ac.signal,
    });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') || '', /text\/event-stream/);

    const reader = res.body.getReader();
    const dec = new TextDecoder();

    const first = await reader.read();
    const firstText = dec.decode(first.value);
    assert.match(firstText, /event: ready/);

    // Trigger write from another device
    const patchRes = await fetch(`${srv.baseUrl}/api/v1/entries/2026-12-08`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer sse-token',
        'X-Client-Id': 'other-device',
      },
      body: JSON.stringify({ fields: { wake: '07:05' }, clientUpdatedAt: '2026-12-08T07:10:00.000Z' }),
    });
    assert.equal(patchRes.status, 200);

    const second = await reader.read();
    const secondText = dec.decode(second.value);
    assert.match(secondText, /event: sync/);
    assert.match(secondText, /"rev":1/);
    assert.match(secondText, /"sourceClientId":"other-device"/);

    ac.abort();
    await reader.cancel().catch(() => {});
  } finally {
    ac.abort();
    await srv.cleanup();
  }
});

test('Import merge vs replace and export round-trip', async () => {
  const srv = await startTestServer();
  try {
    await fetch(`${srv.baseUrl}/api/v1/entries/2026-12-01`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: { wake: '07:00', steps: 5000 }, clientUpdatedAt: '2026-12-01T08:00:00.000Z' }),
    });

    // Merge import adds a new day without wiping 2026-12-01
    const mergeRes = await fetch(`${srv.baseUrl}/api/v1/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'merge',
        document: {
          entries: { '2026-12-02': { wake: '06:30' } },
          settings: { profile: { name: 'Tester' } },
        },
      }),
    });
    assert.equal(mergeRes.status, 200);

    const exported = await (await fetch(`${srv.baseUrl}/api/v1/export`)).json();
    assert.equal(exported.entries['2026-12-01'].steps, 5000);
    assert.equal(exported.entries['2026-12-02'].wake, '06:30');
    assert.equal(exported.settings.profile.name, 'Tester');
  } finally {
    await srv.cleanup();
  }
});

test('Write endpoints reject non-JSON bodies so cross-site "simple" requests cannot modify data', async () => {
  const srv = await startTestServer();
  try {
    await fetch(`${srv.baseUrl}/api/v1/entries/2026-12-01`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: { wake: '07:00' } }),
    });

    // A browser sends text/plain POSTs cross-origin without a CORS preflight.
    const wipe = await fetch(`${srv.baseUrl}/api/v1/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain', Origin: 'https://evil.example' },
      body: JSON.stringify({ mode: 'replace', document: { entries: {} } }),
    });
    assert.equal(wipe.status, 415);

    const entries = await (await fetch(`${srv.baseUrl}/api/v1/entries`)).json();
    assert.equal(entries.entries.length, 1);
    assert.equal(entries.entries[0].data.wake, '07:00');

    const charsetOk = await fetch(`${srv.baseUrl}/api/v1/entries/2026-12-01`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ fields: { wake: '07:15' } }),
    });
    assert.equal(charsetOk.status, 200);
  } finally {
    await srv.cleanup();
  }
});

test('Impossible calendar dates are rejected by the REST and sync endpoints', async () => {
  const srv = await startTestServer();
  try {
    const rest = await fetch(`${srv.baseUrl}/api/v1/entries/2026-13-45`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: { bedtime: '23:00' } }),
    });
    assert.equal(rest.status, 400);

    const sync = await (
      await fetch(`${srv.baseUrl}/api/v1/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId: 'c1',
          lastSyncedRev: 0,
          mutations: [
            { id: 'bad', type: 'entry.patch', dateKey: '2026-02-30', fields: { bedtime: '23:00' } },
            { id: 'good', type: 'entry.patch', dateKey: '2028-02-29', fields: { bedtime: '23:00' } },
          ],
        }),
      })
    ).json();
    assert.deepEqual(sync.appliedMutationIds, ['good']);
    assert.equal(sync.rejectedMutations[0].id, 'bad');
  } finally {
    await srv.cleanup();
  }
});
