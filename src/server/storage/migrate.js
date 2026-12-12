// @ts-check
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/** @import { Repository } from './repository.js' */

// Start-up migrations from the Habit Tracker era (before v2.0.0):
// - `data/habits.db`: the SQLite database before the rename to `data/lifestyle.db`.
// - `data/data.json`: the JSON file store used before SQLite.
// Both run on every start but do nothing once migrated (or when the old file is absent).
// Removal criteria: remove a migration, its tests and the CHANGELOG note once every known install has started on
// v2.0.0 or later at least once and its old file has been migrated (the server logs the migration). Until then keep
// them: they are the only upgrade path for an old data folder.

/**
 * Outcome of a start-up migration. `reason` says why nothing was migrated.
 * @typedef {{ migrated: false, reason: string }
 *   | { migrated: true, mode: 'copy' | 'merge', rev: number, importedEntries: number, importedSettings: number }
 * } LegacyDbMigration
 */

const LEGACY_DB_MIGRATED_META_KEY = 'migrated_from_habits_db';

/**
 * @param {any} raw JSON text from a database row.
 * @param {any} fallback Returned when `raw` is not valid JSON.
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
 * @param {unknown} v
 * @returns {v is Record<string, any>}
 */
function isPlainObject(v) {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

/**
 * Groups an object's fields by the timestamp of their last change, so each group can be merged with its own time.
 * @param {Record<string, unknown>} obj
 * @param {unknown} fieldTs Timestamp per field name.
 * @param {string} fallbackTs For fields without a timestamp.
 * @returns {Map<string, Record<string, unknown>>}
 */
function groupFieldsByTimestamp(obj, fieldTs, fallbackTs) {
  /** @type {Map<string, Record<string, unknown>>} */
  const groups = new Map();
  for (const [k, v] of Object.entries(obj)) {
    const ts = (isPlainObject(fieldTs) && typeof fieldTs[k] === 'string' && fieldTs[k]) || fallbackTs;
    let group = groups.get(ts);
    if (!group) {
      group = {};
      groups.set(ts, group);
    }
    group[k] = v;
  }
  return groups;
}

/**
 * Safely migrates a legacy `data/habits.db` SQLite database into the renamed
 * `data/lifestyle.db` once, preserving all entries, settings, field-level LWW
 * timestamps, and applied mutation history.
 *
 * - If the target database is completely empty, copies rows verbatim (preserving
 *   exact revisions and timestamps).
 * - If the target database already has revisions (e.g. from an earlier boot after
 *   the rename), merges legacy entries and settings non-destructively via LWW so
 *   no newer edits in `lifestyle.db` are overwritten and syncing clients receive
 *   all recovered rows.
 */
/**
 * @param {Repository} repo
 * @param {{ legacyDbFile?: string | null, dbFile?: string }} [files]
 * @returns {LegacyDbMigration}
 */
export function migrateFromLegacyDbIfNeeded(repo, { legacyDbFile, dbFile } = {}) {
  if (!legacyDbFile || !fs.existsSync(legacyDbFile)) {
    return { migrated: false, reason: 'no-legacy-db' };
  }
  if (dbFile && dbFile !== ':memory:' && path.resolve(legacyDbFile) === path.resolve(dbFile)) {
    return { migrated: false, reason: 'same-db-file' };
  }

  const already = repo.db.prepare('SELECT value FROM sync_meta WHERE key = ?').get(LEGACY_DB_MIGRATED_META_KEY);
  if (already) {
    return { migrated: false, reason: 'already-migrated' };
  }

  let legacyDb;
  try {
    legacyDb = new DatabaseSync(legacyDbFile);
    const tables = new Set(
      legacyDb
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
        .all()
        .map((r) => r.name),
    );
    if (!tables.has('entries') || !tables.has('settings') || !tables.has('sync_meta')) {
      return { migrated: false, reason: 'invalid-legacy-db' };
    }

    const legacyEntries = legacyDb.prepare('SELECT * FROM entries ORDER BY date_key ASC').all();
    const legacySettings = legacyDb.prepare('SELECT * FROM settings ORDER BY section ASC').all();
    const legacyMutations = tables.has('applied_mutations')
      ? legacyDb.prepare('SELECT * FROM applied_mutations').all()
      : [];
    const legacyRevRow = legacyDb.prepare('SELECT value FROM sync_meta WHERE key = ?').get('current_rev');
    const legacyRev = legacyRevRow ? Number(legacyRevRow.value) || 0 : 0;

    if (legacyEntries.length === 0 && legacySettings.length === 0 && legacyRev === 0) {
      return { migrated: false, reason: 'empty-legacy-db' };
    }

    const setMeta = repo.db.prepare(
      'INSERT INTO sync_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    );
    const insertMutation = repo.db.prepare(
      'INSERT OR IGNORE INTO applied_mutations (mutation_id, client_id, applied_at) VALUES (?, ?, ?)',
    );
    const migratedAt = new Date().toISOString();

    const targetEmpty = repo.getCurrentRev() === 0 && repo.getEntryCount() === 0 && repo.listSettings().length === 0;

    if (targetEmpty) {
      const insertEntry = repo.db.prepare(`
        INSERT INTO entries (date_key, data_json, field_ts_json, rev, updated_at, deleted_at)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(date_key) DO UPDATE SET
          data_json = excluded.data_json,
          field_ts_json = excluded.field_ts_json,
          rev = excluded.rev,
          updated_at = excluded.updated_at,
          deleted_at = excluded.deleted_at
      `);
      const insertSetting = repo.db.prepare(`
        INSERT INTO settings (section, value_json, field_ts_json, rev, updated_at)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(section) DO UPDATE SET
          value_json = excluded.value_json,
          field_ts_json = excluded.field_ts_json,
          rev = excluded.rev,
          updated_at = excluded.updated_at
      `);

      const finalRev = repo.transaction(() => {
        let maxRev = legacyRev;
        for (const row of legacyEntries) {
          insertEntry.run(
            row.date_key,
            row.data_json,
            row.field_ts_json,
            row.rev,
            row.updated_at,
            row.deleted_at ?? null,
          );
          if (Number(row.rev) > maxRev) maxRev = Number(row.rev);
        }
        for (const row of legacySettings) {
          insertSetting.run(row.section, row.value_json, row.field_ts_json, row.rev, row.updated_at);
          if (Number(row.rev) > maxRev) maxRev = Number(row.rev);
        }
        for (const row of legacyMutations) {
          insertMutation.run(row.mutation_id, row.client_id, row.applied_at);
        }
        const resolvedRev = Math.max(maxRev, legacyEntries.length || legacySettings.length ? 1 : 0);
        setMeta.run('current_rev', String(resolvedRev));
        setMeta.run(LEGACY_DB_MIGRATED_META_KEY, migratedAt);
        return resolvedRev;
      });

      const activeEntries = legacyEntries.filter((r) => !r.deleted_at).length;
      return {
        migrated: true,
        mode: 'copy',
        rev: finalRev,
        importedEntries: activeEntries,
        importedSettings: legacySettings.length,
      };
    }

    // Target already initialized: merge legacy rows non-destructively using field-level LWW.
    /** @type {LegacyDbMigration} */
    const result = repo.transaction(() => {
      const nextRev = repo.getCurrentRev() + 1;
      let changedEntries = 0;
      let changedSettings = 0;

      for (const row of legacyEntries) {
        const data = parseJson(row.data_json, {});
        if (!isPlainObject(data) || Object.keys(data).length === 0) continue;
        const fieldTs = parseJson(row.field_ts_json, {});
        let entryChanged = false;
        for (const [ts, fields] of groupFieldsByTimestamp(data, fieldTs, row.updated_at)) {
          const r = repo.patchEntryFields(row.date_key, fields, ts, { rev: nextRev });
          if (r.changed) entryChanged = true;
        }
        if (entryChanged) changedEntries += 1;
      }

      for (const row of legacySettings) {
        const value = parseJson(row.value_json, null);
        if (value == null) continue;
        const fieldTs = parseJson(row.field_ts_json, {});
        let sectionChanged = false;
        if (isPlainObject(value)) {
          for (const [ts, fields] of groupFieldsByTimestamp(value, fieldTs, row.updated_at)) {
            const r = repo.patchSettings({ [row.section]: fields }, ts, { rev: nextRev });
            if (r.changed) sectionChanged = true;
          }
        } else {
          const ts = (isPlainObject(fieldTs) && typeof fieldTs._value === 'string' && fieldTs._value) || row.updated_at;
          const r = repo.patchSettings({ [row.section]: value }, ts, { rev: nextRev });
          if (r.changed) sectionChanged = true;
        }
        if (sectionChanged) changedSettings += 1;
      }

      for (const row of legacyMutations) {
        insertMutation.run(row.mutation_id, row.client_id, row.applied_at);
      }

      const finalRev = changedEntries > 0 || changedSettings > 0 ? nextRev : repo.getCurrentRev();
      if (finalRev !== repo.getCurrentRev()) {
        setMeta.run('current_rev', String(finalRev));
      }
      setMeta.run(LEGACY_DB_MIGRATED_META_KEY, migratedAt);

      return {
        migrated: true,
        mode: 'merge',
        rev: finalRev,
        importedEntries: changedEntries,
        importedSettings: changedSettings,
      };
    });

    return result;
  } finally {
    try {
      legacyDb?.close();
    } catch {
      // Ignore close errors
    }
  }
}

/**
 * Safely migrates a legacy `data/data.json` into SQLite on first boot
 * when the SQLite database is completely empty (`rev === 0` and 0 entries).
 */
/**
 * @param {Repository} repo
 * @param {{ legacyDataFile?: string, backupDir?: string }} [files]
 * @returns {{ migrated: false, reason: string } | { migrated: true, rev: number, importedEntries: number }}
 */
export function migrateFromJsonIfNeeded(repo, { legacyDataFile, backupDir } = {}) {
  if (!legacyDataFile || !fs.existsSync(legacyDataFile)) {
    return { migrated: false, reason: 'no-legacy-file' };
  }
  if (repo.getCurrentRev() > 0 || repo.getEntryCount() > 0) {
    return { migrated: false, reason: 'db-already-initialized' };
  }

  const raw = fs.readFileSync(legacyDataFile, 'utf8');
  const doc = JSON.parse(raw);

  if (backupDir) {
    fs.mkdirSync(backupDir, { recursive: true });
    const preBackup = path.join(backupDir, 'data-pre-sqlite-migration.json');
    if (!fs.existsSync(preBackup)) {
      fs.copyFileSync(legacyDataFile, preBackup);
    }
  }

  const result = repo.importDocument(doc, {
    mode: 'replace',
    importSettings: true,
    updatedAt: doc.updatedAt || new Date().toISOString(),
  });

  return {
    migrated: true,
    rev: result.rev,
    importedEntries: result.importedEntries,
  };
}
