// @ts-check
import fs from 'node:fs';
import path from 'node:path';

/** @import { Repository } from './repository.js' */

/**
 * Writes `data-YYYY-MM-DD.json` once per (UTC) day and deletes the oldest daily backups beyond `keepBackups`.
 * @param {Pick<Repository, 'getFullDocument'>} repo
 * @param {{ backupDir?: string, keepBackups?: number, now?: Date }} [options] Does nothing without `backupDir`.
 * @returns {string | null} Path of the new backup, or null when today's backup already existed.
 */
export function backupOncePerDay(repo, { backupDir, keepBackups = 30, now = new Date() } = {}) {
  if (!backupDir) return null;
  fs.mkdirSync(backupDir, { recursive: true });
  const day = now.toISOString().slice(0, 10);
  const target = path.join(backupDir, `data-${day}.json`);
  let created = false;

  if (!fs.existsSync(target)) {
    const doc = repo.getFullDocument();
    const tmp = `${target}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(doc, null, 2));
    fs.renameSync(tmp, target);
    created = true;
  }

  const files = fs
    .readdirSync(backupDir)
    .filter((f) => /^data-\d{4}-\d{2}-\d{2}\.json$/.test(f))
    .sort();
  for (const f of files.slice(0, Math.max(0, files.length - keepBackups))) {
    fs.unlinkSync(path.join(backupDir, f));
  }

  return created ? target : null;
}

const PRE_IMPORT_RE = /^pre-import-.+\.json$/;

/**
 * Writes a full copy of the current data before a destructive (replace-mode) import, and keeps only the newest
 * `keep` such copies. File names sort chronologically: `pre-import-2026-12-12T09-30-00.000Z.json`.
 * Returns the file name (not the full path) so it can be shown to the user.
 * @param {Pick<Repository, 'getFullDocument'>} repo
 * @param {{ backupDir?: string, keep?: number, now?: Date }} [options] Throws without `backupDir`.
 * @returns {string}
 */
export function backupBeforeReplace(repo, { backupDir, keep = 10, now = new Date() } = {}) {
  if (!backupDir) throw new Error('backupDir is required');
  fs.mkdirSync(backupDir, { recursive: true });

  const stamp = now.toISOString().replace(/:/g, '-');
  let name = `pre-import-${stamp}.json`;
  for (let i = 2; fs.existsSync(path.join(backupDir, name)); i += 1) {
    name = `pre-import-${stamp}-${i}.json`;
  }

  const target = path.join(backupDir, name);
  const tmp = `${target}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(repo.getFullDocument(), null, 2));
  fs.renameSync(tmp, target);

  const files = fs
    .readdirSync(backupDir)
    .filter((f) => PRE_IMPORT_RE.test(f))
    .sort();
  for (const f of files.slice(0, Math.max(0, files.length - keep))) {
    fs.unlinkSync(path.join(backupDir, f));
  }

  return name;
}
