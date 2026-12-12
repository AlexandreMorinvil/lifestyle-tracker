import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DEMO_DEFAULTS, generateDemoDocument, mulberry32 } from '../../scripts/seed-demo.mjs';
import { isValidDateKey } from '../../src/server/storage/repository.js';
import * as S from '../../public/shared/stats.js';

const FIXTURE = path.resolve(import.meta.dirname, '..', 'fixtures', 'demo.json');
const ALLOWED_FIELDS = new Set([...S.SLEEP_FIELDS, 'steps']);

test('mulberry32 gives the same sequence for the same seed', () => {
  const a = mulberry32(7);
  const b = mulberry32(7);
  const c = mulberry32(8);
  const seqA = [a(), a(), a()];
  assert.deepEqual(seqA, [b(), b(), b()]);
  assert.notDeepEqual(seqA, [c(), c(), c()]);
  assert.ok(seqA.every((n) => n >= 0 && n < 1));
});

test('the demo document is deterministic and matches tests/fixtures/demo.json', () => {
  const doc = generateDemoDocument();
  assert.deepEqual(generateDemoDocument(), doc);
  const fixture = JSON.parse(fs.readFileSync(FIXTURE, 'utf8'));
  assert.deepEqual(fixture, doc, 'regenerate it with: node scripts/seed-demo.mjs --out tests/fixtures/demo.json');
  assert.notDeepEqual(generateDemoDocument({ seed: 1 }), doc);
});

test('the demo document is fictional, well-formed and ends the night before the reference date', () => {
  const doc = generateDemoDocument();
  assert.deepEqual(doc.settings, { profile: { name: 'Alex' } });

  const keys = Object.keys(doc.entries);
  assert.ok(keys.every(isValidDateKey));
  assert.deepEqual(keys, [...keys].sort());
  assert.equal(keys.at(-1), '2026-06-29');
  assert.equal(doc.entries['2026-06-29'].bedtime, undefined, 'last night is left for the tests to log');
  assert.ok(keys.length > 110 && keys.length <= DEMO_DEFAULTS.days + 1, `${keys.length} days`);

  for (const [key, entry] of Object.entries(doc.entries)) {
    for (const field of Object.keys(entry)) assert.ok(ALLOWED_FIELDS.has(field), `${key}: unexpected ${field}`);
    for (const t of ['bedtime', 'wake', 'outOfBed']) {
      if (entry[t] != null) assert.ok(S.toMinutes(entry[t]) != null, `${key}.${t} = ${entry[t]}`);
    }
    if (entry.steps != null) assert.ok(Number.isInteger(entry.steps) && entry.steps > 0);
  }

  // Realistic averages, so the dashboards look like real use.
  const settings = S.mergeSettings(doc.settings);
  const scores = keys.map((k) => S.dayScore(doc.entries, k, settings)?.score).filter((s) => s != null);
  const avgScore = scores.reduce((a, b) => a + b, 0) / scores.length;
  assert.ok(avgScore > 50 && avgScore < 95, `average score ${avgScore}`);
  const sleep = keys.map((k) => S.nightSleepHours(doc.entries, k)).filter((h) => h != null);
  const avgSleep = sleep.reduce((a, b) => a + b, 0) / sleep.length;
  assert.ok(avgSleep > 6.5 && avgSleep < 8.5, `average sleep ${avgSleep}`);
});
