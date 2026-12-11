import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../public/shared/stats.js';
import * as Act from '../public/shared/activity.js';

const settings = S.mergeSettings({});

test('hasActivityData and activityLogKeys detect numeric steps including 0 and ignore sleep-only entries', () => {
  assert.equal(Act.hasActivityData({ steps: 0 }), true);
  assert.equal(Act.hasActivityData({ steps: 8500 }), true);
  assert.equal(Act.hasActivityData({ wake: '07:00', bedtime: '23:00' }), false);
  assert.equal(Act.hasActivityData({ steps: null }), false);
  assert.equal(Act.hasActivityData({ steps: '' }), false);
  assert.equal(Act.hasActivityData(undefined), false);

  const entries = {
    '2026-01-03': { steps: 9200 },
    '2026-01-01': { wake: '07:00' },
    '2026-01-02': { wake: '07:00', steps: 0 },
  };
  assert.deepEqual(Act.activityLogKeys(entries), ['2026-01-02', '2026-01-03']);
});

test('mergeActivityLog updates or clears steps while preserving sleep and archived fields', () => {
  const entries = {
    '2026-01-01': { wake: '07:00', bedtime: '23:00', sport: 'Run', steps: 5000 },
    '2026-01-02': { steps: 6000 },
  };

  assert.deepEqual(Act.mergeActivityLog(entries, '2026-01-01', { steps: 8450 }), {
    wake: '07:00',
    bedtime: '23:00',
    sport: 'Run',
    steps: 8450,
  });

  // Clearing steps preserves sleep and archived fields
  assert.deepEqual(Act.mergeActivityLog(entries, '2026-01-01', { steps: null }), {
    wake: '07:00',
    bedtime: '23:00',
    sport: 'Run',
  });

  // Clearing steps on a steps-only day returns null
  assert.equal(Act.mergeActivityLog(entries, '2026-01-02', { steps: null }), null);

  // Creating a new entry on an unlogged date
  assert.deepEqual(Act.mergeActivityLog(entries, '2026-01-03', { steps: 10000 }), { steps: 10000 });
});

test('activityDayScore scores daily steps against ideal / goal / critical tiers', () => {
  const entries = {
    '2026-01-01': { steps: 10000 },
    '2026-01-02': { steps: 7000 },
    '2026-01-03': { steps: 4500 },
    '2026-01-04': { steps: 1500 },
    '2026-01-05': { wake: '07:00' },
  };
  assert.equal(Act.activityDayScore(entries, '2026-01-01', settings).score, 100);
  assert.equal(Act.activityDayScore(entries, '2026-01-02', settings).score, 75);
  assert.equal(Act.activityDayScore(entries, '2026-01-03', settings).score, 38);
  assert.equal(Act.activityDayScore(entries, '2026-01-04', settings).score, 0);
  assert.equal(Act.activityDayScore(entries, '2026-01-05', settings).score, null);
  assert.equal(Act.activityDayScore(entries, '2026-01-06', settings), null);
});

test('activityPeriodSummary and activityWeeklySummaries aggregate steps and goal hit counts', () => {
  const entries = {
    '2026-01-05': { steps: 11000 }, // Mon (ideal)
    '2026-01-06': { steps: 7500 },  // Tue (goal)
    '2026-01-07': { steps: 4000 },  // Wed (warning)
    '2026-01-08': { wake: '07:00' }, // Thu (sleep only)
  };
  const keys = S.dateRange('2026-01-05', '2026-01-08');
  const sum = Act.activityPeriodSummary(entries, keys, settings);
  assert.equal(sum.days, 4);
  assert.equal(sum.logged, 3);
  assert.equal(sum.steps, 7500);
  assert.equal(sum.totalSteps, 22500);
  assert.equal(sum.bestSteps, 11000);
  assert.equal(sum.bestStepsKey, '2026-01-05');
  assert.equal(sum.goalDays, 2);
  assert.equal(sum.idealDays, 1);

  const weeks = Act.activityWeeklySummaries(entries, settings, '2026-01-05', '2026-01-08');
  assert.equal(weeks.length, 1);
  assert.equal(weeks[0].week, '2026-01-05');
  assert.equal(weeks[0].totalSteps, 22500);
});

test('recentStepsTrend computes 14-day steps average and up/down/flat direction', () => {
  const today = '2026-01-20';
  assert.deepEqual(Act.recentStepsTrend({}, today), {
    average: null, previous: null, delta: null, direction: null, lastKey: null, lastSteps: null, count: 0,
  });

  const oneDay = Act.recentStepsTrend({ '2026-01-20': { steps: 8000 } }, today);
  assert.equal(oneDay.average, 8000);
  assert.equal(oneDay.direction, null);

  const base = { '2026-01-06': { steps: 20000 } }; // outside 14-day window
  for (const k of S.dateRange('2026-01-07', '2026-01-19')) base[k] = { steps: 7000 };

  const up = Act.recentStepsTrend({ ...base, '2026-01-20': { steps: 10000 } }, today);
  assert.equal(up.count, 14);
  assert.equal(up.direction, 'up');
  assert.equal(up.lastKey, '2026-01-20');

  const down = Act.recentStepsTrend({ ...base, '2026-01-20': { steps: 3000 } }, today);
  assert.equal(down.direction, 'down');

  const flat = Act.recentStepsTrend({ ...base, '2026-01-20': { steps: 7200 } }, today);
  assert.equal(flat.direction, 'flat');
});

test('buildActivityContext and activityInsights isolate stats strictly as of a past date', () => {
  const entries = {
    '2026-01-01': { steps: 8000 },
    '2026-01-02': { steps: 10500 },
    '2026-01-03': { steps: 11000 },
    // Future dates after 2026-01-03
    '2026-01-04': { steps: 1000 },
    '2026-01-05': { steps: 1000 },
  };

  const ctx = Act.buildActivityContext(entries, settings, '2026-01-03');
  assert.equal(ctx.loggedDays, 3);
  assert.equal(ctx.lastLogged, '2026-01-03');
  assert.deepEqual(ctx.streaks.goal, { current: 3, best: 3 });
  assert.deepEqual(ctx.streaks.ideal, { current: 2, best: 2 });
  assert.deepEqual(ctx.streaks.logging, { current: 3, best: 3 });
  assert.equal(ctx.bestSteps, 11000);
  assert.equal(ctx.bestStepsKey, '2026-01-03');

  const scoped = S.entriesUpTo(entries, '2026-01-03');
  assert.deepEqual(Act.activityInsights(entries, settings, '2026-01-03'), Act.activityInsights(scoped, settings, '2026-01-03'));
  assert.deepEqual(Act.activityWeeklyFocus(entries, settings, '2026-01-03'), Act.activityWeeklyFocus(scoped, settings, '2026-01-03'));
});

test('activityInsights compares week-over-week steps changes', () => {
  const entries = {};
  for (const k of S.dateRange('2026-01-01', '2026-01-07')) entries[k] = { steps: 5000 };
  for (const k of S.dateRange('2026-01-08', '2026-01-14')) entries[k] = { steps: 8000 };

  const ins = Act.activityInsights(entries, settings, '2026-01-14');
  assert.ok(ins.some((i) => i.good && i.text.includes('Steps are up 60% vs last week')));
});
