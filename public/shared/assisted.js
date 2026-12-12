// @ts-check
// Pure guided / assisted fill planning and merging logic. No DOM access so it can be unit-tested.
import * as S from './stats.js';

/** @import { EntriesByDate, Entry } from './types.js' */

/** @typedef {'night' | 'morning'} BlockPart */

/**
 * Half of a sleep log: the `night` that starts on `key`, or the `morning` of `key`.
 * @typedef {{ key: string, part: BlockPart }} Block
 */

/**
 * How much of a block is filled in, from `blockStatus()`.
 * @typedef {object} BlockInfo
 * @property {'empty' | 'partial' | 'complete'} status
 * @property {string[]} filled Core fields that have a value.
 * @property {string[]} missing Core fields still missing.
 * @property {Record<string, unknown>} values Current values of the block's fields, normalized.
 */

/**
 * One step of the guided fill, from `buildSteps()`: confirm a complete block, ask one field, or review.
 * @typedef {{ id: string, type: 'confirm', blockId: string, key: string, part: BlockPart, info: BlockInfo }
 *   | { id: string, type: 'question', field: string, blockId: string, key: string, part: BlockPart,
 *       optional?: boolean }
 *   | { id: 'review', type: 'review' }} WizardStep
 */

/**
 * Values typed in the guided fill, per block id (`'YYYY-MM-DD:night'` or `'YYYY-MM-DD:morning'`).
 * @typedef {Record<string, Record<string, unknown>>} AssistedDraft
 */

/**
 * A one-tap "stamp the current time" action, from `quickStampAction()`.
 * @typedef {object} QuickStampAction
 * @property {'wake' | 'outOfBed' | 'sleep'} mode
 * @property {string} key Date key of the entry to update.
 * @property {'wake' | 'outOfBed' | 'bedtime'} field
 * @property {string} time 'HH:MM' to record.
 * @property {string} label Button text.
 * @property {string} sub Button subtitle.
 */

export const NIGHT_CORE_FIELDS = ['bedtime', 'screenInBedMin'];
export const MORNING_CORE_FIELDS = ['wake', 'outOfBed', 'disrupted', 'napMin'];

/**
 * Inspects a single block (`night` or `morning` on `key`) and returns:
 * - status: 'empty' | 'partial' | 'complete'
 * - filled: array of core field names that already have values
 * - missing: array of core field names that are missing
 * - values: normalized current values for the block
 * @param {EntriesByDate | null | undefined} entries
 * @param {string} key
 * @param {BlockPart} part
 * @returns {BlockInfo}
 */
export function blockStatus(entries, key, part) {
  const e = entries?.[key] || {};
  if (part === 'night') {
    const values = {
      bedtime: e.bedtime || '',
      screenInBedMin: e.screenInBedMin ?? null,
      screenInBedPending: Boolean(e.screenInBedPending && e.screenInBedMin == null),
      screenNote: e.screenNote || '',
    };
    const filled = [];
    const missing = [];
    if (values.bedtime) filled.push('bedtime');
    else missing.push('bedtime');
    if (values.screenInBedMin != null) filled.push('screenInBedMin');
    else missing.push('screenInBedMin');
    const hasAny = filled.length > 0 || Boolean(values.screenNote) || values.screenInBedPending;
    const status = missing.length === 0 ? 'complete' : hasAny ? 'partial' : 'empty';
    return { status, filled, missing, values };
  }

  const napMin = S.napMinutes(e);
  const values = {
    wake: e.wake || '',
    outOfBed: e.outOfBed || '',
    disrupted: typeof e.disrupted === 'boolean' ? e.disrupted : null,
    disruptedMin: e.disrupted === true ? (e.disruptedMin ?? 0) : null,
    napMin,
    sleepNote: e.sleepNote || '',
  };
  const filled = [];
  const missing = [];
  if (values.wake) filled.push('wake');
  else missing.push('wake');
  if (values.outOfBed) filled.push('outOfBed');
  else missing.push('outOfBed');
  if (values.disrupted !== null) filled.push('disrupted');
  else missing.push('disrupted');
  if (values.napMin != null) filled.push('napMin');
  else missing.push('napMin');
  const hasAny = filled.length > 0 || Boolean(values.sleepNote);
  const status = missing.length === 0 ? 'complete' : hasAny ? 'partial' : 'empty';
  return { status, filled, missing, values };
}

/**
 * Chooses the ordered list of blocks (`{ key, part }`) to guide the user through,
 * based on the time of day (`hour`: 0..23) and optional explicit `targetKey`.
 * @param {EntriesByDate} entries
 * @param {{ today: string, hour?: number, targetKey?: string | null }} options
 * @returns {Block[]}
 */
