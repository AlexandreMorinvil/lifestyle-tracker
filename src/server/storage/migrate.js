import fs from 'node:fs';
import path from 'node:path';

/**
 * Safely migrates a legacy `data/data.json` into SQLite on first boot
 * when the SQLite database is completely empty (`rev === 0` and 0 entries).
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
