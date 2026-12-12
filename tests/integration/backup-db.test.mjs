import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { backupDatabase } from '../../scripts/backup-db.mjs';
import { openDatabase } from '../../src/server/storage/db.js';
import { createRepository } from '../../src/server/storage/repository.js';
import { makeTempDir } from '../helpers/server.mjs';

test('backupDatabase copies a database that is open and being written to', () => {
  const dir = makeTempDir('lifestyle-backup-db-');
  const source = path.join(dir, 'lifestyle.db');
  const db = openDatabase(source); // stays open, in WAL mode, as in the running server
  try {
    const repo = createRepository(db);
    repo.patchEntryFields('2026-12-07', { bedtime: '23:00', wake: '07:00' }, '2026-12-07T23:05:00.000Z');

    const target = path.join(dir, 'backups', 'pre-deploy-abc.db');
    assert.equal(backupDatabase(source, target), target);
    repo.patchEntryFields('2026-12-08', { bedtime: '22:30' }, '2026-12-08T22:35:00.000Z');

    const copy = openDatabase(target);
    try {
      const restored = createRepository(copy);
      assert.deepEqual(restored.getEntry('2026-12-07')?.data, { bedtime: '23:00', wake: '07:00' });
      assert.equal(restored.getEntry('2026-12-08'), null, 'later writes are not in the backup');
    } finally {
      copy.close();
    }

    assert.throws(() => backupDatabase(source, target), /already exists/);
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('backupDatabase does nothing when there is no database yet', () => {
  const dir = makeTempDir('lifestyle-backup-db-');
  try {
    assert.equal(backupDatabase(path.join(dir, 'missing.db'), path.join(dir, 'copy.db')), null);
    assert.equal(fs.existsSync(path.join(dir, 'copy.db')), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
