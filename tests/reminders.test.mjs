import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../public/shared/reminders.js';

test('subtractMinutesFromTime handles normal times and midnight wrap-around', () => {
  assert.deepEqual(R.subtractMinutesFromTime('22:30', 60), { hour: 21, minute: 30, time: '21:30' });
  assert.deepEqual(R.subtractMinutesFromTime('23:00', 5), { hour: 22, minute: 55, time: '22:55' });
  assert.deepEqual(R.subtractMinutesFromTime('00:30', 60), { hour: 23, minute: 30, time: '23:30' });
  assert.deepEqual(R.subtractMinutesFromTime('00:02', 5), { hour: 23, minute: 57, time: '23:57' });
  assert.equal(R.subtractMinutesFromTime('invalid', 60), null);
});

test('computeReminderSchedule calculates 1h before ideal bedtime and 5m before goal bedtime by default', () => {
  const sched = R.computeReminderSchedule({
    bedtime: { ideal: '22:30', goal: '23:00', critical: '01:00' },
  });
  assert.equal(sched.windDownEnabled, true);
  assert.equal(sched.windDownMode, 'ideal');
  assert.equal(sched.windDownTime, '21:30');
  assert.equal(sched.windDownHour, 21);
  assert.equal(sched.windDownMinute, 30);
  assert.equal(sched.idealBedtime, '22:30');

  assert.equal(sched.bedtimeAlertEnabled, true);
  assert.equal(sched.bedtimeAlertMode, 'goal');
  assert.equal(sched.bedtimeAlertTime, '22:55');
  assert.equal(sched.bedtimeAlertHour, 22);
  assert.equal(sched.bedtimeAlertMinute, 55);
  assert.equal(sched.goalBedtime, '23:00');
});

test('computeReminderSchedule supports custom fixed clock times and custom relative offsets', () => {
  const schedCustom = R.computeReminderSchedule(
    { bedtime: { ideal: '22:30', goal: '23:00' } },
    {
      windDownMode: 'custom',
      windDownCustomTime: '21:15',
      bedtimeAlertMode: 'custom',
      bedtimeAlertCustomTime: '22:45',
    },
  );
  assert.equal(schedCustom.windDownTime, '21:15');
  assert.equal(schedCustom.windDownHour, 21);
  assert.equal(schedCustom.windDownMinute, 15);
  assert.equal(schedCustom.bedtimeAlertTime, '22:45');
  assert.equal(schedCustom.bedtimeAlertHour, 22);
  assert.equal(schedCustom.bedtimeAlertMinute, 45);
  assert.match(schedCustom.bedtimeSubtitle, /23:00/);

  const schedRelative = R.computeReminderSchedule(
    { bedtime: { ideal: '22:30', goal: '23:00' } },
    {
      windDownMode: 'goal',
      windDownLeadMin: 45,
      bedtimeAlertMode: 'ideal',
      bedtimeAlertLeadMin: 0,
    },
  );
  assert.equal(schedRelative.windDownTime, '22:15');
  assert.match(schedRelative.windDownBody, /goal bedtime is 23:00/);
  assert.equal(schedRelative.bedtimeAlertTime, '22:30');
  assert.equal(schedRelative.bedtimeSubtitle, 'Ideal bedtime: 22:30');
});

test('computeReminderSchedule respects toggles and after-midnight targets', () => {
  const sched = R.computeReminderSchedule(
    { bedtime: { ideal: '00:15', goal: '00:00' } },
    { windDownEnabled: false, bedtimeAlertEnabled: true },
  );
  assert.equal(sched.windDownEnabled, false);
  assert.equal(sched.windDownTime, '23:15');
  assert.equal(sched.bedtimeAlertEnabled, true);
  assert.equal(sched.bedtimeAlertTime, '23:55');
});

test('currentNightKey maps morning/after-midnight hours to previous day and evening to today', () => {
  assert.equal(R.currentNightKey(new Date(2026, 11, 9, 22, 55)), '2026-12-09');
  assert.equal(R.currentNightKey(new Date(2026, 11, 10, 0, 25)), '2026-12-09');
  assert.equal(R.currentNightKey(new Date(2026, 11, 10, 11, 59)), '2026-12-09');
  assert.equal(R.currentNightKey(new Date(2026, 11, 10, 12, 0)), '2026-12-10');
});

test('recentLoggedBedtimeKeys returns only recent days with non-empty bedtime', () => {
  const now = new Date(2026, 11, 9, 22, 0);
  const entries = {
    '2026-12-01': { bedtime: '22:00' }, // too old
    '2026-12-08': { bedtime: '22:45' },
    '2026-12-09': { bedtime: '22:20' },
    '2026-12-10': { wake: '07:00' }, // no bedtime
  };
  assert.deepEqual(R.recentLoggedBedtimeKeys(entries, now), ['2026-12-08', '2026-12-09']);
});
