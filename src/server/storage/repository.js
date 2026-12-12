// @ts-check
import { SLEEP_FIELDS } from '../../../public/shared/stats.js';
import { ValidationError } from '../errors.js';

/** @import { DatabaseSync } from 'node:sqlite' */
/** @import { EntryRecord, ExportDocument, SettingsRecord } from '../../../public/shared/types.js' */

/**
 * An entry as stored, with the time each field last changed (for field-level last-write-wins).
 * @typedef {EntryRecord & { fieldTimestamps: Record<string, string> }} StoredEntry
 */

/**
 * A settings section as stored. For a section whose value is not an object, the time of the last change is kept
 * under `fieldTimestamps._value`.
 * @typedef {SettingsRecord & { fieldTimestamps: Record<string, string> }} StoredSettingsSection
 */

/** @typedef {{ force?: boolean, rev?: number | null }} WriteOptions `force` ignores timestamps; `rev` reuses a revision. */

/** @typedef {ReturnType<typeof createRepository>} Repository */

const ALL_MANAGED_SLEEP_FIELDS = [...SLEEP_FIELDS, 'napHours', 'screenInBedPending'];
export const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * True for a well-formed `YYYY-MM-DD` key that is also a real calendar date (rejects e.g. `2026-13-45`).
 * @param {unknown} key
 * @returns {boolean}
 */
