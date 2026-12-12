import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../../public/shared/reminders.js';

test('subtractMinutesFromTime handles normal times and midnight wrap-around', () => {
  assert.deepEqual(R.subtractMinutesFromTime('22:30', 60), { hour: 21, minute: 30, time: '21:30' });
  assert.deepEqual(R.subtractMinutesFromTime('23:00', 5), { hour: 22, minute: 55, time: '22:55' });
  assert.deepEqual(R.subtractMinutesFromTime('00:30', 60), { hour: 23, minute: 30, time: '23:30' });
  assert.deepEqual(R.subtractMinutesFromTime('00:02', 5), { hour: 23, minute: 57, time: '23:57' });
  assert.equal(R.subtractMinutesFromTime('invalid', 60), null);
});

test('computeReminderSchedule computes wind-down, bedtime alert, and sleep guard defaults', () => {
  const sched = R.computeReminderSchedule({
    bedtime: { ideal: '22:30', goal: '23:00', critical: '01:00' },
    wake: { ideal: '05:30', goal: '07:00', critical: '10:00' },
  });
  assert.equal(sched.windDownEnabled, true);
  assert.equal(sched.windDownTime, '21:30');
  assert.equal(sched.bedtimeAlertEnabled, true);
  assert.equal(sched.bedtimeAlertTime, '22:55');

  assert.equal(sched.sleepGuardEnabled, true);
  assert.equal(sched.sleepGuardStartTime, '23:00');
  assert.equal(sched.sleepGuardEndTime, '04:30'); // 1 hour before Ideal wake 05:30
});

test('computeReminderSchedule supports custom fixed clock times and custom relative offsets', () => {
  const schedCustom = R.computeReminderSchedule(
    { bedtime: { ideal: '22:30', goal: '23:00' }, wake: { ideal: '05:30', goal: '07:00' } },
    {
      windDownMode: 'custom',
      windDownCustomTime: '21:15',
      bedtimeAlertMode: 'custom',
      bedtimeAlertCustomTime: '22:45',
      sleepGuardStartMode: 'ideal',
      sleepGuardStartLeadMin: 0,
      sleepGuardEndMode: 'goalWake',
      sleepGuardEndLeadMin: 90,
    },
  );
  assert.equal(schedCustom.windDownTime, '21:15');
  assert.equal(schedCustom.bedtimeAlertTime, '22:45');
  assert.equal(schedCustom.sleepGuardStartTime, '22:30');
  assert.equal(schedCustom.sleepGuardEndTime, '05:30');
});

test('isWithinSleepWindow handles overnight wrap-around and same-day windows', () => {
  // 23:00 (1380) to 04:30 (270)
  assert.equal(R.isWithinSleepWindow(22 * 60 + 59, 23 * 60, 4 * 60 + 30), false);
  assert.equal(R.isWithinSleepWindow(23 * 60, 23 * 60, 4 * 60 + 30), true);
  assert.equal(R.isWithinSleepWindow(1 * 60 + 30, 23 * 60, 4 * 60 + 30), true);
  assert.equal(R.isWithinSleepWindow(4 * 60 + 29, 23 * 60, 4 * 60 + 30), true);
  assert.equal(R.isWithinSleepWindow(4 * 60 + 30, 23 * 60, 4 * 60 + 30), false);
  // Same-day window 00:30 to 04:30
  assert.equal(R.isWithinSleepWindow(2 * 60, 30, 4 * 60 + 30), true);
  assert.equal(R.isWithinSleepWindow(23 * 60 + 30, 30, 4 * 60 + 30), false);
});

