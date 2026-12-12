import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diffEntryPatch } from '../../public/js/sync.js';
import { getConnectionConfig, saveConnectionConfig } from '../../public/js/config.js';

test('diffEntryPatch computes minimal field additions, updates, and null deletions', () => {
  const prev = { bedtime: '23:00', screenInBedMin: 15, steps: 8000, sleepNote: 'ok' };
  const next = { bedtime: '22:45', screenInBedMin: 15, steps: 8000, wake: '07:00' };

  const diff = diffEntryPatch(prev, next);
  assert.deepEqual(diff, {
    bedtime: '22:45',
    wake: '07:00',
    sleepNote: null,
  });

  // Identical entries produce null (no mutation emitted)
  assert.equal(diffEntryPatch(prev, { ...prev }), null);

  // Full deletion sets all previous keys to null
  assert.deepEqual(diffEntryPatch({ wake: '07:00', outOfBed: '07:10' }, undefined), {
    wake: null,
    outOfBed: null,
  });
});

test('getConnectionConfig migrates legacy ht.* localStorage keys to la.* and clearing removes legacy keys', () => {
  const store = new Map([
    ['ht.serverUrl', 'https://habit-tracker.example.ts.net/'],
    ['ht.apiToken', 'secret-token'],
    ['ht.clientId', 'legacy-client-123'],
  ]);
  const prevStorage = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => {
      store.set(k, String(v));
    },
    removeItem: (k) => {
      store.delete(k);
    },
  };

  try {
    const cfg = getConnectionConfig();
    assert.equal(cfg.serverUrl, 'https://habit-tracker.example.ts.net');
    assert.equal(cfg.apiToken, 'secret-token');
    assert.equal(cfg.clientId, 'legacy-client-123');
    assert.equal(store.get('la.serverUrl'), 'https://habit-tracker.example.ts.net/');
    assert.equal(store.get('la.apiToken'), 'secret-token');
    assert.equal(store.get('la.clientId'), 'legacy-client-123');

    // Clearing serverUrl/apiToken also clears ht.* so cleared values do not resurrect
    const cleared = saveConnectionConfig({ serverUrl: '', apiToken: '' });
    assert.equal(cleared.serverUrl, '');
    assert.equal(cleared.apiToken, '');
    assert.equal(store.has('ht.serverUrl'), false);
    assert.equal(store.has('ht.apiToken'), false);
  } finally {
    globalThis.localStorage = prevStorage;
  }
});
