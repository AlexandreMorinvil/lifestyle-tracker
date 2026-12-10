import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase } from '../src/server/storage/db.js';
import { createRepository } from '../src/server/storage/repository.js';
import { migrateFromJsonIfNeeded } from '../src/server/storage/migrate.js';
import { backupOncePerDay } from '../src/server/storage/backup.js';

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'lifestyle-storage-test-'));
}

test('SQLite field-level LWW merges concurrent edits to different fields cleanly', () => {
  const db = openDatabase(':memory:');
  const repo = createRepository(db);

  // Device A logs bedtime offline at 23:05
  const r1 = repo.patchEntryFields('2026-12-07', { bedtime: '23:00', screenInBedMin: 10 }, '2026-12-07T23:05:00.000Z');
  assert.equal(r1.changed, true);
  assert.equal(r1.entry.rev, 1);

  // Device B logs wake-up and archived steps on same date with an earlier or later timestamp
  const r2 = repo.patchEntryFields('2026-12-07', { wake: '07:00', steps: 8200 }, '2026-12-07T07:15:00.000Z');
  assert.equal(r2.changed, true);
  assert.equal(r2.entry.rev, 2);
  assert.deepEqual(r2.entry.data, { bedtime: '23:00', screenInBedMin: 10, wake: '07:00', steps: 8200 });

  // Stale edit to bedtime (older than 23:05) must NOT overwrite newer bedtime
  const r3 = repo.patchEntryFields('2026-12-07', { bedtime: '22:00' }, '2026-12-07T22:10:00.000Z');
  assert.equal(r3.changed, false);
  assert.equal(repo.getEntry('2026-12-07').data.bedtime, '23:00');

  // Newer edit to bedtime DOES overwrite
  const r4 = repo.patchEntryFields('2026-12-07', { bedtime: '23:15' }, '2026-12-07T23:20:00.000Z');
  assert.equal(r4.changed, true);
  assert.equal(repo.getEntry('2026-12-07').data.bedtime, '23:15');

  db.close();
});

test('deleteEntrySleepFields preserves archived fields and tombstones empty rows', () => {
  const db = openDatabase(':memory:');
  const repo = createRepository(db);

  // Entry with both sleep and archived fields
  repo.patchEntryFields('2026-12-07', { wake: '07:00', steps: 9000, sport: 'Gym' }, '2026-12-07T08:00:00.000Z');
  const del1 = repo.deleteEntrySleepFields('2026-12-07', '2026-12-07T09:00:00.000Z');
  assert.equal(del1.changed, true);
  assert.equal(del1.entry.deletedAt, null);
  assert.deepEqual(del1.entry.data, { steps: 9000, sport: 'Gym' });

  // Entry with ONLY sleep fields gets soft-deleted tombstone
  repo.patchEntryFields('2026-12-08', { wake: '07:30', outOfBed: '07:35' }, '2026-12-08T08:00:00.000Z');
  const del2 = repo.deleteEntrySleepFields('2026-12-08', '2026-12-08T09:00:00.000Z');
  assert.equal(del2.changed, true);
  assert.ok(del2.entry.deletedAt);
  assert.deepEqual(del2.entry.data, {});

  // Active list hides tombstone, but sinceRev includes it so syncing clients learn about deletion
  const activeKeys = repo.listEntries({ includeDeleted: false }).map((e) => e.dateKey);
  assert.deepEqual(activeKeys, ['2026-12-07']);
  const deltaKeys = repo.listEntries({ sinceRev: 0 }).map((e) => e.dateKey);
  assert.deepEqual(deltaKeys, ['2026-12-07', '2026-12-08']);

  db.close();
});

test('migrateFromJsonIfNeeded migrates legacy data.json once, preserving archived fields and creating backup', () => {
  const dir = tempDir();
  try {
    const legacyFile = path.join(dir, 'data.json');
    const backupDir = path.join(dir, 'backups');
    const dbFile = path.join(dir, 'lifestyle.db');

    const legacyDoc = {
      version: 1,
      updatedAt: '2026-12-01T12:00:00.000Z',
      settings: {
        profile: { name: 'Alex' },
        objectives: { sleepNeed: 7.5, steps: { ideal: 10000, goal: 7000, critical: 2000 } },
        habits: [{ id: 'h1', name: 'Read' }],
      },
      entries: {
        '2026-11-30': { wake: '07:15', bedtime: '23:00', steps: 5400, workHours: 8 },
      },
    };
    fs.writeFileSync(legacyFile, JSON.stringify(legacyDoc, null, 2));

    const db = openDatabase(dbFile);
    const repo = createRepository(db);

    const first = migrateFromJsonIfNeeded(repo, { legacyDataFile: legacyFile, backupDir });
    assert.equal(first.migrated, true);
    assert.equal(first.importedEntries, 1);
    assert.ok(fs.existsSync(path.join(backupDir, 'data-pre-sqlite-migration.json')));

    const doc = repo.getFullDocument();
    assert.equal(doc.entries['2026-11-30'].steps, 5400);
    assert.equal(doc.entries['2026-11-30'].wake, '07:15');
    assert.equal(doc.settings.profile.name, 'Alex');
    assert.equal(doc.settings.objectives.sleepNeed, 7.5);
    assert.deepEqual(doc.settings.habits, [{ id: 'h1', name: 'Read' }]);

    // Second run is a no-op
    const second = migrateFromJsonIfNeeded(repo, { legacyDataFile: legacyFile, backupDir });
    assert.equal(second.migrated, false);

    // Daily backup creates and prunes properly
    const b1 = backupOncePerDay(repo, { backupDir, keepBackups: 2, now: new Date('2026-12-01T10:00:00Z') });
    assert.ok(b1 && fs.existsSync(b1));
    backupOncePerDay(repo, { backupDir, keepBackups: 2, now: new Date('2026-12-02T10:00:00Z') });
    backupOncePerDay(repo, { backupDir, keepBackups: 2, now: new Date('2026-12-03T10:00:00Z') });
    const dailyFiles = fs.readdirSync(backupDir).filter((f) => /^data-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
    assert.deepEqual(dailyFiles, ['data-2026-12-02.json', 'data-2026-12-03.json']);

    db.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
