import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as A from '../../public/shared/assisted.js';

test('blockStatus detects empty, partial, and complete night and morning blocks', () => {
  const entries = {
    '2026-12-07': { bedtime: '23:00', screenInBedMin: 0 },
    '2026-12-08': { wake: '07:00', outOfBed: '07:10' },
    '2026-12-09': { wake: '07:00', outOfBed: '07:05', disrupted: false, napHours: 0.5 },
  };

  const completeNight = A.blockStatus(entries, '2026-12-07', 'night');
  assert.equal(completeNight.status, 'complete');
  assert.deepEqual(completeNight.missing, []);

  const emptyNight = A.blockStatus(entries, '2026-12-08', 'night');
  assert.equal(emptyNight.status, 'empty');
  assert.deepEqual(emptyNight.missing, ['bedtime', 'screenInBedMin']);

  const partialMorning = A.blockStatus(entries, '2026-12-08', 'morning');
  assert.equal(partialMorning.status, 'partial');
  assert.deepEqual(partialMorning.filled, ['wake', 'outOfBed']);
  assert.deepEqual(partialMorning.missing, ['disrupted', 'napMin']);

  const completeMorningLegacyNap = A.blockStatus(entries, '2026-12-09', 'morning');
  assert.equal(completeMorningLegacyNap.status, 'complete');
  assert.equal(completeMorningLegacyNap.values.napMin, 30);
});

test('planBlocks adapts to time of day (morning/daytime, evening, after midnight, and past targetKey)', () => {
  const today = '2026-12-08';

  // Morning (08:00): yesterday night + this morning
  assert.deepEqual(A.planBlocks({}, { today, hour: 8 }), [
    { key: '2026-12-07', part: 'night' },
    { key: '2026-12-08', part: 'morning' },
  ]);

  // Late evening (22:00): yesterday night + this morning + tonight
  assert.deepEqual(A.planBlocks({}, { today, hour: 22 }), [
    { key: '2026-12-07', part: 'night' },
    { key: '2026-12-08', part: 'morning' },
    { key: '2026-12-08', part: 'night' },
  ]);

  // After midnight (01:00) when yesterday morning is already complete: only yesterday night
  const yComplete = {
    '2026-12-07': { wake: '07:00', outOfBed: '07:05', disrupted: false, napMin: 0 },
  };
  assert.deepEqual(A.planBlocks(yComplete, { today, hour: 1 }), [{ key: '2026-12-07', part: 'night' }]);

  // After midnight (01:00) when yesterday morning is incomplete: yesterday morning + yesterday night
  assert.deepEqual(A.planBlocks({}, { today, hour: 1 }), [
    { key: '2026-12-07', part: 'morning' },
    { key: '2026-12-07', part: 'night' },
  ]);

  // Explicit past date: always prev night + that morning
  assert.deepEqual(A.planBlocks({}, { today, hour: 22, targetKey: '2026-12-05' }), [
    { key: '2026-12-04', part: 'night' },
    { key: '2026-12-05', part: 'morning' },
  ]);
});

test('buildSteps emits confirmation for complete blocks, missing questions for partial, and conditional disruptedMin', () => {
  const entries = {
    '2026-12-07': { bedtime: '23:15', screenInBedMin: 15 },
    '2026-12-08': { wake: '07:00' },
  };
  const blocks = [
    { key: '2026-12-07', part: 'night' },
    { key: '2026-12-08', part: 'morning' },
  ];

  // Yesterday night is complete -> single confirm step; today morning is partial -> only missing + note
  const steps = A.buildSteps(entries, blocks);
  assert.deepEqual(
    steps.map((s) => s.id),
    [
      '2026-12-07:night:confirm',
      '2026-12-08:morning:outOfBed',
      '2026-12-08:morning:disrupted',
      '2026-12-08:morning:napMin',
      '2026-12-08:morning:sleepNote',
      'review',
    ],
  );

  // When user answers disrupted = true in draft, disruptedMin step appears right after disrupted
  const stepsDisrupted = A.buildSteps(entries, blocks, {
    draft: { '2026-12-08:morning': { disrupted: true } },
  });
  assert.deepEqual(
    stepsDisrupted.map((s) => s.id),
    [
      '2026-12-07:night:confirm',
      '2026-12-08:morning:outOfBed',
      '2026-12-08:morning:disrupted',
      '2026-12-08:morning:disruptedMin',
      '2026-12-08:morning:napMin',
      '2026-12-08:morning:sleepNote',
      'review',
    ],
  );

  // Expanding a complete block walks through all its questions
  const expanded = A.buildSteps(entries, blocks, {
    expandedBlocks: new Set(['2026-12-07:night']),
  });
  assert.deepEqual(
    expanded.slice(0, 3).map((s) => s.id),
    ['2026-12-07:night:bedtime', '2026-12-07:night:screenInBedMin', '2026-12-07:night:screenNote'],
  );
});

