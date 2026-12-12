import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase } from '../../src/server/storage/db.js';
import { createRepository } from '../../src/server/storage/repository.js';
import { migrateFromJsonIfNeeded, migrateFromLegacyDbIfNeeded } from '../../src/server/storage/migrate.js';
import { createApp } from '../../src/server/index.js';
import { backupOncePerDay } from '../../src/server/storage/backup.js';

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
    const dailyFiles = fs
      .readdirSync(backupDir)
      .filter((f) => /^data-\d{4}-\d{2}-\d{2}\.json$/.test(f))
      .sort();
    assert.deepEqual(dailyFiles, ['data-2026-12-02.json', 'data-2026-12-03.json']);

    db.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('migrateFromLegacyDbIfNeeded copies legacy habits.db into empty lifestyle.db once', () => {
  const dir = tempDir();
  try {
    const legacyDbFile = path.join(dir, 'habits.db');
    const dbFile = path.join(dir, 'lifestyle.db');

    // Populate legacy habits.db with 2 days of sleep data, settings, and an applied mutation
    const legacyDb = openDatabase(legacyDbFile);
    const legacyRepo = createRepository(legacyDb);
    legacyRepo.patchEntryFields('2026-12-08', { bedtime: '23:00', wake: '07:10' }, '2026-12-08T07:15:00.000Z');
    legacyRepo.patchEntryFields(
      '2026-12-09',
      { bedtime: '22:45', wake: '06:55', screenInBedMin: 0 },
      '2026-12-09T07:00:00.000Z',
    );
    legacyRepo.patchSettings({ profile: { name: 'Alex' } }, '2026-12-08T08:00:00.000Z');
    legacyRepo.recordMutation('mut-legacy-1', 'phone-1', '2026-12-09T07:00:00.000Z');
    const expectedRev = legacyRepo.getCurrentRev();
    legacyDb.close();

    // Simulate an empty lifestyle.db already created by an earlier boot after the rename
    const preBootDb = openDatabase(dbFile);
    preBootDb.close();

    // Booting createApp should automatically migrate habits.db -> lifestyle.db
    const app = createApp({ dataDir: dir, heartbeatMs: 60_000 });
    try {
      assert.equal(app.legacyDbMigration.migrated, true);
      assert.equal(app.legacyDbMigration.mode, 'copy');
      assert.equal(app.legacyDbMigration.importedEntries, 2);
      assert.equal(app.repo.getCurrentRev(), expectedRev);
      assert.equal(app.repo.hasMutation('mut-legacy-1'), true);

      const doc = app.repo.getFullDocument();
      assert.deepEqual(Object.keys(doc.entries).sort(), ['2026-12-08', '2026-12-09']);
      assert.equal(doc.entries['2026-12-08'].wake, '07:10');
      assert.equal(doc.entries['2026-12-09'].bedtime, '22:45');
      assert.equal(doc.settings.profile.name, 'Alex');

      // Re-running migration is a no-op
      const again = migrateFromLegacyDbIfNeeded(app.repo, { legacyDbFile, dbFile });
      assert.equal(again.migrated, false);
      assert.equal(again.reason, 'already-migrated');
    } finally {
      app.db.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('migrateFromLegacyDbIfNeeded merges legacy habits.db non-destructively when lifestyle.db already has revisions', () => {
  const dir = tempDir();
  try {
    const legacyDbFile = path.join(dir, 'habits.db');
    const dbFile = path.join(dir, 'lifestyle.db');

    // Legacy habits.db has 2 recorded days + older wake time on 2026-12-09
    const legacyDb = openDatabase(legacyDbFile);
    const legacyRepo = createRepository(legacyDb);
    legacyRepo.patchEntryFields('2026-12-08', { bedtime: '23:10', wake: '07:05' }, '2026-12-08T07:10:00.000Z');
    legacyRepo.patchEntryFields('2026-12-09', { bedtime: '22:50', wake: '07:00' }, '2026-12-09T07:05:00.000Z');
    legacyRepo.patchSettings({ profile: { name: 'Alex' } }, '2026-12-08T08:00:00.000Z');
    legacyDb.close();

    // Target lifestyle.db already received a newer edit to 2026-12-09 wake + a brand new 2026-12-10 entry
    const targetDb = openDatabase(dbFile);
    const targetRepo = createRepository(targetDb);
    targetRepo.patchEntryFields('2026-12-09', { wake: '06:45' }, '2026-12-09T09:00:00.000Z');
    targetRepo.patchEntryFields('2026-12-10', { wake: '07:20' }, '2026-12-10T07:25:00.000Z');
    const revBefore = targetRepo.getCurrentRev();

    const res = migrateFromLegacyDbIfNeeded(targetRepo, { legacyDbFile, dbFile });
    assert.equal(res.migrated, true);
    assert.equal(res.mode, 'merge');
    assert.ok(targetRepo.getCurrentRev() > revBefore, 'merge should bump rev so clients pull recovered rows');

    const doc = targetRepo.getFullDocument();
    assert.deepEqual(Object.keys(doc.entries).sort(), ['2026-12-08', '2026-12-09', '2026-12-10']);
    assert.equal(doc.entries['2026-12-08'].bedtime, '23:10');
    assert.equal(doc.entries['2026-12-09'].bedtime, '22:50'); // recovered from habits.db
    assert.equal(doc.entries['2026-12-09'].wake, '06:45'); // newer lifestyle.db value preserved
    assert.equal(doc.entries['2026-12-10'].wake, '07:20'); // new entry preserved
    assert.equal(doc.settings.profile.name, 'Alex');

    targetDb.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