test('applySleepGuardEvent updates bedtime when unlocked within 1 hour of logged bedtime', () => {
  const entries = { '2026-12-09': { bedtime: '22:30', screenInBedMin: 0 } };
  const res = R.applySleepGuardEvent(entries, {
    nightKey: '2026-12-09',
    morningKey: '2026-12-10',
    startedAtMs: new Date(2026, 11, 9, 22, 50).getTime(), // 20 min after 22:30
    endedAtMs: new Date(2026, 11, 9, 23, 15).getTime(),
    unlocked: true,
    deviceLabel: 'Phone',
  });
  assert.equal(res.kind, 'bedtime_updated');
  assert.equal(res.newBedtime, '23:15');
  assert.equal(res.updatedEntries['2026-12-09'].bedtime, '23:15');
  assert.equal(res.updatedEntries['2026-12-09'].screenInBedMin, 0);
});

test('applySleepGuardEvent logs unlocked session >1h past bedtime as night interruption on morning key', () => {
  const entries = {
    '2026-12-09': { bedtime: '23:00' },
    '2026-12-10': { sleepNote: 'Dog barked', disrupted: true, disruptedMin: 5 },
  };
  const res = R.applySleepGuardEvent(entries, {
    nightKey: '2026-12-09',
    morningKey: '2026-12-10',
    startedAtMs: new Date(2026, 11, 10, 1, 30).getTime(), // 2h30m past 23:00
    endedAtMs: new Date(2026, 11, 10, 1, 42).getTime(),
    unlocked: true,
    deviceLabel: 'Phone',
  });
  assert.equal(res.kind, 'interruption');
  assert.equal(res.targetKey, '2026-12-10');
  assert.equal(res.updatedEntries['2026-12-10'].disrupted, true);
  assert.equal(res.updatedEntries['2026-12-10'].disruptedMin, 17);
  assert.match(
    res.updatedEntries['2026-12-10'].sleepNote,
    /^Dog barked · Phone unlocked for 12 min during the night \(01:30–01:42\)$/,
  );
});

test('applySleepGuardEvent logs non-unlocked screen peek >1h past bedtime as night interruption', () => {
  const entries = { '2026-12-09': { bedtime: '23:00' } };
  const res = R.applySleepGuardEvent(entries, {
    nightKey: '2026-12-09',
    morningKey: '2026-12-10',
    startedAtMs: new Date(2026, 11, 10, 2, 15, 0).getTime(),
    endedAtMs: new Date(2026, 11, 10, 2, 15, 12).getTime(),
    unlocked: false,
    deviceLabel: 'Tablet',
  });
  assert.equal(res.kind, 'interruption');
  assert.equal(res.updatedEntries['2026-12-10'].disrupted, true);
  assert.equal(res.updatedEntries['2026-12-10'].disruptedMin, 0);
  assert.equal(
    res.updatedEntries['2026-12-10'].sleepNote,
    'Tablet screen checked at 02:15 during the night (not unlocked)',
  );
});

test('applySleepGuardEvent does nothing when no bedtime is logged for the night', () => {
  const entries = {};
  const res = R.applySleepGuardEvent(entries, {
    nightKey: '2026-12-09',
    morningKey: '2026-12-10',
    startedAtMs: new Date(2026, 11, 10, 1, 30).getTime(),
    endedAtMs: new Date(2026, 11, 10, 1, 35).getTime(),
    unlocked: true,
  });
  assert.equal(res, null);
});

test('currentNightKey and recentLoggedNightBedtimes match night conventions', () => {
  assert.equal(R.currentNightKey(new Date(2026, 11, 9, 22, 55)), '2026-12-09');
  assert.equal(R.currentNightKey(new Date(2026, 11, 10, 0, 25)), '2026-12-09');
  const now = new Date(2026, 11, 9, 22, 0);
  const entries = {
    '2026-12-01': { bedtime: '22:00' },
    '2026-12-08': { bedtime: '22:45' },
    '2026-12-09': { bedtime: '22:20' },
    '2026-12-10': { wake: '07:00' },
  };
  assert.deepEqual(R.recentLoggedNightBedtimes(entries, now), {
    '2026-12-08': '22:45',
    '2026-12-09': '22:20',
  });
  assert.deepEqual(R.recentLoggedMorningWakeKeys(entries, now), ['2026-12-10']);
});
