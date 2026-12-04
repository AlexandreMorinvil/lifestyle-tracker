import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../public/js/stats.js';
import * as M from '../public/js/motivation.js';

const settings = S.mergeSettings({});

test('night sleep spans bedtime of day D to wake-up of D+1 (after-midnight bedtimes)', () => {
  const entries = { '2025-12-07': { bedtime: '01:30' }, '2025-12-08': { wake: '08:30', bedtime: '23:45' }, '2025-12-09': { wake: '07:15' } };
  assert.equal(S.nightSleepHours(entries, '2025-12-07'), 7);
  assert.equal(S.nightSleepHours(entries, '2025-12-08'), 7.5);
  assert.equal(S.nightSleepHours(entries, '2025-12-09'), null);
  assert.equal(S.dayMetrics(entries, '2025-12-08').sleepHours, 7);
});

test('tier scoring handles higher- and lower-is-better metrics', () => {
  const sleep = S.tiers(settings.objectives, 'sleepHours');
  assert.equal(S.tierScore(8, sleep), 100);
  assert.equal(S.tierScore(7, sleep), 75);
  assert.equal(S.tierScore(5.5, sleep), 37.5);
  assert.equal(S.tierScore(3, sleep), 0);
  const bed = S.tiers(settings.objectives, 'bedtime');
  assert.equal(S.tierStatus(S.bedtimeMinutes('22:15'), bed), 'ideal');
  assert.equal(S.tierStatus(S.bedtimeMinutes('00:30'), bed), 'warning');
  assert.equal(S.tierStatus(S.bedtimeMinutes('02:00'), bed), 'critical');
});

test('sleep debt pays off with surplus but is never banked above zero', () => {
  const entries = {
    '2026-01-01': { bedtime: '02:00' }, '2026-01-02': { wake: '07:00', bedtime: '22:00' },
    '2026-01-03': { wake: '08:00', bedtime: '22:00' }, '2026-01-04': { wake: '08:00' },
  };
  const debt = S.sleepDebtSeries(entries, S.dateRange('2026-01-01', '2026-01-04'), 7).map((d) => d.debt);
  assert.deepEqual(debt, [-2, 0, 0, 0]);
});

test('current streak survives an unlogged today but breaks on a gap', () => {
  const keys = S.dateRange('2026-01-01', '2026-01-06');
  const done = new Set(['2026-01-01', '2026-01-03', '2026-01-04', '2026-01-05']);
  const r = S.streak(keys, (k) => done.has(k) || null, '2026-01-06');
  assert.deepEqual(r, { current: 3, best: 3 });
});

test('levels get progressively more expensive', () => {
  assert.equal(S.levelFromXp(0).level, 1);
  assert.equal(S.levelFromXp(149).level, 1);
  assert.equal(S.levelFromXp(150).level, 2);
  assert.equal(S.levelFromXp(450).level, 3);
});

test('achievements unlock from logged data', () => {
  const entries = {};
  for (const k of S.dateRange('2026-01-01', '2026-01-07')) entries[k] = { steps: 8000, screenInBedMin: 0 };
  const ctx = M.buildContext(entries, settings, '2026-01-07');
  const ids = M.evaluateAchievements(ctx).filter((a) => a.unlocked).map((a) => a.id);
  assert.ok(ids.includes('log-7'));
  assert.ok(ids.includes('steps-goal-7'));
  assert.ok(ids.includes('no-screen-7'));
  assert.ok(!ids.includes('log-30'));
});