test('findRecentIncompleteDays finds recent missing days most-recent first', () => {
  const entries = {
    '2026-12-05': { bedtime: '23:00', screenInBedMin: 0 },
    '2026-12-06': {
      wake: '07:00',
      outOfBed: '07:10',
      disrupted: false,
      napMin: 0,
      bedtime: '23:30',
      screenInBedMin: 0,
    },
    // 2026-12-07 morning is missing!
  };
  const missing = A.findRecentIncompleteDays(entries, '2026-12-08', { lookbackDays: 3 });
  assert.deepEqual(
    missing.map((d) => d.key),
    ['2026-12-07', '2026-12-05'],
  );
  assert.equal(missing[0].nightStatus, 'complete');
  assert.equal(missing[0].morningStatus, 'empty');
});

test('mergeAssistedDraft updates touched fields while preserving unrelated and archived fields', () => {
  const entries = {
    '2026-12-07': { wake: '07:30', steps: 8000, bedtime: '00:30' },
    '2026-12-08': { sport: 'Gym', napHours: 0.5, bedtime: '23:00' },
  };
  const touched = A.mergeAssistedDraft(entries, {
    '2026-12-07:night': { bedtime: '23:15', screenInBedMin: 0 },
    '2026-12-08:morning': { wake: '07:00', outOfBed: '07:10', disrupted: true, disruptedMin: 30, napMin: 0 },
  });

  assert.deepEqual(touched['2026-12-07'], {
    wake: '07:30',
    steps: 8000,
    bedtime: '23:15',
    screenInBedMin: 0,
  });
  assert.deepEqual(touched['2026-12-08'], {
    sport: 'Gym',
    bedtime: '23:00',
    wake: '07:00',
    outOfBed: '07:10',
    disrupted: true,
    disruptedMin: 30,
    napMin: 0,
  });
  // Original entries object was not mutated
  assert.equal(entries['2026-12-07'].bedtime, '00:30');
  assert.equal(entries['2026-12-08'].napHours, 0.5);
});

test('addMinutesToTime computes relative times cleanly', () => {
  assert.equal(A.addMinutesToTime('07:30', 0), '07:30');
  assert.equal(A.addMinutesToTime('07:30', 15), '07:45');
  assert.equal(A.addMinutesToTime('07:50', 20), '08:10');
  assert.equal(A.addMinutesToTime('23:50', 20), '00:10');
  assert.equal(A.addMinutesToTime('', 15), null);
});