export function isValidDateKey(key) {
  if (typeof key !== 'string' || !DATE_KEY_RE.test(key)) return false;
  const d = new Date(`${key}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === key;
}

/**
 * Any parseable date string as a canonical ISO 8601 UTC timestamp; `fallback` (now) otherwise.
 * @param {unknown} ts
 * @param {string} [fallback]
 * @returns {string}
 */
export function normalizeTimestamp(ts, fallback = new Date().toISOString()) {
  if (typeof ts !== 'string' || !ts.trim()) return fallback;
  const parsed = Date.parse(ts);
  if (Number.isNaN(parsed)) return fallback;
  return new Date(parsed).toISOString();
}

/**
 * @param {unknown} v
 * @returns {v is Record<string, any>}
 */
function isPlainObject(v) {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

/**
 * @param {any} raw
 * @param {any} fallback
 * @returns {any}
 */
function parseJson(raw, fallback) {
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

/**
 * @param {Record<string, any>} row
 * @returns {StoredEntry}
 */
function deserializeEntryRow(row) {
  return {
    dateKey: row.date_key,
    data: parseJson(row.data_json, {}),
    fieldTimestamps: parseJson(row.field_ts_json, {}),
    rev: row.rev,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at ?? null,
  };
}

/**
 * @param {Record<string, any>} row
 * @returns {StoredSettingsSection}
 */
function deserializeSettingsRow(row) {
  return {
    section: row.section,
    value: parseJson(row.value_json, {}),
    fieldTimestamps: parseJson(row.field_ts_json, {}),
    rev: row.rev,
    updatedAt: row.updated_at,
  };
}

/**
 * Data access for entries, settings, the revision counter and applied sync mutations. Every write bumps the
 * server revision, so clients can pull only what changed.
 * @param {DatabaseSync} db
 */
export function createRepository(db) {
  let txDepth = 0;

  const stmts = {
    getMeta: db.prepare('SELECT value FROM sync_meta WHERE key = ?'),
    setMeta: db.prepare(
      'INSERT INTO sync_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    ),
    countEntries: db.prepare('SELECT COUNT(*) AS count FROM entries'),
    getEntry: db.prepare('SELECT * FROM entries WHERE date_key = ?'),
    upsertEntry: db.prepare(`
      INSERT INTO entries (date_key, data_json, field_ts_json, rev, updated_at, deleted_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(date_key) DO UPDATE SET
        data_json = excluded.data_json,
        field_ts_json = excluded.field_ts_json,
        rev = excluded.rev,
        updated_at = excluded.updated_at,
        deleted_at = excluded.deleted_at
    `),
    listEntriesAll: db.prepare('SELECT * FROM entries ORDER BY date_key ASC'),
    listEntriesActive: db.prepare('SELECT * FROM entries WHERE deleted_at IS NULL ORDER BY date_key ASC'),
    listEntriesSince: db.prepare('SELECT * FROM entries WHERE rev > ? ORDER BY rev ASC, date_key ASC'),
    getSettingsSection: db.prepare('SELECT * FROM settings WHERE section = ?'),
    upsertSettings: db.prepare(`
      INSERT INTO settings (section, value_json, field_ts_json, rev, updated_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(section) DO UPDATE SET
        value_json = excluded.value_json,
        field_ts_json = excluded.field_ts_json,
        rev = excluded.rev,
        updated_at = excluded.updated_at
    `),
    listSettingsAll: db.prepare('SELECT * FROM settings ORDER BY section ASC'),
    listSettingsSince: db.prepare('SELECT * FROM settings WHERE rev > ? ORDER BY rev ASC, section ASC'),
    deleteAllEntries: db.prepare('DELETE FROM entries'),
    deleteAllSettings: db.prepare('DELETE FROM settings'),
    getMutation: db.prepare('SELECT mutation_id FROM applied_mutations WHERE mutation_id = ?'),
    insertMutation: db.prepare(
      'INSERT OR IGNORE INTO applied_mutations (mutation_id, client_id, applied_at) VALUES (?, ?, ?)',
    ),
    pruneMutations: db.prepare('DELETE FROM applied_mutations WHERE applied_at < ?'),
  };

  /**
   * Runs `fn` in a transaction (a savepoint when nested) and rolls back if it throws.
   * @template T
   * @param {() => T} fn
   * @returns {T}
   */
  function transaction(fn) {
    const outer = txDepth === 0;
    const sp = `sp_${txDepth}`;
    txDepth += 1;
    try {
      db.exec(outer ? 'BEGIN IMMEDIATE' : `SAVEPOINT ${sp}`);
      const result = fn();
      db.exec(outer ? 'COMMIT' : `RELEASE SAVEPOINT ${sp}`);
      return result;
    } catch (err) {
      try {
        db.exec(outer ? 'ROLLBACK' : `ROLLBACK TO SAVEPOINT ${sp}`);
        if (!outer) db.exec(`RELEASE SAVEPOINT ${sp}`);
      } catch {
        // Ignore rollback secondary errors
      }
      throw err;
    } finally {
      txDepth -= 1;
    }
  }

  /** @returns {number} */
  function getCurrentRev() {
    const row = stmts.getMeta.get('current_rev');
    return row ? Number(row.value) : 0;
  }

  /** @returns {number} The new revision. */
  function bumpRev() {
    const next = getCurrentRev() + 1;
    stmts.setMeta.run('current_rev', String(next));
    return next;
  }

  /** @returns {number} Rows in the entries table, deleted ones included. */
  function getEntryCount() {
    return Number(stmts.countEntries.get()?.count ?? 0);
  }

  /**
   * @param {string} dateKey
   * @returns {StoredEntry | null}
   */
  function getEntry(dateKey) {
    const row = stmts.getEntry.get(dateKey);
    return row ? deserializeEntryRow(row) : null;
  }

  /**
   * @param {string} section
   * @returns {StoredSettingsSection | null}
   */
  function getSettingsSection(section) {
    const row = stmts.getSettingsSection.get(section);
    return row ? deserializeSettingsRow(row) : null;
  }

  /**
   * Entries by date; with `sinceRev`, only those changed after that revision (deleted ones included), by revision.
   * @param {{ sinceRev?: number | null, from?: string | null, to?: string | null, includeDeleted?: boolean }} [query]
   * @returns {StoredEntry[]}
   */
  function listEntries({ sinceRev = null, from = null, to = null, includeDeleted = false } = {}) {
    let rows;
    if (sinceRev != null) {
      rows = stmts.listEntriesSince.all(Number(sinceRev));
    } else if (includeDeleted) {
      rows = stmts.listEntriesAll.all();
    } else {
      rows = stmts.listEntriesActive.all();
    }
    let out = rows.map(deserializeEntryRow);
    if (from) out = out.filter((r) => r.dateKey >= from);
    if (to) out = out.filter((r) => r.dateKey <= to);
    return out;
  }

  /**
   * @param {{ sinceRev?: number | null }} [query]
   * @returns {StoredSettingsSection[]}
   */
  function listSettings({ sinceRev = null } = {}) {
    const rows = sinceRev != null ? stmts.listSettingsSince.all(Number(sinceRev)) : stmts.listSettingsAll.all();
    return rows.map(deserializeSettingsRow);
  }

  /**
   * Every settings section, by name.
   * @returns {Record<string, unknown>}
   */
  function getFullSettingsObject() {
    /** @type {Record<string, unknown>} */
    const out = {};
    for (const row of listSettings()) {
      out[row.section] = row.value;
    }
    return out;
  }

  /**
   * All live data as one export document.
   * @returns {ExportDocument}
   */
  function getFullDocument() {
    /** @type {ExportDocument['entries']} */
    const entries = {};
    /** @type {string | null} */
    let latest = null;
    for (const row of listEntries({ includeDeleted: false })) {
      if (Object.keys(row.data).length > 0) {
        entries[row.dateKey] = row.data;
      }
      if (!latest || row.updatedAt > latest) latest = row.updatedAt;
    }
    /** @type {ExportDocument['settings']} */
    const settings = {};
    for (const row of listSettings()) {
      settings[row.section] = row.value;
      if (!latest || row.updatedAt > latest) latest = row.updatedAt;
    }
    return {
      version: 1,
      rev: getCurrentRev(),
      updatedAt: latest || new Date().toISOString(),
      settings,
      entries,
    };
  }

  /**
   * Field-level Last-Write-Wins merge for a single date entry.
   * Setting a field to `null` removes that field (if timestamp wins).
   * @param {string} dateKey
   * @param {Record<string, unknown>} fields
   * @param {unknown} [clientUpdatedAt] When the client made the change; now when missing or invalid.
   * @param {WriteOptions} [options]
   * @returns {{ changed: boolean, entry: StoredEntry | null }}
   */
  function patchEntryFields(dateKey, fields, clientUpdatedAt, { force = false, rev = null } = {}) {
    if (!isValidDateKey(dateKey)) throw new ValidationError(`Invalid date key: ${dateKey}`);
    if (!isPlainObject(fields)) throw new ValidationError('Entry patch fields must be a plain object');

    return transaction(() => {
      const ts = normalizeTimestamp(clientUpdatedAt);
      const existing = getEntry(dateKey);
      const data = existing ? { ...existing.data } : {};
      const fieldTs = existing ? { ...existing.fieldTimestamps } : {};
      let changed = false;

      for (const [k, v] of Object.entries(fields)) {
        if (!k || k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
        const prevTs = fieldTs[k];
        if (!force && prevTs && ts < prevTs) continue;

        if (v === null || v === undefined || v === '') {
          if (k in data) {
            delete data[k];
            changed = true;
          }
          if (fieldTs[k] !== ts) {
            fieldTs[k] = ts;
            changed = true;
          }
        } else {
          const same = JSON.stringify(data[k]) === JSON.stringify(v);
          if (!same) {
            data[k] = v;
            changed = true;
          }
          if (fieldTs[k] !== ts) {
            fieldTs[k] = ts;
            if (!existing) changed = true;
          }
        }
      }

      const hasData = Object.keys(data).length > 0;
      const nextDeletedAt = hasData ? null : ts;

      if (!existing && !hasData) {
        return { changed: false, entry: null };
      }

      if (!changed && existing && existing.deletedAt === nextDeletedAt) {
        return { changed: false, entry: existing };
      }

      const nextRev = rev ?? bumpRev();
      const updatedAt = existing && existing.updatedAt > ts ? existing.updatedAt : ts;
      stmts.upsertEntry.run(dateKey, JSON.stringify(data), JSON.stringify(fieldTs), nextRev, updatedAt, nextDeletedAt);

      return {
        changed: true,
        entry: {
          dateKey,
          data,
          fieldTimestamps: fieldTs,
          rev: nextRev,
          updatedAt,
          deletedAt: nextDeletedAt,
        },
      };
    });
  }

  /**
   * Clears managed sleep fields for a date while preserving archived non-sleep fields.
   * Marks the row soft-deleted if no fields remain.
   * @param {string} dateKey
   * @param {unknown} [clientUpdatedAt]
   * @param {WriteOptions} [options]
   * @returns {{ changed: boolean, entry: StoredEntry | null }}
   */
  function deleteEntrySleepFields(dateKey, clientUpdatedAt, { force = false, rev = null } = {}) {
    const clearPatch = Object.fromEntries(ALL_MANAGED_SLEEP_FIELDS.map((f) => [f, null]));
    return patchEntryFields(dateKey, clearPatch, clientUpdatedAt, { force, rev });
  }

  /**
   * Section/property-level Last-Write-Wins merge for settings (`profile`, `objectives`, etc.).
   * @param {Record<string, unknown>} sectionsPatch
   * @param {unknown} [clientUpdatedAt]
   * @param {WriteOptions} [options]
   * @returns {{ changed: boolean, sections: StoredSettingsSection[], rev: number }}
   */
  function patchSettings(sectionsPatch, clientUpdatedAt, { force = false, rev = null } = {}) {
    if (!isPlainObject(sectionsPatch)) throw new ValidationError('Settings patch must be a plain object');

    return transaction(() => {
      const ts = normalizeTimestamp(clientUpdatedAt);
      /** @type {StoredSettingsSection[]} */
      const updatedSections = [];
      let sharedRev = rev;

      for (const [section, incoming] of Object.entries(sectionsPatch)) {
        if (!section || section === '__proto__' || section === 'constructor' || section === 'prototype') continue;
        const existing = getSettingsSection(section);

        if (isPlainObject(incoming)) {
          const value = existing && isPlainObject(existing.value) ? { ...existing.value } : {};
          const fieldTs = existing ? { ...existing.fieldTimestamps } : {};
          let changed = false;

          for (const [k, v] of Object.entries(incoming)) {
            if (!k || k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
            const prevTs = fieldTs[k];
            if (!force && prevTs && ts < prevTs) continue;

            if (v === null || v === undefined) {
              if (k in value) {
                delete value[k];
                changed = true;
              }
              if (fieldTs[k] !== ts) {
                fieldTs[k] = ts;
                changed = true;
              }
            } else {
              const same = JSON.stringify(value[k]) === JSON.stringify(v);
              if (!same) {
                value[k] = v;
                changed = true;
              }
              if (fieldTs[k] !== ts) {
                fieldTs[k] = ts;
                if (!existing) changed = true;
              }
            }
          }

          if (!changed && existing) continue;
          if (sharedRev == null) sharedRev = bumpRev();
          const updatedAt = existing && existing.updatedAt > ts ? existing.updatedAt : ts;
          stmts.upsertSettings.run(section, JSON.stringify(value), JSON.stringify(fieldTs), sharedRev, updatedAt);
          updatedSections.push({ section, value, fieldTimestamps: fieldTs, rev: sharedRev, updatedAt });
        } else {
          // Non-object section (e.g., archived `habits` array)
          const fieldTs = existing ? { ...existing.fieldTimestamps } : {};
          const prevTs = fieldTs._value;
          if (!force && prevTs && ts < prevTs) continue;
          const same = existing && JSON.stringify(existing.value) === JSON.stringify(incoming);
          if (same) continue;
          if (sharedRev == null) sharedRev = bumpRev();
          fieldTs._value = ts;
          const updatedAt = existing && existing.updatedAt > ts ? existing.updatedAt : ts;
          stmts.upsertSettings.run(section, JSON.stringify(incoming), JSON.stringify(fieldTs), sharedRev, updatedAt);
          updatedSections.push({ section, value: incoming, fieldTimestamps: fieldTs, rev: sharedRev, updatedAt });
        }
      }

      return { changed: updatedSections.length > 0, sections: updatedSections, rev: sharedRev ?? getCurrentRev() };
    });
  }

  /**
   * Imports a full legacy/export JSON document into SQLite.
   * - `mode: 'merge'` merges entries/settings with LWW (non-destructive).
   * - `mode: 'replace'` overwrites existing entries & settings cleanly (marks removed entries soft-deleted so syncing clients learn about removals).
   * @param {any} doc Parsed document (see ExportDocument); validated here.
   * @param {{ mode?: 'merge' | 'replace', importSettings?: boolean, updatedAt?: string }} [options]
   * @returns {{ rev: number, updatedAt: string, importedEntries: number }}
   */
  function importDocument(doc, { mode = 'merge', importSettings = true, updatedAt = new Date().toISOString() } = {}) {
    if (!isPlainObject(doc) || !isPlainObject(doc.entries)) {
      throw new ValidationError('Invalid document: entries object is required');
    }
    const keys = Object.keys(doc.entries);
    if (!keys.every(isValidDateKey)) {
      throw new ValidationError('Invalid document: all entry keys must be YYYY-MM-DD');
    }

    return transaction(() => {
      const ts = normalizeTimestamp(updatedAt);
      const nextRev = bumpRev();

      if (mode === 'replace') {
        const incomingKeys = new Set(keys);
        for (const existing of listEntries({ includeDeleted: false })) {
          if (!incomingKeys.has(existing.dateKey)) {
            const clearedTs = { ...existing.fieldTimestamps };
            for (const k of Object.keys(existing.data)) clearedTs[k] = ts;
            stmts.upsertEntry.run(existing.dateKey, '{}', JSON.stringify(clearedTs), nextRev, ts, ts);
          }
        }
      }

      for (const [dateKey, entryData] of Object.entries(doc.entries)) {
        if (!isPlainObject(entryData)) continue;
        if (mode === 'replace') {
          const existing = getEntry(dateKey);
          const fieldTs = existing ? { ...existing.fieldTimestamps } : {};
          /** @type {Record<string, unknown>} */
          const cleanData = {};
          for (const [k, v] of Object.entries(entryData)) {
            if (v !== null && v !== undefined && v !== '') {
              cleanData[k] = v;
              fieldTs[k] = ts;
            }
          }
          if (existing) {
            for (const k of Object.keys(existing.data)) {
              if (!(k in cleanData)) fieldTs[k] = ts;
            }
          }
          const deletedAt = Object.keys(cleanData).length === 0 ? ts : null;
          stmts.upsertEntry.run(dateKey, JSON.stringify(cleanData), JSON.stringify(fieldTs), nextRev, ts, deletedAt);
        } else {
          patchEntryFields(dateKey, entryData, ts, { force: false, rev: nextRev });
        }
      }

      if (importSettings && isPlainObject(doc.settings)) {
        if (mode === 'replace') {
          const incomingSections = new Set(Object.keys(doc.settings));
          for (const existing of listSettings()) {
            if (!incomingSections.has(existing.section)) {
              const clearedTs = { ...existing.fieldTimestamps };
              if (isPlainObject(existing.value)) {
                for (const k of Object.keys(existing.value)) clearedTs[k] = ts;
              }
              stmts.upsertSettings.run(existing.section, '{}', JSON.stringify(clearedTs), nextRev, ts);
            }
          }
          for (const [section, value] of Object.entries(doc.settings)) {
            const existing = getSettingsSection(section);
            const fieldTs = existing ? { ...existing.fieldTimestamps } : {};
            if (isPlainObject(value)) {
              for (const k of Object.keys(value)) fieldTs[k] = ts;
              if (existing && isPlainObject(existing.value)) {
                for (const k of Object.keys(existing.value)) {
                  if (!(k in value)) fieldTs[k] = ts;
                }
              }
            } else {
              fieldTs._value = ts;
            }
            stmts.upsertSettings.run(section, JSON.stringify(value), JSON.stringify(fieldTs), nextRev, ts);
          }
        } else {
          patchSettings(doc.settings, ts, { force: false, rev: nextRev });
        }
      }

      return { rev: nextRev, updatedAt: ts, importedEntries: keys.length };
    });
  }

  /**
   * True when a sync mutation with this id was already applied.
   * @param {string} mutationId
   * @returns {boolean}
   */
  function hasMutation(mutationId) {
    return Boolean(stmts.getMutation.get(mutationId));
  }

  /**
   * @param {string} mutationId
   * @param {string} clientId
   * @param {string} [appliedAt]
   */
  function recordMutation(mutationId, clientId, appliedAt = new Date().toISOString()) {
    stmts.insertMutation.run(mutationId, clientId || 'unknown', normalizeTimestamp(appliedAt));
  }

  /**
   * Forgets applied mutation ids older than `maxAgeDays`.
   * @param {number} [maxAgeDays]
   */
  function pruneOldMutations(maxAgeDays = 30) {
    const cutoff = new Date(Date.now() - maxAgeDays * 86400_000).toISOString();
    stmts.pruneMutations.run(cutoff);
  }

  return {
    db,
    transaction,
    getCurrentRev,
    bumpRev,
    getEntryCount,
    getEntry,
    listEntries,
    listSettings,
    getFullSettingsObject,
    getFullDocument,
    patchEntryFields,
    deleteEntrySleepFields,
    patchSettings,
    importDocument,
    hasMutation,
    recordMutation,
    pruneOldMutations,
  };
}
