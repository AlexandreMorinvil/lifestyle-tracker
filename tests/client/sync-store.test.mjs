// The browser-side store (public/js/db.js + public/js/sync.js) against a real test server, with IndexedDB provided
// by fake-indexeddb and stubs for localStorage and the network.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { openLocalDb } from '../../public/js/db.js';
import { createSyncStore } from '../../public/js/sync.js';
import { jsonRequest, startTestServer } from '../helpers/server.mjs';

const realFetch = globalThis.fetch;

/** Network conditions the stubbed fetch() applies. */
const net = {
  offline: false,
  /** Number of upcoming /api/v1/sync responses to lose after the server handled the request. */
  dropSyncResponses: 0,
  syncRequests: 0,
};

/** @type {Map<string, string>} */
let storage;
/** @type {Awaited<ReturnType<typeof startTestServer>>} */
let srv;
/** @type {ReturnType<typeof createSyncStore>[]} */
let stores;

beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory(); // a fresh, empty browser database for every test
  storage = new Map();
  globalThis.localStorage = /** @type {Storage} */ ({
    getItem: (k) => (storage.has(k) ? /** @type {string} */ (storage.get(k)) : null),
    setItem: (k, v) => void storage.set(k, String(v)),
    removeItem: (k) => void storage.delete(k),
  });
  Object.assign(net, { offline: false, dropSyncResponses: 0, syncRequests: 0 });
  globalThis.fetch = async (input, init) => {
    if (net.offline) throw new TypeError('fetch failed');
    const isSync = String(input).endsWith('/api/v1/sync');
    if (isSync) net.syncRequests += 1;
    const res = await realFetch(input, init);
    if (isSync && net.dropSyncResponses > 0) {
      net.dropSyncResponses -= 1;
      await res.arrayBuffer();
      throw new TypeError('connection lost before the response arrived');
    }
    return res;
  };
  srv = await startTestServer();
  storage.set('la.serverUrl', srv.baseUrl);
  storage.set('la.clientId', 'test-device');
  stores = [];
});

afterEach(async () => {
  for (const store of stores) store.destroy();
  globalThis.fetch = realFetch;
  await srv.cleanup();
});

/** Creates a store and remembers it, so afterEach stops its timers and event stream. */
async function openStore() {
  const store = createSyncStore();
  stores.push(store);
  await store.init();
  return store;
}

