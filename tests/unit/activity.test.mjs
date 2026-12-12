import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../../public/shared/stats.js';
import * as Act from '../../public/shared/activity.js';

const settings = S.mergeSettings({});

test('activityObjectives normalizes daily, optional stretch, weekly volume, active days, and distance config', () => {
  const def = Act.activityObjectives(settings);
  assert.deepEqual(def, {
    dailyGoal: 7000,
    stretchGoal: 10000,
    weeklySteps: 49000,
    activeDaysPerWeek: 5,
    showDistance: true,
    distanceUnit: 'km',
    strideCm: 76,
  });

  // Stretch disabled when set to 0 or <= dailyGoal
  const noStretch = Act.activityObjectives({
    objectives: { steps: { goal: 8000, ideal: 0, distanceUnit: 'mi', showDistance: false } },
  });
  assert.equal(noStretch.dailyGoal, 8000);
  assert.equal(noStretch.stretchGoal, null);
  assert.equal(noStretch.distanceUnit, 'mi');
  assert.equal(noStretch.showDistance, false);
});

test('hasActivityData, activityLogKeys, and mergeActivityLog manage steps while preserving sleep and archived fields', () => {
  assert.equal(Act.hasActivityData({ steps: 0 }), true);
  assert.equal(Act.hasActivityData({ steps: 8500 }), true);
  assert.equal(Act.hasActivityData({ wake: '07:00' }), false);
  assert.equal(Act.hasActivityData({ steps: null }), false);

  const entries = {
    '2026-01-01': { wake: '07:00', bedtime: '23:00', sport: 'Run', steps: 5000 },
    '2026-01-02': { steps: 0 },
    '2026-01-03': { wake: '07:00' },
  };
  assert.deepEqual(Act.activityLogKeys(entries), ['2026-01-01', '2026-01-02']);

  assert.deepEqual(Act.mergeActivityLog(entries, '2026-01-01', { steps: 9200 }), {
    wake: '07:00',
    bedtime: '23:00',
    sport: 'Run',
    steps: 9200,
  });
  assert.deepEqual(Act.mergeActivityLog(entries, '2026-01-01', { steps: null }), {
    wake: '07:00',
    bedtime: '23:00',
    sport: 'Run',
  });
  assert.equal(Act.mergeActivityLog(entries, '2026-01-02', { steps: null }), null);
});

test('stepIntensityLevel and stepStatus use a positive 5-level ramp without critical failures', () => {
  const obj = Act.activityObjectives(settings); // goal 7000, stretch 10000
  assert.equal(Act.stepIntensityLevel(null, obj), null);
  assert.equal(Act.stepStatus(1000, obj), 'quiet'); // < 25% of 7000
  assert.equal(Act.stepStatus(2500, obj), 'moving'); // 25%..59%
  assert.equal(Act.stepStatus(5000, obj), 'active'); // 60%..99%
  assert.equal(Act.stepStatus(7000, obj), 'goal'); // >= 7000
  assert.equal(Act.stepStatus(10500, obj), 'stretch'); // >= 10000
  assert.deepEqual(Act.STEP_STATUS_LABELS, {
    quiet: 'Sedentary',
    moving: 'Light',
    active: 'Moderate',
    goal: 'Goal',
    stretch: 'Peak',
  });
});

test('formatCompactSteps and formatDistance format values cleanly', () => {
  assert.equal(Act.formatCompactSteps(850), '850');
  assert.equal(Act.formatCompactSteps(7000), '7k');
  assert.equal(Act.formatCompactSteps(8420), '8.4k');
  assert.equal(Act.formatCompactSteps(49000), '49k');

  const kmObj = Act.activityObjectives(settings);
  assert.equal(Act.formatDistance(10000, kmObj), '7.6 km');
  const miObj = Act.activityObjectives({ objectives: { steps: { distanceUnit: 'mi', strideCm: 76 } } });
  assert.equal(Act.formatDistance(10000, miObj), '4.7 mi');
});

test('weekSummary computes Mon–Sun strip, weekly pace, active days, and weekly goal status', () => {
  // 2026-01-05 is Monday, 2026-01-07 is Wednesday (daysElapsed = 3)
  const entries = {
    '2026-01-05': { steps: 10500 }, // Mon (stretch)
    '2026-01-06': { steps: 3000 }, // Tue (rest/light)
    '2026-01-07': { steps: 9500 }, // Wed (goal)
    '2026-01-08': { steps: 12000 }, // Thu (future relative to Wed, must be excluded)
  };
  const w = Act.weekSummary(entries, '2026-01-05', settings, '2026-01-07');
  assert.equal(w.weekStart, '2026-01-05');
  assert.equal(w.weekEnd, '2026-01-11');
  assert.equal(w.isCurrentWeek, true);
  assert.equal(w.daysElapsed, 3);
  assert.equal(w.totalSteps, 23000);
  assert.equal(w.loggedDays, 3);
  assert.equal(w.activeDays, 2);
  assert.equal(w.stretchDays, 1);
  assert.equal(w.expectedByNow, 21000); // 49000 / 7 * 3
  assert.equal(w.paceDelta, 2000); // ahead of pace even with a low Tuesday
  assert.equal(w.days[3].isFuture, true);
  assert.equal(w.days[3].steps, null);
});

