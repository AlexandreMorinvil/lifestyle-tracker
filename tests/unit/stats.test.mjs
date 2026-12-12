import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../../public/shared/stats.js';
import * as I from '../../public/shared/insights.js';

const settings = S.mergeSettings({});

test('night sleep spans bedtime of day D to wake-up of D+1 (after-midnight bedtimes)', () => {
  const entries = {
    '2025-12-07': { bedtime: '01:30' },
    '2025-12-08': { wake: '08:30', bedtime: '23:45' },
    '2025-12-09': { wake: '07:15' },
  };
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

test('score weights cover only sleep metrics and sum to 100', () => {
  assert.deepEqual(Object.keys(S.SCORE_WEIGHTS).sort(), ['bedtime', 'outOfBed', 'screenInBed', 'sleepHours', 'wake']);
  assert.equal(
    Object.values(S.SCORE_WEIGHTS).reduce((a, b) => a + b, 0),
    100,
  );
});

test('day score ignores archived non-sleep fields', () => {
  const entries = {
    '2026-01-01': { bedtime: '21:30' },
    '2026-01-02': { wake: '05:30', outOfBed: '05:31', bedtime: '22:30', screenInBedMin: 0, steps: 100, sport: 'Gym' },
  };
  assert.equal(S.dayScore(entries, '2026-01-02', settings).score, 100);
  assert.equal(S.dayScore({ '2026-01-03': { steps: 9000 } }, '2026-01-03', settings).score, null);
});

test('only sleep fields count as logged data', () => {
  assert.equal(S.hasSleepData({ steps: 8000, sport: 'Run' }), false);
  assert.equal(S.hasSleepData({ wake: '07:00' }), true);
  assert.equal(S.hasSleepData({ disrupted: false }), true);
  assert.equal(S.hasSleepData(undefined), false);
});

test('merged settings expose active sleep and activity objectives while excluding archived ones', () => {
  const merged = S.mergeSettings({
    objectives: { steps: { ideal: 12000 }, phone: { ideal: 90 }, sleepHours: { ideal: 9 } },
    habits: [{ id: 'x' }],
  });
  assert.equal(merged.objectives.steps.ideal, 12000);
  assert.equal(merged.objectives.steps.goal, 7000);
  assert.equal(merged.objectives.steps.weeklySteps, 49000);
  assert.equal(merged.objectives.phone, undefined);
  assert.equal(merged.habits, undefined);
  assert.deepEqual(merged.objectives.sleepHours, { ideal: 9, goal: 7, critical: 4 });
});

test('sleep debt pays off with surplus but is never banked above zero', () => {
  const entries = {
    '2026-01-01': { bedtime: '02:00' },
    '2026-01-02': { wake: '07:00', bedtime: '22:00' },
    '2026-01-03': { wake: '08:00', bedtime: '22:00' },
    '2026-01-04': { wake: '08:00' },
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

test('dashboard context computes sleep streaks', () => {
  const entries = {};
  for (const k of S.dateRange('2026-01-01', '2026-01-07'))
    entries[k] = { wake: '06:30', bedtime: '22:30', screenInBedMin: 0 };
  const ctx = I.buildContext(entries, settings, '2026-01-07');
  assert.equal(ctx.loggedDays, 7);
  assert.equal(ctx.streaks.logging.current, 7);
  assert.equal(ctx.streaks.bedtime.current, 7);
  assert.equal(ctx.streaks.noScreen.current, 7);
  assert.equal(ctx.streaks.sleep.current, 6); // 6 complete nights between the 7 days
});

test('14-day period summary aligns with the same 14 nights as sleep debt anchored to today', () => {
  const today = '2026-01-20';
  const entries = {
    // Outside the 14-day window (night of Jan 5 -> morning of Jan 6)
    '2026-01-05': { bedtime: '23:00' },
    '2026-01-06': { wake: '10:00', bedtime: '23:00' }, // night of Jan 6 -> Jan 7 is the 1st of the 14 nights (8h)
    '2026-01-07': { wake: '07:00' },
    // Last night of the 14-day window (night of Jan 19 -> morning of Jan 20, 6h)
    '2026-01-19': { bedtime: '00:00' },
    '2026-01-20': { wake: '06:00' },
  };
  const recent14 = S.periodSummary(entries, S.dateRange(S.addDays(today, -13), today), settings);
  const recentDebt = S.sleepDebtSeries(entries, S.dateRange(S.addDays(today, -14), S.addDays(today, -1)), 7);
  assert.equal(recent14.sleepHours, S.avg(recentDebt.map((d) => d.hours)));
  assert.equal(recent14.sleepHours, 7); // average of 8h and 6h, excluding Jan 5 -> Jan 6
  assert.equal(recent14.wake, S.toMinutes('06:30')); // average of 07:00 and 06:00, excluding Jan 6
});

test('formatBedtime marks after-midnight bedtimes with ⁺¹', () => {
  assert.equal(S.formatBedtime(S.bedtimeMinutes('23:00')), '23:00');
  assert.equal(S.formatBedtime(S.bedtimeMinutes('00:00')), '00:00⁺¹');
  assert.equal(S.formatBedtime(S.bedtimeMinutes('04:00')), '04:00⁺¹');
  assert.equal(S.formatBedtime(1439.6), '00:00⁺¹');
  assert.equal(S.formatBedtime(null), '—');
});

test('dayScore and nightMetrics span previous night bedtime/screen to current morning wake/outOfBed', () => {
  const entries = {
    '2026-01-01': { bedtime: '22:30', screenInBedMin: 0 },
    '2026-01-02': { wake: '06:30', outOfBed: '06:31', bedtime: '02:00', screenInBedMin: 90 },
    '2026-01-03': { steps: 9000 },
  };
  const m = S.nightMetrics(entries, '2026-01-02');
  assert.equal(m.bedtime, S.bedtimeMinutes('22:30'));
  assert.equal(m.screenInBed, 0);
  assert.equal(m.sleepHours, 8);
  assert.equal(m.wake, S.toMinutes('06:30'));
  assert.equal(m.outOfBed, 1);

  // 8h sleep (100), 22:30 bedtime (100), 0 screen (100), 1m outOfBed (100), 06:30 wake (83.33 -> 15% weight)
  // Ignores 2026-01-02's own bedtime (02:00) and screenInBedMin (90) since those belong to the next night.
  assert.equal(S.dayScore(entries, '2026-01-02', settings).score, 98);
  // Archived-only entry gets null score even though previous day had bedtime/screenInBed.
  assert.equal(S.dayScore(entries, '2026-01-03', settings).score, null);
  // Unlogged day gets null even when previous day exists.
  assert.equal(S.dayScore(entries, '2026-01-04', settings), null);
});

test('disruptedMin subtracts lost sleep minutes from nightSleepHours when disrupted is true', () => {
  const entries = {
    '2026-01-01': { bedtime: '23:00' },
    '2026-01-02': { wake: '07:00', disrupted: true, disruptedMin: 45 },
    '2026-01-03': { bedtime: '23:00' },
    '2026-01-04': { wake: '07:00', disrupted: false, disruptedMin: 45 },
  };
  assert.equal(S.nightSleepHours(entries, '2026-01-01'), 7.25);
  assert.equal(S.nightMetrics(entries, '2026-01-02').sleepHours, 7.25);
  // Ignored when disrupted is false.
  assert.equal(S.nightSleepHours(entries, '2026-01-03'), 8);
});

test('napMinutes reads napMin and falls back to legacy napHours', () => {
  assert.equal(S.napMinutes({ napMin: 25 }), 25);
  assert.equal(S.napMinutes({ napHours: 0.5 }), 30);
  assert.equal(S.napMinutes({ napMin: 20, napHours: 0.5 }), 20);
  assert.equal(S.napMinutes({}), null);
});

test('mergeNightLog writes previous night and current morning without clobbering adjacent data', () => {
  const entries = {
    '2026-01-01': { wake: '07:30', bedtime: '01:00', screenInBedMin: 60, screenNote: 'old', steps: 5000 },
    '2026-01-02': { wake: '08:00', napHours: 0.5, bedtime: '23:00', screenInBedMin: 0, sport: 'Run' },
  };
  const updated = S.mergeNightLog(entries, '2026-01-02', {
    night: { bedtime: '22:45', screenInBedMin: 15 },
    morning: { wake: '06:45', outOfBed: '06:50', disrupted: false, napMin: 0 },
  });
  assert.equal(updated.prevKey, '2026-01-01');
  assert.deepEqual(updated.prevEntry, {
    wake: '07:30',
    steps: 5000,
    bedtime: '22:45',
    screenInBedMin: 15,
  });
  assert.deepEqual(updated.curEntry, {
    bedtime: '23:00',
    screenInBedMin: 0,
    sport: 'Run',
    wake: '06:45',
    outOfBed: '06:50',
    disrupted: false,
    napMin: 0,
  });

  // Clearing a night log removes only prev's night fields and cur's morning fields, returning null when empty.
  const cleared = S.mergeNightLog(
    { '2026-01-01': { bedtime: '23:00' }, '2026-01-02': { wake: '07:00', bedtime: '22:30' } },
    '2026-01-02',
    { night: {}, morning: {} },
  );
  assert.equal(cleared.prevEntry, null);
  assert.deepEqual(cleared.curEntry, { bedtime: '22:30' });

  // Passing `tonight` updates cur's night fields (which become the next day's previous night) while preserving archived fields.
  const withTonight = S.mergeNightLog(entries, '2026-01-02', {
    night: { bedtime: '22:45', screenInBedMin: 0 },
    morning: { wake: '06:45', napMin: 0 },
    tonight: { bedtime: '23:30', screenInBedMin: 30, screenNote: 'Phone' },
  });
  assert.deepEqual(withTonight.curEntry, {
    sport: 'Run',
    wake: '06:45',
    napMin: 0,
    bedtime: '23:30',
    screenInBedMin: 30,
    screenNote: 'Phone',
  });
  const nextDayEntries = { '2026-01-01': withTonight.prevEntry, '2026-01-02': withTonight.curEntry };
  assert.equal(S.nightMetrics(nextDayEntries, '2026-01-03').bedtime, S.bedtimeMinutes('23:30'));
  assert.equal(S.nightMetrics(nextDayEntries, '2026-01-03').screenInBed, 30);
});

test('hasNightLog checks previous night fields and current morning fields only', () => {
  const entries = {
    '2026-01-01': { wake: '07:00', steps: 4000 },
    '2026-01-02': { bedtime: '23:00', sport: 'Gym' },
  };
  assert.equal(S.hasNightLog(entries, '2026-01-02'), false);
  assert.equal(
    S.hasNightLog({ ...entries, '2026-01-01': { ...entries['2026-01-01'], bedtime: '22:30' } }, '2026-01-02'),
    true,
  );
  assert.equal(
    S.hasNightLog({ ...entries, '2026-01-02': { ...entries['2026-01-02'], wake: '06:45' } }, '2026-01-02'),
    true,
  );
});

test('nightLogKeys pairs night fields with the next morning and ignores archived-only entries', () => {
  const entries = {
    '2026-12-06': { steps: 5000, sport: 'Run' },
    '2026-12-07': { bedtime: '04:00', screenInBedMin: 20, screenNote: 'Phone' },
    '2026-12-08': {
      wake: '09:30',
      outOfBed: '10:15',
      disrupted: true,
      disruptedMin: 30,
      napMin: 0,
      sleepNote: 'Nightmare',
    },
    '2026-12-09': { bedtime: '23:15' },
  };
  // Dec 7 night + Dec 8 morning collapse into a single row '2026-12-08';
  // Dec 9 night (with no Dec 10 morning yet) still appears under '2026-12-10'.
  assert.deepEqual(S.nightLogKeys(entries), ['2026-12-08', '2026-12-10']);
});

test('recentScoreTrend computes 14-day score average and up/down/flat direction from the last day', () => {
  const today = '2026-01-20';
  // Empty and single-day windows have no trend direction.
  assert.deepEqual(S.recentScoreTrend({}, settings, today), {
    average: null,
    previous: null,
    delta: null,
    direction: null,
    lastKey: null,
    lastScore: null,
    count: 0,
  });
  const oneDay = S.recentScoreTrend({ '2026-01-20': { wake: '07:00' } }, settings, today);
  assert.equal(oneDay.average, 75);
  assert.equal(oneDay.direction, null);
  assert.equal(oneDay.count, 1);

  // Build 13 prior days inside the 14-day window (Jan 7 .. Jan 19) each scoring 75 (wake 07:00),
  // plus an outlier outside the window (Jan 6 scoring 0) that must be ignored.
  const baseEntries = { '2026-01-06': { wake: '10:00' } };
  for (const k of S.dateRange('2026-01-07', '2026-01-19')) baseEntries[k] = { wake: '07:00' };

  // Improved due to last day (100 vs 75 -> delta = +25/14 ≈ +1.79 >= 0.5 -> 'up').
  const up = S.recentScoreTrend({ ...baseEntries, '2026-01-20': { wake: '05:30' } }, settings, today);
  assert.equal(up.count, 14);
  assert.equal(up.previous, 75);
  assert.equal(up.lastKey, '2026-01-20');
  assert.equal(up.lastScore, 100);
  assert.equal(up.direction, 'up');
  assert.ok(Math.abs(up.average - (13 * 75 + 100) / 14) < 1e-9);

  // Worse due to last day (0 vs 75 -> delta = -75/14 ≈ -5.36 <= -0.5 -> 'down').
  const down = S.recentScoreTrend({ ...baseEntries, '2026-01-20': { wake: '10:00' } }, settings, today);
  assert.equal(down.direction, 'down');
  assert.equal(down.lastScore, 0);
  assert.ok(down.delta < -5);

  // Stable despite last day (78 vs 75 -> delta = +3/14 ≈ +0.21, |delta| < 0.5 -> 'flat').
  const flatUp = S.recentScoreTrend({ ...baseEntries, '2026-01-20': { wake: '06:48' } }, settings, today);
  assert.equal(flatUp.lastScore, 78);
  assert.equal(flatUp.direction, 'flat');

  // Stable despite slight dip (73 vs 75 -> delta = -2/14 ≈ -0.14, |delta| < 0.5 -> 'flat').
  const flatDown = S.recentScoreTrend({ ...baseEntries, '2026-01-20': { wake: '07:06' } }, settings, today);
  assert.equal(flatDown.lastScore, 73);
  assert.equal(flatDown.direction, 'flat');

  // When today is not logged yet, uses the most recent scored day in the 14-day window.
  const unloggedToday = S.recentScoreTrend({ ...baseEntries, '2026-01-19': { wake: '05:30' } }, settings, today);
  assert.equal(unloggedToday.count, 13);
  assert.equal(unloggedToday.lastKey, '2026-01-19');
  assert.equal(unloggedToday.lastScore, 100);
  assert.equal(unloggedToday.direction, 'up');
});

test('homeGreeting returns specific messages for night, morning, before noon, afternoon, and evening', () => {
  assert.equal(I.homeGreeting(1, 'Alex'), "It's late, Alex — time to get some sleep");
  assert.equal(I.homeGreeting(7, 'Alex'), 'Good morning, Alex — rise and shine');
  assert.equal(I.homeGreeting(10, 'Alex'), 'Almost noon, Alex — hope your morning is going well');
  assert.equal(I.homeGreeting(15, 'Alex'), 'Good afternoon, Alex — hope your day is going well');
  assert.equal(I.homeGreeting(19, 'Alex'), 'Good evening, Alex — time to unwind from the day');
  assert.equal(I.homeGreeting(23, 'Alex'), 'Good night, Alex — time to wind down for sleep');

  // Works cleanly without a name.
  assert.equal(I.homeGreeting(22, ''), 'Good night — time to wind down for sleep');
  assert.equal(I.homeGreeting(6), 'Good morning — rise and shine');
});

test('entriesUpTo and insights functions isolate statistics strictly as of a past viewing date', () => {
  const entries = {
    '2026-01-01': { wake: '06:30', bedtime: '22:30', screenInBedMin: 0 },
    '2026-01-02': { wake: '06:30', bedtime: '22:30', screenInBedMin: 0 },
    '2026-01-03': { wake: '06:30', bedtime: '22:30', screenInBedMin: 0 },
    // Future days after 2026-01-03 that must NOT leak into stats viewed as of 2026-01-03
    '2026-01-04': { wake: '06:30', bedtime: '02:00', screenInBedMin: 90 },
    '2026-01-05': { wake: '09:30', bedtime: '02:00', screenInBedMin: 90 },
    '2026-01-06': { wake: '09:30', bedtime: '02:00', screenInBedMin: 90 },
    '2026-01-07': { wake: '09:30', bedtime: '02:00', screenInBedMin: 90 },
  };

  const scoped = S.entriesUpTo(entries, '2026-01-03');
  assert.deepEqual(Object.keys(scoped).sort(), ['2026-01-01', '2026-01-02', '2026-01-03']);

  const ctxAsOf = I.buildContext(entries, settings, '2026-01-03');
  const ctxOnly = I.buildContext(scoped, settings, '2026-01-03');
  assert.equal(ctxAsOf.loggedDays, 3);
  assert.equal(ctxAsOf.lastLogged, '2026-01-03');
  // Night of Jan 3 -> Jan 4 hasn't ended on Jan 3, so sleep streak must be 2 (not 3).
  assert.deepEqual(ctxAsOf.streaks.sleep, { current: 2, best: 2 });
  assert.deepEqual(ctxAsOf.streaks, ctxOnly.streaks);
  assert.deepEqual(ctxAsOf.scores, ctxOnly.scores);

  // Insights as of Jan 3 must match insights computed on only Jan 1..3 (no correlation leak from Jan 4..7).
  assert.deepEqual(I.insights(entries, settings, '2026-01-03'), I.insights(scoped, settings, '2026-01-03'));
  assert.deepEqual(I.weeklyFocus(entries, settings, '2026-01-03'), I.weeklyFocus(scoped, settings, '2026-01-03'));
});

test('mergeSettings replaces malformed stored thresholds with the defaults, so scores stay correct', () => {
  const stored = {
    objectives: {
      bedtime: { goal: 'abc', critical: '01:30' },
      wake: { ideal: 5 },
      sleepHours: { goal: 'seven', critical: '5' },
      screenInBed: { goal: true, critical: 60 },
      steps: { goal: 'lots', distanceUnit: 'mi' },
    },
  };
  const merged = S.mergeSettings(stored);
  assert.deepEqual(merged.objectives.bedtime, { ideal: '22:30', goal: '23:00', critical: '01:30' });
  assert.deepEqual(merged.objectives.wake, S.DEFAULT_OBJECTIVES.wake);
  // Numeric strings are kept: tierValue converts them.
  assert.deepEqual(merged.objectives.sleepHours, { ideal: 8, goal: 7, critical: '5' });
  assert.deepEqual(merged.objectives.screenInBed, { ideal: 0, goal: 15, critical: 60 });
  // Non-threshold fields are not checked.
  assert.equal(merged.objectives.steps.goal, 7000);
  assert.equal(merged.objectives.steps.distanceUnit, 'mi');

  const bed = S.tiers(merged.objectives, 'bedtime');
  assert.equal(S.tierScore(S.bedtimeMinutes('23:00'), bed), 75);
  const sleep = S.tiers(merged.objectives, 'sleepHours');
  assert.equal(S.tierScore(7.5, sleep), 87.5);

  const entries = { '2026-06-29': { bedtime: '23:30' }, '2026-06-30': { wake: '07:00' } };
  assert.equal(
    S.dayScore(entries, '2026-06-30', merged).score,
    S.dayScore(entries, '2026-06-30', S.mergeSettings({ objectives: { bedtime: { critical: '01:30' } } })).score,
  );
  assert.ok(Number.isFinite(S.dayScore(entries, '2026-06-30', merged).score));
});

test('tiers still gives null or NaN for a malformed threshold that did not go through mergeSettings', () => {
  const raw = { ...S.DEFAULT_OBJECTIVES, bedtime: { ideal: '22:30', goal: 'abc', critical: '01:00' } };
  assert.equal(S.tiers(raw, 'bedtime').goal, null);
});