/** Polls `check` until it returns true, or fails after `timeoutMs`. */
async function waitFor(check, message, timeoutMs = 3000) {
  const start = Date.now();
  while (!(await check())) {
    if (Date.now() - start > timeoutMs) assert.fail(message);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

const settled = (store) => () => store.getStatus().status === 'synced' && store.getStatus().pendingCount === 0;

async function serverEntry(dateKey) {
  const res = await realFetch(`${srv.baseUrl}/api/v1/entries/${dateKey}`);
  return res.status === 200 ? (await res.json()).data : null;
}

// ---------------- openLocalDb ----------------

test('openLocalDb keeps the outbox in order and applies sync results', async () => {
  const db = await openLocalDb();
  assert.deepEqual(await db.loadSnapshot(), {
    entries: {},
    settings: {},
    outbox: [],
    lastSyncedRev: 0,
    lastSyncedAt: null,
  });

  await db.saveOutboxMutation({ id: 'b', createdAt: 2, type: 'entry.patch', dateKey: '2026-06-02', fields: {} });
  await db.saveOutboxMutation({ id: 'a', createdAt: 1, type: 'entry.patch', dateKey: '2026-06-01', fields: {} });
  await db.applySyncResult({
    appliedMutationIds: ['b'],
    changes: {
      entries: [
        { dateKey: '2026-06-01', data: { wake: '07:00' }, rev: 1 },
        { dateKey: '2026-06-02', data: {}, rev: 2, deletedAt: '2026-06-02T08:00:00.000Z' },
      ],
      settings: [{ section: 'profile', value: { name: 'Alex' }, rev: 3 }],
    },
    serverRev: 3,
    syncedAt: '2026-06-30T20:00:00.000Z',
  });

  // A second connection sees what the first one wrote, as after reloading the page.
  const reopened = await openLocalDb();
  const snap = await reopened.loadSnapshot();
  assert.deepEqual(snap.entries, { '2026-06-01': { wake: '07:00' } });
  assert.deepEqual(snap.settings, { profile: { name: 'Alex' } });
  assert.deepEqual(
    snap.outbox.map((m) => m.id),
    ['a'],
  );
  assert.equal(snap.lastSyncedRev, 3);
  assert.equal(snap.lastSyncedAt, '2026-06-30T20:00:00.000Z');

  await reopened.clearCacheAndCursor();
  const cleared = await reopened.loadSnapshot();
  assert.deepEqual(cleared.entries, {});
  assert.equal(cleared.lastSyncedRev, 0);
  assert.equal(cleared.lastSyncedAt, null);
  assert.equal(cleared.outbox.length, 1, 'pending edits survive a cache reset');
});

test('openLocalDb falls back to memory when IndexedDB is not available', async () => {
  const saved = globalThis.indexedDB;
  // @ts-ignore: simulating a browser without IndexedDB
  delete globalThis.indexedDB;
  try {
    const db = await openLocalDb();
    await db.saveOutboxMutation({ id: 'x', createdAt: 1 });
    await db.applySyncResult({
      changes: { entries: [{ dateKey: '2026-06-01', data: { steps: 100 } }] },
      serverRev: 1,
    });
    const snap = await db.loadSnapshot();
    assert.deepEqual(snap.entries, { '2026-06-01': { steps: 100 } });
    assert.equal(snap.outbox.length, 1);
    assert.equal(snap.lastSyncedRev, 1);
  } finally {
    globalThis.indexedDB = saved;
  }
});

// ---------------- createSyncStore ----------------

test('an edit made offline stays in the outbox, survives reopening, and is pushed once back online', async () => {
  net.offline = true;
  const first = await openStore();
  assert.equal(first.getStatus().status, 'offline');

  assert.equal(await first.commitEntries({ '2026-06-01': { bedtime: '23:10', screenInBedMin: 0 } }), 1);
  assert.deepEqual(first.doc.entries['2026-06-01'], { bedtime: '23:10', screenInBedMin: 0 });
  assert.equal(first.getStatus().pendingCount, 1);
  first.destroy();

  // "Reload the page" while still offline: the edit is still there and still pending.
  const second = await openStore();
  assert.deepEqual(second.doc.entries['2026-06-01'], { bedtime: '23:10', screenInBedMin: 0 });
  assert.equal(second.getStatus().pendingCount, 1);
  assert.equal(await serverEntry('2026-06-01'), null);

  net.offline = false;
  assert.equal(await second.syncNow(), true);
  await waitFor(settled(second), 'the outbox was not emptied');
  assert.deepEqual(await serverEntry('2026-06-01'), { bedtime: '23:10', screenInBedMin: 0 });

  const third = await openStore();
  assert.equal(third.getStatus().pendingCount, 0, 'the pushed mutation is gone from IndexedDB too');
});

test('a mutation whose response was lost is retried but applied only once', async () => {
  const store = await openStore();
  const statuses = [];
  store.onStatus((s) => statuses.push(s.status));

  net.dropSyncResponses = 1;
  await store.commitEntries({ '2026-06-01': { wake: '07:00' } });
  await waitFor(() => statuses.includes('offline'), 'the lost response was not noticed');
  assert.equal(store.getStatus().pendingCount, 1, 'kept in the outbox, since the client never saw it applied');

  // The server already applied it once (rev 1). The retry must not apply it again.
  assert.equal(await store.syncNow(), true);
  await waitFor(settled(store), 'the retry did not empty the outbox');
  const health = await (await realFetch(`${srv.baseUrl}/api/v1/health`)).json();
  assert.equal(health.serverRev, 1);
  assert.deepEqual(await serverEntry('2026-06-01'), { wake: '07:00' });
  assert.ok(net.syncRequests >= 2);
});

test('field-level last-write-wins: newer server changes replace local values, older ones do not', async () => {
  const store = await openStore();
  await store.commitEntries({ '2026-06-01': { bedtime: '23:00', screenInBedMin: 10 } });
  await waitFor(settled(store), 'first edit not synced');

  // Another device changes bedtime with a newer timestamp, and screen time with an older one.
  const future = new Date(Date.now() + 60 * 60_000).toISOString();
  const res = await realFetch(
    `${srv.baseUrl}/api/v1/sync`,
    jsonRequest('POST', {
      clientId: 'other-device',
      mutations: [
        { id: 'o1', type: 'entry.patch', dateKey: '2026-06-01', fields: { bedtime: '22:15' }, clientUpdatedAt: future },
        {
          id: 'o2',
          type: 'entry.patch',
          dateKey: '2026-06-01',
          fields: { screenInBedMin: 45 },
          clientUpdatedAt: '2020-01-01T00:00:00.000Z',
        },
      ],
    }),
  );
  assert.equal(res.status, 200);

  // A local edit now: older than the other device's bedtime, newer than the stored screen time.
  await store.commitEntries({ '2026-06-01': { bedtime: '23:30', screenInBedMin: 20 } });
  await waitFor(settled(store), 'second edit not synced');
  assert.deepEqual(store.doc.entries['2026-06-01'], { bedtime: '22:15', screenInBedMin: 20 });
  assert.deepEqual(await serverEntry('2026-06-01'), { bedtime: '22:15', screenInBedMin: 20 });
});

test('a change from another device arrives through the live event stream', async () => {
  const store = await openStore();
  await waitFor(() => srv.app.events.clientCount === 1, 'the store did not open the event stream');
  const remote = [];
  store.onRemoteChange((doc) => remote.push(doc));

  await realFetch(
    `${srv.baseUrl}/api/v1/entries/2026-06-03`,
    jsonRequest('PATCH', { fields: { steps: 9100 } }, { 'X-Client-Id': 'phone' }),
  );
  await waitFor(() => remote.length > 0, 'no remote change was reported');
  assert.equal(store.doc.entries['2026-06-03'].steps, 9100);
});

test('settings patches round-trip to the server and to another device', async () => {
  const store = await openStore();
  await store.commitSettings({ profile: { name: 'Sam' }, objectives: { sleepNeed: 7.5 } });
  await store.commitSettings({ objectives: { bedtime: { goal: '23:15' } } });
  await waitFor(settled(store), 'settings not synced');

  const server = await (await realFetch(`${srv.baseUrl}/api/v1/settings`)).json();
  assert.equal(server.settings.profile.name, 'Sam');
  assert.equal(server.settings.objectives.sleepNeed, 7.5);
  assert.deepEqual(server.settings.objectives.bedtime, { goal: '23:15' });

  // A new device (empty IndexedDB) pulls the same settings.
  store.destroy();
  globalThis.indexedDB = new IDBFactory();
  storage.set('la.clientId', 'second-device');
  const other = await openStore();
  assert.equal(other.doc.settings.profile.name, 'Sam');
  assert.equal(other.doc.settings.objectives.sleepNeed, 7.5);
});

test('a mutation the server rejects is dropped and reported, not retried forever', async () => {
  const store = await openStore();
  const remote = [];
  store.onRemoteChange((doc) => remote.push(doc));
  // 30 February does not exist, so the server rejects that change.
  await store.commitEntries({ '2026-02-30': { wake: '07:00' }, '2026-06-01': { wake: '06:45' } });
  await waitFor(settled(store), 'the outbox was not emptied');

  assert.deepEqual(await serverEntry('2026-06-01'), { wake: '06:45' });
  assert.match(store.getStatus().lastError ?? '', /refused 1 change\(s\).*Invalid dateKey: 2026-02-30/);
  assert.equal(store.doc.entries['2026-02-30'], undefined, 'the refused value is taken out of the view');
  assert.ok(remote.length > 0, 'the UI is told to re-render');

  // Not sent again, and gone from IndexedDB too.
  const requests = net.syncRequests;
  await store.syncNow();
  assert.equal(net.syncRequests, requests + 1);
  assert.equal(store.getStatus().lastError, null, 'the report clears after the next good sync');
  store.destroy();
  const reopened = await openStore();
  assert.equal(reopened.getStatus().pendingCount, 0);
});

test('importBackup queues the document when the server cannot be reached', async () => {
  net.offline = true;
  const store = await openStore();
  const result = await store.importBackup({
    entries: { '2026-06-01': { wake: '07:00' }, '2026-06-02': { steps: 5000 } },
    settings: { profile: { name: 'Alex' } },
  });
  assert.deepEqual(result, { mode: 'offline-queued' });
  assert.equal(store.getStatus().pendingCount, 3);
  assert.equal(store.doc.settings.profile.name, 'Alex');

  net.offline = false;
  await store.syncNow();
  await waitFor(settled(store), 'queued import not synced');
  assert.deepEqual(await serverEntry('2026-06-02'), { steps: 5000 });
});

test('importBackup goes through the server import when online', async () => {
  const store = await openStore();
  const result = await store.importBackup({ entries: { '2026-06-05': { wake: '06:30' } } });
  assert.deepEqual(result, { mode: 'server', backup: null });
  assert.deepEqual(store.doc.entries['2026-06-05'], { wake: '06:30' });
  assert.equal(store.getStatus().pendingCount, 0);
});

test('without a server URL in the Android app the store reports "unconfigured"', async () => {
  storage.delete('la.serverUrl');
  globalThis.window = /** @type {any} */ ({ Capacitor: { isNativePlatform: () => true } });
  try {
    const store = createSyncStore();
    stores.push(store);
    // init() registers browser event listeners when `window` exists; give it inert ones.
    globalThis.window.addEventListener = () => {};
    globalThis.document = /** @type {any} */ ({ addEventListener: () => {} });
    await store.init();
    assert.equal(store.getStatus().status, 'unconfigured');
    await store.commitEntries({ '2026-06-01': { wake: '07:00' } });
    assert.equal(store.getStatus().pendingCount, 1);
  } finally {
    // @ts-ignore
    delete globalThis.window;
    // @ts-ignore
    delete globalThis.document;
  }
});

test('updateConnection to another server clears the cached data but keeps pending edits', async () => {
  const store = await openStore();
  await store.commitEntries({ '2026-06-01': { wake: '07:00' } });
  await waitFor(settled(store), 'first edit not synced');

  const other = await startTestServer();
  try {
    net.offline = true;
    await store.commitEntries({ '2026-06-02': { wake: '06:00' } });
    net.offline = false;
    await store.updateConnection({ serverUrl: other.baseUrl, apiToken: '' });
    await waitFor(settled(store), 'not synced with the new server');
    assert.equal(storage.get('la.serverUrl'), other.baseUrl);
    assert.deepEqual(Object.keys(store.doc.entries), ['2026-06-02']);
  } finally {
    store.destroy();
    await other.cleanup();
  }
});