test('weeklyStreak counts consecutive successful weeks and survives rest days and an in-progress current week', () => {
  const entries = {};
  // Week 1 (2026-01-05..11): 5 active days of 7000 (35k total, activeDaysGoalMet = true!)
  for (const k of S.dateRange('2026-01-05', '2026-01-09')) entries[k] = { steps: 7000 };
  // Sat/Sun rest days (0 or unlogged) -> still counts as a successful week!

  // Week 2 (2026-01-12..18): 4 huge days = 52k total (weeklyGoalMet = true, even with 3 rest days!)
  for (const k of S.dateRange('2026-01-12', '2026-01-15')) entries[k] = { steps: 13000 };

  // Week 3 (2026-01-19..25): in progress on Tuesday 2026-01-20 with 1 day logged
  entries['2026-01-19'] = { steps: 8000 };

  const st = Act.weeklyStreak(entries, settings, '2026-01-20');
  assert.deepEqual(st, { current: 2, best: 2, totalGoalWeeks: 2 });
});

test('monthCalendarData builds Monday-first grid and monthly aggregates', () => {
  // January 2026 starts on Thursday (leadingBlanks = 3)
  const entries = {
    '2026-01-01': { steps: 10000 },
    '2026-01-02': { steps: 7500 },
    '2026-01-15': { steps: 4000 },
  };
  const cal = Act.monthCalendarData(entries, 2026, 0, settings, '2026-01-20');
  assert.equal(cal.daysInMonth, 31);
  assert.equal(cal.cells.filter((c) => !c.blank).length, 31);
  assert.equal(cal.cells.length % 7, 0);
  assert.equal(cal.cells[0].blank, true);
  assert.equal(cal.cells[3].day, 1);
  assert.equal(cal.cells[3].steps, 10000);
  assert.equal(cal.totalSteps, 21500);
  assert.equal(cal.activeDays, 2);
  assert.equal(cal.stretchDays, 1);
  assert.deepEqual(cal.bestDay, { key: '2026-01-01', steps: 10000 });
});

test('activityRecords and activityInsights stay scoped as of today', () => {
  const entries = {};
  for (const k of S.dateRange('2026-01-05', '2026-01-11')) entries[k] = { steps: 5000 };
  for (const k of S.dateRange('2026-01-12', '2026-01-18')) entries[k] = { steps: 8500 };
  entries['2026-01-15'] = { steps: 14000 };
  // Future day after viewing date
  entries['2026-01-25'] = { steps: 25000 };

  const rec = Act.activityRecords(entries, settings, '2026-01-18');
  assert.deepEqual(rec.bestDay, { key: '2026-01-15', steps: 14000 });
  assert.equal(rec.bestWeek.weekStart, '2026-01-12');
  assert.equal(rec.bestWeek.totalSteps, 6 * 8500 + 14000);

  const ins = Act.activityInsights(entries, settings, '2026-01-18');
  assert.ok(ins.some((i) => i.good && i.text.includes('Daily average is up')));
});

test('activityRecords and weeklyStreak respect optional [start, end] period bounds', () => {
  const entries = {};
  // Older week (2025-12-29..2026-01-04): huge week that should be excluded when scoped to 2026-01-05..18
  for (const k of S.dateRange('2025-12-29', '2026-01-04')) entries[k] = { steps: 15000 };
  // Week 1 in range (2026-01-05..11): 5 active days of 7000
  for (const k of S.dateRange('2026-01-05', '2026-01-09')) entries[k] = { steps: 7000 };
  // Week 2 in range (2026-01-12..18): 6 days of 8000, peak day 11000
  for (const k of S.dateRange('2026-01-12', '2026-01-17')) entries[k] = { steps: 8000 };
  entries['2026-01-15'] = { steps: 11000 };

  const allRec = Act.activityRecords(entries, settings, '2026-01-18');
  assert.equal(allRec.bestDay.steps, 15000);
  assert.equal(allRec.bestWeek.weekStart, '2025-12-29');

  const scopedRec = Act.activityRecords(entries, settings, '2026-01-18', { start: '2026-01-05', end: '2026-01-18' });
  assert.deepEqual(scopedRec.bestDay, { key: '2026-01-15', steps: 11000 });
  assert.equal(scopedRec.bestWeek.weekStart, '2026-01-12');
  assert.equal(scopedRec.bestWeek.totalSteps, 5 * 8000 + 11000);
  assert.equal(scopedRec.totalLoggedDays, 11);
  assert.equal(scopedRec.totalActiveDays, 11);
  assert.equal(scopedRec.totalSteps, 5 * 7000 + 5 * 8000 + 11000);

  const allStreak = Act.weeklyStreak(entries, settings, '2026-01-18');
  assert.deepEqual(allStreak, { current: 3, best: 3, totalGoalWeeks: 3 });

  const scopedStreak = Act.weeklyStreak(entries, settings, '2026-01-18', { start: '2026-01-05', end: '2026-01-18' });
  assert.deepEqual(scopedStreak, { current: 2, best: 2, totalGoalWeeks: 2 });
});
