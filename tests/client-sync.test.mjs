import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diffEntryPatch } from '../public/js/sync.js';

test('diffEntryPatch computes minimal field additions, updates, and null deletions', () => {
  const prev = { bedtime: '23:00', screenInBedMin: 15, steps: 8000, sleepNote: 'ok' };
  const next = { bedtime: '22:45', screenInBedMin: 15, steps: 8000, wake: '07:00' };

  const diff = diffEntryPatch(prev, next);
  assert.deepEqual(diff, {
    bedtime: '22:45',
    wake: '07:00',
    sleepNote: null,
  });

  // Identical entries produce null (no mutation emitted)
  assert.equal(diffEntryPatch(prev, { ...prev }), null);

  // Full deletion sets all previous keys to null
  assert.deepEqual(diffEntryPatch({ wake: '07:00', outOfBed: '07:10' }, undefined), {
    wake: null,
    outOfBed: null,
  });
});
