// IndexedDB offline storage for entries, settings, sync cursor, and pending mutation outbox.

const DB_NAME = 'lifestyle_assistant_sync_v1';
const DB_VERSION = 1;

function reqToPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
  });
}

function createMemoryFallback() {
  const entries = new Map();
  const settings = new Map();
  const outbox = new Map();
  const meta = new Map();

  return {
    async loadSnapshot() {
      return {
        entries: Object.fromEntries(
          [...entries.entries()].filter(([, v]) => !v.deletedAt).map(([k, v]) => [k, v.data]),
        ),
        settings: Object.fromEntries([...settings.entries()].map(([k, v]) => [k, v.value])),
        outbox: [...outbox.values()].sort((a, b) => a.createdAt - b.createdAt),
        lastSyncedRev: Number(meta.get('lastSyncedRev') || 0),
        lastSyncedAt: meta.get('lastSyncedAt') || null,
      };
    },
    async saveOutboxMutation(mutation) {
      outbox.set(mutation.id, mutation);
    },
    async applySyncResult({ appliedMutationIds = [], changes = {}, serverRev, syncedAt }) {
      for (const id of appliedMutationIds) outbox.delete(id);
      for (const e of changes.entries || []) {
        if (e.deletedAt || !e.data || Object.keys(e.data).length === 0) entries.delete(e.dateKey);
        else entries.set(e.dateKey, e);
      }
      for (const s of changes.settings || []) {
        settings.set(s.section, s);
      }
      if (serverRev != null) meta.set('lastSyncedRev', serverRev);
      if (syncedAt) meta.set('lastSyncedAt', syncedAt);
    },
    async clearCacheAndCursor() {
      entries.clear();
      settings.clear();
      meta.set('lastSyncedRev', 0);
      meta.delete('lastSyncedAt');
    },
  };
}

export async function openLocalDb() {
  if (typeof indexedDB === 'undefined') {
    return createMemoryFallback();
  }

  let db;
  try {
    db = await new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains('entries')) d.createObjectStore('entries', { keyPath: 'dateKey' });
        if (!d.objectStoreNames.contains('settings')) d.createObjectStore('settings', { keyPath: 'section' });
        if (!d.objectStoreNames.contains('outbox')) d.createObjectStore('outbox', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('meta')) d.createObjectStore('meta', { keyPath: 'key' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return createMemoryFallback();
  }

  return {
    async loadSnapshot() {
      const tx = db.transaction(['entries', 'settings', 'outbox', 'meta'], 'readonly');
      const [entryRows, settingRows, outboxRows, metaRows] = await Promise.all([
        reqToPromise(tx.objectStore('entries').getAll()),
        reqToPromise(tx.objectStore('settings').getAll()),
        reqToPromise(tx.objectStore('outbox').getAll()),
        reqToPromise(tx.objectStore('meta').getAll()),
      ]);
      const metaMap = Object.fromEntries(metaRows.map((m) => [m.key, m.value]));
      const entries = {};
      for (const row of entryRows) {
        if (!row.deletedAt && row.data && Object.keys(row.data).length > 0) {
          entries[row.dateKey] = row.data;
        }
      }
      const settings = {};
      for (const row of settingRows) {
        settings[row.section] = row.value;
      }
      outboxRows.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
      return {
        entries,
        settings,
        outbox: outboxRows,
        lastSyncedRev: Number(metaMap.lastSyncedRev || 0),
        lastSyncedAt: metaMap.lastSyncedAt || null,
      };
    },

    async saveOutboxMutation(mutation) {
      const tx = db.transaction(['outbox'], 'readwrite');
      tx.objectStore('outbox').put(mutation);
      await txDone(tx);
    },

    async applySyncResult({ appliedMutationIds = [], changes = {}, serverRev, syncedAt }) {
      const tx = db.transaction(['entries', 'settings', 'outbox', 'meta'], 'readwrite');
      const entriesStore = tx.objectStore('entries');
      const settingsStore = tx.objectStore('settings');
      const outboxStore = tx.objectStore('outbox');
      const metaStore = tx.objectStore('meta');

      for (const id of appliedMutationIds) {
        outboxStore.delete(id);
      }
      for (const e of changes.entries || []) {
        if (e.deletedAt || !e.data || Object.keys(e.data).length === 0) {
          entriesStore.delete(e.dateKey);
        } else {
          entriesStore.put(e);
        }
      }
      for (const s of changes.settings || []) {
        settingsStore.put(s);
      }
      if (serverRev != null) {
        metaStore.put({ key: 'lastSyncedRev', value: serverRev });
      }
      if (syncedAt) {
        metaStore.put({ key: 'lastSyncedAt', value: syncedAt });
      }
      await txDone(tx);
    },

    async clearCacheAndCursor() {
      const tx = db.transaction(['entries', 'settings', 'meta'], 'readwrite');
      tx.objectStore('entries').clear();
      tx.objectStore('settings').clear();
      tx.objectStore('meta').put({ key: 'lastSyncedRev', value: 0 });
      tx.objectStore('meta').delete('lastSyncedAt');
      await txDone(tx);
    },
  };
}