export function planBlocks(entries, { today, hour = 12, targetKey = null }) {
  const key = targetKey && /^\d{4}-\d{2}-\d{2}$/.test(targetKey) ? targetKey : today;
  const prevKey = S.addDays(key, -1);

  // Explicit past day (e.g. opened from a specific day's Log page or catch-up chip)
  if (targetKey && targetKey !== today) {
    return [
      { key: prevKey, part: 'night' },
      { key, part: 'morning' },
    ];
  }

  // After midnight (00:00 - 03:59): user is likely still awake from yesterday's night.
  // Only include yesterday's morning if it's still incomplete; focus on last night (prevKey night).
  if (hour < 4) {
    /** @type {Block[]} */
    const blocks = [];
    const yMorning = blockStatus(entries, prevKey, 'morning');
    if (yMorning.status !== 'complete') {
      blocks.push({ key: prevKey, part: 'morning' });
    }
    blocks.push({ key: prevKey, part: 'night' });
    return blocks;
  }

  // Morning & daytime (04:00 - 20:59): yesterday night + this morning.
  /** @type {Block[]} */
  const blocks = [
    { key: prevKey, part: 'night' },
    { key: today, part: 'morning' },
  ];

  // Late evening (21:00 - 23:59): also offer tonight's bedtime/screen block.
  if (hour >= 21) {
    blocks.push({ key: today, part: 'night' });
  }

  return blocks;
}

/**
 * Finds recent days (before `today`, up to `lookbackDays` back) where the sleep log
 * for the night ending on that day (`d - 1` night or `d` morning) is not complete.
 * Returned most-recent first.
 * @param {EntriesByDate} entries
 * @param {string} today
 * @param {{ lookbackDays?: number, excludeKeys?: string[] }} [options]
 * @returns {{ key: string, nightStatus: BlockInfo['status'], morningStatus: BlockInfo['status'],
 *   missingCount: number }[]}
 */
export function findRecentIncompleteDays(entries, today, { lookbackDays = 5, excludeKeys = [] } = {}) {
  const excluded = new Set(excludeKeys);
  const out = [];
  for (let i = 1; i <= lookbackDays; i++) {
    const key = S.addDays(today, -i);
    if (excluded.has(key)) continue;
    const night = blockStatus(entries, S.addDays(key, -1), 'night');
    const morning = blockStatus(entries, key, 'morning');
    if (night.status !== 'complete' || morning.status !== 'complete') {
      out.push({
        key,
        nightStatus: night.status,
        morningStatus: morning.status,
        missingCount: night.missing.length + morning.missing.length,
      });
    }
  }
  return out;
}

/**
 * Human-friendly label for a block relative to `today`.
 * @param {string} key
 * @param {BlockPart} part
 * @param {string} today
 * @param {(key: string) => string} [formatShortDate] Formats older dates; the raw key is used without it.
 * @returns {string}
 */
export function blockLabel(key, part, today, formatShortDate) {
  const yesterday = S.addDays(today, -1);
  if (part === 'night') {
    if (key === today) return 'Tonight';
    if (key === yesterday) return 'Yesterday night';
    return `Night of ${formatShortDate ? formatShortDate(key) : key}`;
  }
  if (key === today) return 'This morning';
  if (key === yesterday) return 'Yesterday morning';
  return `Morning of ${formatShortDate ? formatShortDate(key) : key}`;
}

/**
 * Builds the flat list of wizard steps for the given `blocks`.
 *
 * - Complete blocks emit a single `confirm` step unless their `blockId` (`${key}:${part}`)
 *   is in `expandedBlocks`.
 * - Partial blocks ask only the missing fields (plus optional note if not yet filled),
 *   unless expanded (in which case all fields are asked).
 * - Empty blocks ask all fields one by one.
 * - A conditional `disruptedMin` step is included right after `disrupted` when `disrupted === true`
 *   in the current draft (or existing entry).
 * - Ends with a `review` step.
 * @param {EntriesByDate} entries
 * @param {Block[]} blocks
 * @param {{ draft?: AssistedDraft, expandedBlocks?: Set<string> }} [options]
 * @returns {WizardStep[]}
 */