test('quickStampAction selects morning wake-up, then out-of-bed, evening/after-midnight bedtime, or hides when already logged', () => {
  const today = '2026-12-08';

  // Morning without wake -> wake button
  const morning = A.quickStampAction({}, { today, hour: 7, time: '07:35' });
  assert.equal(morning.mode, 'wake');
  assert.equal(morning.key, today);
  assert.equal(morning.field, 'wake');
  assert.equal(morning.time, '07:35');

  // Morning with wake logged but outOfBed missing -> outOfBed button
  const morningOut = A.quickStampAction({ [today]: { wake: '07:00' } }, { today, hour: 8, time: '08:00' });
  assert.equal(morningOut.mode, 'outOfBed');
  assert.equal(morningOut.key, today);
  assert.equal(morningOut.field, 'outOfBed');
  assert.equal(morningOut.time, '08:00');

  // Morning with both wake and outOfBed logged -> hidden
  assert.equal(
    A.quickStampAction({ [today]: { wake: '07:00', outOfBed: '07:15' } }, { today, hour: 8, time: '08:00' }),
    null,
  );

  // Middle of the day (13:00 - 19:59) -> hidden (even if wake logged and outOfBed missing)
  assert.equal(A.quickStampAction({}, { today, hour: 13, time: '13:00' }), null);
  assert.equal(A.quickStampAction({ [today]: { wake: '07:00' } }, { today, hour: 15, time: '15:20' }), null);
  assert.equal(A.quickStampAction({}, { today, hour: 19, time: '19:45' }), null);

  // Evening without bedtime -> sleep button for today
  const evening = A.quickStampAction({}, { today, hour: 22, time: '22:40' });
  assert.equal(evening.mode, 'sleep');
  assert.equal(evening.key, today);
  assert.equal(evening.field, 'bedtime');

  // Evening with bedtime already logged -> hidden
  assert.equal(A.quickStampAction({ [today]: { bedtime: '22:30' } }, { today, hour: 23, time: '23:10' }), null);

  // After midnight without yesterday's bedtime -> sleep button targeting yesterday
  const late = A.quickStampAction({}, { today, hour: 1, time: '01:15' });
  assert.equal(late.mode, 'sleep');
  assert.equal(late.key, '2026-12-07');
  assert.equal(late.field, 'bedtime');

  // After midnight with yesterday's bedtime already logged -> hidden
  assert.equal(A.quickStampAction({ '2026-12-07': { bedtime: '00:45' } }, { today, hour: 1, time: '01:15' }), null);
});

test('applyQuickStamp updates stamped field and optional extra fields while preserving unrelated fields', () => {
  const entries = { '2026-12-08': { steps: 7500, wake: '07:00' } };
  const action = A.quickStampAction(entries, { today: '2026-12-08', hour: 22, time: '22:55' });
  const updated = A.applyQuickStamp(entries, action);
  assert.deepEqual(updated, {
    key: '2026-12-08',
    entry: { steps: 7500, wake: '07:00', bedtime: '22:55' },
  });
  assert.equal(entries['2026-12-08'].bedtime, undefined);

  // With screenInBedMin extra field
  const withScreen = A.applyQuickStamp(entries, action, { screenInBedMin: 30 });
  assert.deepEqual(withScreen, {
    key: '2026-12-08',
    entry: { steps: 7500, wake: '07:00', bedtime: '22:55', screenInBedMin: 30 },
  });

  // With screenInBedPending ("I don't know yet") and clearing it when resolved next morning
  const pending = A.applyQuickStamp(entries, { ...action, time: '23:05' }, { screenInBedPending: true });
  assert.deepEqual(pending, {
    key: '2026-12-08',
    entry: { steps: 7500, wake: '07:00', bedtime: '23:05', screenInBedPending: true },
  });

  const nextMorningEntries = { '2026-12-08': pending.entry };
  const nightInfo = A.blockStatus(nextMorningEntries, '2026-12-08', 'night');
  assert.equal(nightInfo.status, 'partial');
  assert.equal(nightInfo.values.screenInBedPending, true);
  assert.deepEqual(nightInfo.missing, ['screenInBedMin']);

  const morningSteps = A.buildSteps(
    nextMorningEntries,
    A.planBlocks(nextMorningEntries, { today: '2026-12-09', hour: 8 }),
  );
  assert.equal(morningSteps[0].id, '2026-12-08:night:screenInBedMin');

  const resolved = A.mergeAssistedDraft(nextMorningEntries, {
    '2026-12-08:night': { screenInBedMin: 25 },
  });
  assert.equal(resolved['2026-12-08'].screenInBedMin, 25);
  assert.equal(resolved['2026-12-08'].screenInBedPending, undefined);

  // With morning out-of-bed action
  const outAction = A.quickStampAction(entries, { today: '2026-12-08', hour: 7, time: '07:12' });
  const updatedOut = A.applyQuickStamp(entries, outAction);
  assert.deepEqual(updatedOut, {
    key: '2026-12-08',
    entry: { steps: 7500, wake: '07:00', outOfBed: '07:12' },
  });
});
