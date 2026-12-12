// Offline-first store + bidirectional sync engine (outbox push, delta pull, live SSE).
import * as S from '../shared/stats.js';
import { getConnectionConfig, resolveBaseUrl, saveConnectionConfig } from './config.js';
import { apiRequest, checkHealth, importDocument, streamEvents, syncBatch } from './api.js';
import { openLocalDb } from './db.js';

function genId() {
  return typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `mut-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function deepClone(v) {
  return v == null ? v : JSON.parse(JSON.stringify(v));
}

/**
 * Computes a field-level patch between `oldEntry` and `nextEntry`.
 * Removed keys are encoded as `null` so the server clears them cleanly.
 */
export function diffEntryPatch(oldEntry, nextEntry) {
  const prev = oldEntry || {};
  const next = nextEntry || {};
  const fields = {};
  const keys = new Set([...Object.keys(prev), ...Object.keys(next)]);
  for (const k of keys) {
    const hasNext = k in next && next[k] !== undefined && next[k] !== '';
    const hasPrev = k in prev && prev[k] !== undefined && prev[k] !== '';
    if (!hasNext && hasPrev) {
      fields[k] = null;
    } else if (hasNext && JSON.stringify(prev[k]) !== JSON.stringify(next[k])) {
      fields[k] = next[k];
    }
  }
  return Object.keys(fields).length ? fields : null;
}

/**
 * Applies a single local mutation optimistically onto a mutable `{ entries, settings }` doc.
 */
function applyMutationToDoc(doc, mutation) {
  if (mutation.type === 'entry.patch') {
    const cur = { ...(doc.entries[mutation.dateKey] || {}) };
    for (const [k, v] of Object.entries(mutation.fields || {})) {
      if (v === null || v === undefined || v === '') delete cur[k];
      else cur[k] = v;
    }
    if (Object.keys(cur).length) doc.entries[mutation.dateKey] = cur;
    else delete doc.entries[mutation.dateKey];
  } else if (mutation.type === 'entry.delete') {
    const cur = { ...(doc.entries[mutation.dateKey] || {}) };
    for (const f of [...S.SLEEP_FIELDS, 'napHours', 'screenInBedPending']) delete cur[f];
    if (Object.keys(cur).length) doc.entries[mutation.dateKey] = cur;
    else delete doc.entries[mutation.dateKey];
  } else if (mutation.type === 'settings.patch') {
    for (const [section, incoming] of Object.entries(mutation.sections || {})) {
      if (incoming && typeof incoming === 'object' && !Array.isArray(incoming)) {
        const base =
          doc.settings[section] && typeof doc.settings[section] === 'object' && !Array.isArray(doc.settings[section])
            ? { ...doc.settings[section] }
            : {};
        for (const [k, v] of Object.entries(incoming)) {
          if (v === null || v === undefined) delete base[k];
          else base[k] = v;
        }
        doc.settings[section] = base;
      } else {
        doc.settings[section] = incoming;
      }
    }
  }
}

export function createSyncStore() {
  let db = null;
  let baseDoc = { entries: {}, settings: {} };
  let viewDoc = { version: 1, entries: {}, settings: {} };
  let outbox = [];
  let lastSyncedRev = 0;
  let lastSyncedAt = null;
  let status = 'idle'; // idle | syncing | synced | offline | auth-required | unconfigured | error
  let lastError = null;

  let syncing = false;
  let syncAgain = false;
  let syncTimer = null;
  let retryTimer = null;
  let retryMs = 2000;

  let sseAbort = null;
  let sseReconnectTimer = null;
  let sseRetryMs = 1500;

  const statusListeners = new Set();
  const remoteChangeListeners = new Set();

  function rebuildViewDoc() {
    const next = {
      version: 1,
      rev: lastSyncedRev,
      updatedAt: lastSyncedAt,
      entries: deepClone(baseDoc.entries),
      settings: deepClone(baseDoc.settings),
    };
    for (const m of outbox) {
      applyMutationToDoc(next, m);
    }
    viewDoc = next;
  }

  function emitStatus() {
    const snapshot = getStatus();
    for (const fn of statusListeners) fn(snapshot);
  }

  function emitRemoteChange() {
    for (const fn of remoteChangeListeners) fn(viewDoc);
  }

  function setStatus(nextStatus, errMsg = null) {
    status = nextStatus;
    lastError = errMsg;
    emitStatus();
  }

  function getStatus() {
    return {
      status,
      pendingCount: outbox.length,
      lastSyncedRev,
      lastSyncedAt,
      lastError,
      online: typeof navigator === 'undefined' ? true : navigator.onLine !== false,
    };
  }

  function scheduleSync(delayMs = 60) {
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => {
      syncNow();
    }, delayMs);
  }

  function scheduleRetry() {
    clearTimeout(retryTimer);
    retryTimer = setTimeout(() => {
      syncNow();
    }, retryMs);
    retryMs = Math.min(60_000, retryMs * 2);
  }

  async function syncNow() {
    if (!db) return false;
    const cfg = getConnectionConfig();
    if (resolveBaseUrl(cfg) === null) {
      setStatus('unconfigured', 'Set your server URL in Data → Server connection');
      return false;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setStatus('offline');
      return false;
    }
    if (syncing) {
      syncAgain = true;
      return false;
    }

    syncing = true;
    clearTimeout(retryTimer);
    setStatus('syncing');

    const batch = [...outbox];
    const previousRev = lastSyncedRev;

    try {
      const res = await syncBatch({
        clientId: cfg.clientId,
        lastSyncedRev,
        mutations: batch.map(({ createdAt: _createdAt, ...m }) => m),
      });

      const appliedIds = res.appliedMutationIds || [];
      // The server refuses a mutation only when it can never succeed (an impossible date, an unknown type…):
      // sending it again would fail the same way, so it leaves the outbox and the reason is reported.
      const batchIds = new Set(batch.map((m) => m.id));
      const rejected = (res.rejectedMutations || []).filter((r) => r && batchIds.has(r.id));
      const doneIds = [...appliedIds, ...rejected.map((r) => r.id)];
      const syncedAt = new Date().toISOString();

      await db.applySyncResult({
        appliedMutationIds: doneIds,
        changes: res.changes,
        serverRev: res.serverRev,
        syncedAt,
      });

      // Update local in-memory baseDoc and outbox
      const doneSet = new Set(doneIds);
      outbox = outbox.filter((m) => !doneSet.has(m.id));

      const entryChanges = res.changes?.entries || [];
      const settingChanges = res.changes?.settings || [];
      for (const e of entryChanges) {
        if (e.deletedAt || !e.data || Object.keys(e.data).length === 0) {
          delete baseDoc.entries[e.dateKey];
        } else {
          baseDoc.entries[e.dateKey] = e.data;
        }
      }
      for (const s of settingChanges) {
        baseDoc.settings[s.section] = s.value;
      }

      lastSyncedRev = res.serverRev;
      lastSyncedAt = syncedAt;
      retryMs = 2000;

      rebuildViewDoc();
      setStatus(
        'synced',
        rejected.length
          ? `The server refused ${rejected.length} change(s), which were discarded: ${rejected[0].error}`
          : null,
      );

      // Notify UI if server sent updates we hadn't seen (either initial sync or remote edits), or if a refused
      // change was taken out of the local view.
      const receivedRemoteData =
        (entryChanges.length > 0 || settingChanges.length > 0) && (res.serverRev > previousRev || batch.length === 0);
      if (receivedRemoteData || rejected.length > 0) {
        emitRemoteChange();
      }

      return true;
    } catch (err) {
      if (err.code === 'AUTH' || err.status === 401) {
        setStatus('auth-required', 'Invalid or missing API token');
      } else if (err.code === 'UNCONFIGURED') {
        setStatus('unconfigured', 'Server URL not configured');
      } else if (err.code === 'NETWORK' || err.status === 0) {
        setStatus('offline', err.message);
        scheduleRetry();
      } else {
        setStatus('error', err.message);
        scheduleRetry();
      }
      return false;
    } finally {
      syncing = false;
      if (syncAgain) {
        syncAgain = false;
        scheduleSync(50);
      }
    }
  }

  function stopLiveEvents() {
    clearTimeout(sseReconnectTimer);
    if (sseAbort) {
      sseAbort.abort();
      sseAbort = null;
    }
  }

  function startLiveEvents() {
    stopLiveEvents();
    const cfg = getConnectionConfig();
    if (resolveBaseUrl(cfg) === null) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

    const ac = new AbortController();
    sseAbort = ac;

    streamEvents({
      signal: ac.signal,
      onOpen() {
        sseRetryMs = 1500;
      },
      onEvent(eventName, data) {
        if (eventName === 'ready' && data?.rev > lastSyncedRev) {
          scheduleSync(20);
        } else if (eventName === 'sync' && data?.rev > lastSyncedRev) {
          if (data.sourceClientId !== cfg.clientId) {
            scheduleSync(20);
          }
        }
      },
    })
      .then(() => {
        if (ac.signal.aborted) return;
        scheduleSseReconnect();
      })
      .catch((err) => {
        if (ac.signal.aborted) return;
        if (err.code === 'AUTH' || err.status === 401 || err.code === 'UNCONFIGURED') return;
        scheduleSseReconnect();
      });
  }

  function scheduleSseReconnect() {
    clearTimeout(sseReconnectTimer);
    sseReconnectTimer = setTimeout(() => {
      startLiveEvents();
    }, sseRetryMs);
    sseRetryMs = Math.min(30_000, sseRetryMs * 2);
  }

  async function init() {
    db = await openLocalDb();
    const snap = await db.loadSnapshot();
    baseDoc = { entries: snap.entries, settings: snap.settings };
    outbox = snap.outbox;
    lastSyncedRev = snap.lastSyncedRev;
    lastSyncedAt = snap.lastSyncedAt;
    rebuildViewDoc();

    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => {
        retryMs = 2000;
        syncNow();
        startLiveEvents();
      });
      window.addEventListener('offline', () => {
        stopLiveEvents();
        setStatus('offline');
      });
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          syncNow();
          if (!sseAbort) startLiveEvents();
        }
      });
    }

    // Attempt initial sync (if offline with cached data, UI still renders immediately)
    const cfg = getConnectionConfig();
    if (resolveBaseUrl(cfg) !== null) {
      await syncNow();
      startLiveEvents();
    } else {
      setStatus('unconfigured');
    }

    return viewDoc;
  }

  async function enqueue(mutation) {
    const full = {
      id: genId(),
      createdAt: Date.now(),
      clientUpdatedAt: new Date().toISOString(),
      ...mutation,
    };
    outbox.push(full);
    await db.saveOutboxMutation(full);
    rebuildViewDoc();
    emitStatus();
    scheduleSync(50);
    return full;
  }

  /**
   * Commits field-level entry changes (map of `{ [dateKey]: nextEntryOrUndefined }`)
   * computed against the current `viewDoc.entries`.
   */
  async function commitEntries(updatedEntriesByKey) {
    const mutations = [];
    for (const [dateKey, nextEntry] of Object.entries(updatedEntriesByKey)) {
      const prevEntry = viewDoc.entries[dateKey];
      const fields = diffEntryPatch(prevEntry, nextEntry);
      if (!fields) continue;
      mutations.push({ type: 'entry.patch', dateKey, fields });
    }
    for (const m of mutations) {
      await enqueue(m);
    }
    return mutations.length;
  }

  /**
   * Commits property-level settings updates (`{ profile?: {...}, objectives?: {...} }`).
   */
  async function commitSettings(sectionsPatch) {
    await enqueue({ type: 'settings.patch', sections: sectionsPatch });
  }

  /**
   * Imports a backup JSON document (uses fast server import when online,
   * falls back to queued offline mutations if unreachable).
   */
  async function importBackup(doc, { importSettings = true } = {}) {
    const cfg = getConnectionConfig();
    const canCallServer =
      resolveBaseUrl(cfg) !== null && (typeof navigator === 'undefined' || navigator.onLine !== false);
    if (canCallServer) {
      try {
        // Flush any pending local edits first so nothing is lost
        if (outbox.length) await syncNow();
        const res = await importDocument(doc, { mode: 'merge', importSettings });
        await syncNow();
        return { mode: 'server', backup: res?.backup || null };
      } catch (err) {
        if (err.code === 'AUTH' || err.status === 401) throw err;
        // Fall through to offline queueing on network errors
      }
    }

    for (const [dateKey, entryData] of Object.entries(doc.entries || {})) {
      if (entryData && typeof entryData === 'object') {
        await enqueue({ type: 'entry.patch', dateKey, fields: entryData });
      }
    }
    if (importSettings && doc.settings && typeof doc.settings === 'object') {
      await enqueue({ type: 'settings.patch', sections: doc.settings });
    }
    return { mode: 'offline-queued' };
  }

  /**
   * Updates server URL / API token, resets sync cursor if server URL changed, and reconnects.
   */
  async function updateConnection({ serverUrl, apiToken }) {
    const prev = getConnectionConfig();
    const next = saveConnectionConfig({ serverUrl, apiToken });
    const serverChanged = prev.serverUrl !== next.serverUrl;

    stopLiveEvents();
    if (serverChanged && db) {
      await db.clearCacheAndCursor();
      baseDoc = { entries: {}, settings: {} };
      lastSyncedRev = 0;
      lastSyncedAt = null;
      rebuildViewDoc();
    }

    if (resolveBaseUrl(next) === null) {
      setStatus('unconfigured');
      return { ok: false, reason: 'unconfigured' };
    }

    const ok = await syncNow();
    if (ok) startLiveEvents();
    return { ok, status: getStatus() };
  }

  return {
    init,
    get doc() {
      return viewDoc;
    },
    getStatus,
    syncNow,
    commitEntries,
    commitSettings,
    importBackup,
    updateConnection,
    testConnection: checkHealth,
    getConnectionConfig,
    apiRequest,
    onStatus(fn) {
      statusListeners.add(fn);
      return () => statusListeners.delete(fn);
    },
    onRemoteChange(fn) {
      remoteChangeListeners.add(fn);
      return () => remoteChangeListeners.delete(fn);
    },
    destroy() {
      stopLiveEvents();
      clearTimeout(syncTimer);
      clearTimeout(retryTimer);
    },
  };
}