export function buildSteps(entries, blocks, { draft = {}, expandedBlocks = new Set() } = {}) {
  /** @type {WizardStep[]} */
  const steps = [];

  for (const block of blocks) {
    const { key, part } = block;
    const blockId = `${key}:${part}`;
    const info = blockStatus(entries, key, part);
    const expanded = expandedBlocks.has(blockId);

    if (info.status === 'complete' && !expanded) {
      steps.push({
        id: `${blockId}:confirm`,
        type: 'confirm',
        blockId,
        key,
        part,
        info,
      });
      continue;
    }

    const askAll = expanded || info.status === 'empty';
    const d = draft[blockId] || {};

    if (part === 'night') {
      if (askAll || info.missing.includes('bedtime')) {
        steps.push({ id: `${blockId}:bedtime`, type: 'question', field: 'bedtime', blockId, key, part });
      }
      if (askAll || info.missing.includes('screenInBedMin')) {
        steps.push({ id: `${blockId}:screenInBedMin`, type: 'question', field: 'screenInBedMin', blockId, key, part });
      }
      if (askAll || !info.values.screenNote) {
        steps.push({
          id: `${blockId}:screenNote`,
          type: 'question',
          field: 'screenNote',
          blockId,
          key,
          part,
          optional: true,
        });
      }
    } else {
      if (askAll || info.missing.includes('wake')) {
        steps.push({ id: `${blockId}:wake`, type: 'question', field: 'wake', blockId, key, part });
      }
      if (askAll || info.missing.includes('outOfBed')) {
        steps.push({ id: `${blockId}:outOfBed`, type: 'question', field: 'outOfBed', blockId, key, part });
      }
      const askDisrupted = askAll || info.missing.includes('disrupted');
      if (askDisrupted) {
        steps.push({ id: `${blockId}:disrupted`, type: 'question', field: 'disrupted', blockId, key, part });
      }
      const curDisrupted = d.disrupted !== undefined ? d.disrupted : info.values.disrupted;
      if (curDisrupted === true && (askDisrupted || expanded)) {
        steps.push({ id: `${blockId}:disruptedMin`, type: 'question', field: 'disruptedMin', blockId, key, part });
      }
      if (askAll || info.missing.includes('napMin')) {
        steps.push({ id: `${blockId}:napMin`, type: 'question', field: 'napMin', blockId, key, part });
      }
      if (askAll || !info.values.sleepNote) {
        steps.push({
          id: `${blockId}:sleepNote`,
          type: 'question',
          field: 'sleepNote',
          blockId,
          key,
          part,
          optional: true,
        });
      }
    }
  }

  steps.push({ id: 'review', type: 'review' });
  return steps;
}

/**
 * Determines whether the Dashboard hero should show a 1-tap quick-stamp button:
 * - Morning (04:00 - 12:59): "I woke up now" if wake is missing, then "I got out of bed now"
 *   if wake is logged and outOfBed is still missing.
 * - Evening / late night (20:00 - 03:59): "I go to sleep now" if bedtime is missing.
 * Returns null if outside both windows or if the relevant time(s) are already logged.
 * @param {EntriesByDate | null | undefined} entries
 * @param {{ today?: string, hour?: number, time?: string }} [now] Today's key, current hour (0..23), 'HH:MM'.
 * @returns {QuickStampAction | null}
 */
export function quickStampAction(entries, { today, hour, time } = {}) {
  if (!today || hour == null || !time) return null;

  // Morning window (04:00 - 12:59): wake-up first, then out-of-bed
  if (hour >= 4 && hour < 13) {
    if (!entries?.[today]?.wake) {
      return {
        mode: 'wake',
        key: today,
        field: 'wake',
        time,
        label: 'I woke up now',
        sub: `Log wake-up at ${time}`,
      };
    }
    if (!entries?.[today]?.outOfBed) {
      return {
        mode: 'outOfBed',
        key: today,
        field: 'outOfBed',
        time,
        label: 'I got out of bed now',
        sub: `Log out of bed at ${time}`,
      };
    }
    return null;
  }

  // Evening bedtime window (20:00 - 23:59) -> belongs to today's night
  if (hour >= 20) {
    if (entries?.[today]?.bedtime) return null;
    return {
      mode: 'sleep',
      key: today,
      field: 'bedtime',
      time,
      label: 'I go to sleep now',
      sub: `Log bedtime at ${time} · Hold to defer`,
    };
  }

  // Late-night / after-midnight window (00:00 - 03:59) -> belongs to yesterday's night
  if (hour < 4) {
    const prevKey = S.addDays(today, -1);
    if (entries?.[prevKey]?.bedtime) return null;
    return {
      mode: 'sleep',
      key: prevKey,
      field: 'bedtime',
      time,
      label: 'I go to sleep now',
      sub: `Log bedtime at ${time} · Hold to defer`,
    };
  }

  return null;
}

