// Writes a consistent copy of the SQLite database, safe while the server is running (SQLite's VACUUM INTO). The
// deploy workflow runs it on the server before each restart, so every deploy can be undone with its data.
//
//   node scripts/backup-db.mjs <target.db>
//
// It copies the database the server would open: DB_FILE, else lifestyle.db in DATA_DIR (default: data/). Without a
// database yet, it says so and exits successfully. The target must not exist; its folder is created.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { createConfig } from '../src/server/config.js';

/**
 * @param {string} source Database to copy. Opened read-only.
 * @param {string} target New file to write.
 * @returns {string | null} The target path, or null when `source` does not exist.
 */
export function backupDatabase(source, target) {
  if (!fs.existsSync(source)) return null;
  if (fs.existsSync(target)) throw new Error(`${target} already exists.`);
  fs.mkdirSync(path.dirname(path.resolve(target)), { recursive: true });
  const db = new DatabaseSync(source, { readOnly: true });
  try {
    db.exec('PRAGMA busy_timeout = 5000;');
    db.prepare('VACUUM INTO ?').run(target);
  } finally {
    db.close();
  }
  return target;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const target = process.argv[2];
  if (!target || process.argv.length > 3) {
    console.error('Usage: node scripts/backup-db.mjs <target.db>');
    process.exit(2);
  }
  const { dbFile } = createConfig();
  try {
    const written = backupDatabase(dbFile, target);
    console.log(written ? `Backed up ${dbFile} to ${written}` : `No database at ${dbFile}: nothing to back up.`);
  } catch (error) {
    console.error(`Backup failed: ${error instanceof Error ? error.message : error}`);
    process.exit(1);
  }
}