/**
 * Returns the updated entry for `action.key` after applying a quick-stamp action
 * (and optional `extra` fields like `{ screenInBedMin }` or `{ screenInBedPending: true }`),
 * preserving all existing fields on that day.
 * When `screenInBedMin` is provided, any previous `screenInBedPending` flag is cleared.
 * @param {EntriesByDate | null | undefined} entries
 * @param {Pick<QuickStampAction, 'key' | 'field' | 'time'>} action
 * @param {Record<string, unknown> | null} [extra] A `null` value removes that field.
 * @returns {{ key: string, entry: Entry }}
 */
export function applyQuickStamp(entries, action, extra = null) {
  const entry = { ...(entries?.[action.key] || {}), [action.field]: action.time };
  if (extra && typeof extra === 'object') {
    for (const [k, v] of Object.entries(extra)) {
      if (v === null) delete entry[k];
      else if (v !== undefined) entry[k] = v;
    }
    if (extra.screenInBedMin != null) {
      delete entry.screenInBedPending;
    }
  }
  return {
    key: action.key,
    entry,
  };
}

/**
 * Adds `deltaMin` minutes to an "HH:MM" string, wrapping around 24h. Returns null if invalid.
 * @param {unknown} hhmm
 * @param {number} deltaMin
 * @returns {string | null}
 */
export function addMinutesToTime(hhmm, deltaMin) {
  const m = S.toMinutes(hhmm);
  if (m == null) return null;
  return S.formatMinutes(m + deltaMin);
}

/**
 * Computes updated entry objects for every date touched by `draft` without mutating `entries`.
 * Preserves all unrelated fields (archived non-sleep fields, and the untouched part of each day).
 *
 * `draft` is a map `{ [`${key}:${part}`]: { field: value, ... } }`.
 * Returns `{ [key]: updatedEntryOrNull }`.
 * @param {EntriesByDate | null | undefined} entries
 * @param {AssistedDraft | null | undefined} draft
 * @returns {Record<string, Entry | null>}
 */
export function mergeAssistedDraft(entries, draft) {
  /** @type {Record<string, Entry | null>} */
  const touched = {};

  for (const [blockId, patch] of Object.entries(draft || {})) {
    if (!patch || !Object.keys(patch).length) continue;
    const [key, part] = blockId.split(':');
    if (!key || (part !== 'night' && part !== 'morning')) continue;

    const base = { ...(key in touched ? touched[key] || {} : entries?.[key] || {}) };

    if (part === 'night') {
      if ('bedtime' in patch) {
        const v = String(patch.bedtime || '').trim();
        if (v) base.bedtime = v;
        else delete base.bedtime;
      }
      if ('screenInBedMin' in patch) {
        const v = patch.screenInBedMin;
        if (v != null && v !== '' && !Number.isNaN(Number(v))) {
          base.screenInBedMin = Number(v);
          delete base.screenInBedPending;
        } else {
          delete base.screenInBedMin;
        }
      }
      if ('screenNote' in patch) {
        const v = String(patch.screenNote || '').trim();
        if (v) base.screenNote = v;
        else delete base.screenNote;
      }
    } else {
      if ('wake' in patch) {
        const v = String(patch.wake || '').trim();
        if (v) base.wake = v;
        else delete base.wake;
      }
      if ('outOfBed' in patch) {
        const v = String(patch.outOfBed || '').trim();
        if (v) base.outOfBed = v;
        else delete base.outOfBed;
      }
      if ('disrupted' in patch) {
        if (typeof patch.disrupted === 'boolean') {
          base.disrupted = patch.disrupted;
          if (!patch.disrupted) delete base.disruptedMin;
        } else {
          delete base.disrupted;
          delete base.disruptedMin;
        }
      }
      if ('disruptedMin' in patch && base.disrupted === true) {
        const v = patch.disruptedMin;
        if (v != null && v !== '' && !Number.isNaN(Number(v)) && Number(v) >= 0) {
          base.disruptedMin = Number(v);
        } else {
          delete base.disruptedMin;
        }
      }
      if ('napMin' in patch) {
        delete base.napHours;
        const v = patch.napMin;
        if (v != null && v !== '' && !Number.isNaN(Number(v))) base.napMin = Number(v);
        else delete base.napMin;
      }
      if ('sleepNote' in patch) {
        const v = String(patch.sleepNote || '').trim();
        if (v) base.sleepNote = v;
        else delete base.sleepNote;
      }
    }

    touched[key] = Object.keys(base).length ? base : null;
  }

  return touched;
}
