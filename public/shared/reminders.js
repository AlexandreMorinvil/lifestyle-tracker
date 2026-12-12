// @ts-check
// Pure sleep reminder & overnight sleep-guard calculations. No DOM/Capacitor access so it can be unit-tested.
import * as S from './stats.js';

/** @import { EntriesByDate, Entry, Objectives, StoredSettings } from './types.js' */

/** @typedef {{ hour: number, minute: number, time: string }} ClockTime A time of day; `time` is 'HH:MM'. */

/** @typedef {typeof DEFAULT_REMINDER_PREFS} ReminderPrefs Device reminder preferences, all fields filled in. */

/** @typedef {ReturnType<typeof computeReminderSchedule>} ReminderSchedule Schedule passed to the Android plugin. */

/**
 * A finished screen-on session during the overnight sleep window, reported by the Android Sleep Guard.
 * @typedef {object} SleepGuardEvent
 * @property {string} nightKey Night it belongs to ('YYYY-MM-DD').
 * @property {string} [morningKey] Morning after; defaults to `nightKey + 1`.
 * @property {number | string} startedAtMs Screen on, epoch milliseconds.
 * @property {number | string} endedAtMs Screen off, epoch milliseconds.
 * @property {boolean} [unlocked] The device was unlocked (not just the screen turned on).
 * @property {string} [note] Note to use instead of the generated one.
 * @property {string} [deviceLabel] Device name used in the generated note. Default 'Phone'.
 */

/**
 * What a Sleep Guard event changes, from `applySleepGuardEvent()`.
 * @typedef {{ kind: 'bedtime_updated', targetKey: string, newBedtime: string,
 *     updatedEntries: Record<string, Entry>, summary: string }
 *   | { kind: 'interruption', targetKey: string, durationMin: number, note: string,
 *     updatedEntries: Record<string, Entry>, summary: string }} SleepGuardResult
 */

export const REMINDER_MODES = new Set(['ideal', 'goal', 'custom']);
export const WAKE_CUTOFF_MODES = new Set(['idealWake', 'goalWake', 'custom']);

export const BEDTIME_ACTIVE_WINDOW_MS = 60 * 60 * 1000; // 1 hour

export const DEFAULT_REMINDER_PREFS = {
  windDownEnabled: true,
  windDownMode: 'ideal',
  windDownLeadMin: 60,
  windDownCustomTime: '21:30',

  bedtimeAlertEnabled: true,
  bedtimeAlertMode: 'goal',
  bedtimeAlertLeadMin: 5,
  bedtimeAlertCustomTime: '22:55',

  sleepGuardEnabled: true,
  sleepGuardStartMode: 'goal',
  sleepGuardStartLeadMin: 0,
  sleepGuardStartCustomTime: '23:00',
  sleepGuardEndMode: 'idealWake',
  sleepGuardEndLeadMin: 60,
  sleepGuardEndCustomTime: '04:30',
};

/**
 * @param {unknown} val
 * @param {number} min
 * @param {number} max
 * @param {number} fallback
 * @returns {number}
 */
function clampInt(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

/**
 * @param {unknown} mode
 * @param {Set<string>} allowed
 * @param {string} fallback
 * @returns {string}
 */
function normalizeMode(mode, allowed, fallback) {
  return typeof mode === 'string' && allowed.has(mode) ? mode : fallback;
}

/**
 * Parses "HH:MM" into { hour, minute, time } or null if invalid.
 * @param {unknown} hhmm
 * @returns {ClockTime | null}
 */
export function parseClockTime(hhmm) {
  const mins = S.toMinutes(hhmm);
  if (mins == null || mins < 0 || mins >= 1440) return null;
  const hour = Math.floor(mins / 60);
  const minute = mins % 60;
  return {
    hour,
    minute,
    time: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
  };
}

/**
 * @param {unknown} raw
 * @param {string} fallback
 * @returns {string}
 */
function normalizeClockTime(raw, fallback) {
  const parsed = parseClockTime(raw);
  return parsed ? parsed.time : fallback;
}

/**
 * Fills in defaults and clamps every reminder preference to its allowed range.
 * @param {Partial<Record<keyof ReminderPrefs, unknown>> | null} [raw]
 * @returns {ReminderPrefs}
 */
export function normalizeReminderPrefs(raw = {}) {
  return {
    windDownEnabled:
      typeof raw?.windDownEnabled === 'boolean' ? raw.windDownEnabled : DEFAULT_REMINDER_PREFS.windDownEnabled,
    windDownMode: normalizeMode(raw?.windDownMode, REMINDER_MODES, DEFAULT_REMINDER_PREFS.windDownMode),
    windDownLeadMin: clampInt(raw?.windDownLeadMin, 0, 240, DEFAULT_REMINDER_PREFS.windDownLeadMin),
    windDownCustomTime: normalizeClockTime(raw?.windDownCustomTime, DEFAULT_REMINDER_PREFS.windDownCustomTime),

    bedtimeAlertEnabled:
      typeof raw?.bedtimeAlertEnabled === 'boolean'
        ? raw.bedtimeAlertEnabled
        : DEFAULT_REMINDER_PREFS.bedtimeAlertEnabled,
    bedtimeAlertMode: normalizeMode(raw?.bedtimeAlertMode, REMINDER_MODES, DEFAULT_REMINDER_PREFS.bedtimeAlertMode),
    bedtimeAlertLeadMin: clampInt(raw?.bedtimeAlertLeadMin, 0, 120, DEFAULT_REMINDER_PREFS.bedtimeAlertLeadMin),
    bedtimeAlertCustomTime: normalizeClockTime(
      raw?.bedtimeAlertCustomTime,
      DEFAULT_REMINDER_PREFS.bedtimeAlertCustomTime,
    ),

    sleepGuardEnabled:
      typeof raw?.sleepGuardEnabled === 'boolean' ? raw.sleepGuardEnabled : DEFAULT_REMINDER_PREFS.sleepGuardEnabled,
    sleepGuardStartMode: normalizeMode(
      raw?.sleepGuardStartMode,
      REMINDER_MODES,
      DEFAULT_REMINDER_PREFS.sleepGuardStartMode,
    ),
    sleepGuardStartLeadMin: clampInt(
      raw?.sleepGuardStartLeadMin,
      0,
      120,
      DEFAULT_REMINDER_PREFS.sleepGuardStartLeadMin,
    ),
    sleepGuardStartCustomTime: normalizeClockTime(
      raw?.sleepGuardStartCustomTime,
      DEFAULT_REMINDER_PREFS.sleepGuardStartCustomTime,
    ),
    sleepGuardEndMode: normalizeMode(
      raw?.sleepGuardEndMode,
      WAKE_CUTOFF_MODES,
      DEFAULT_REMINDER_PREFS.sleepGuardEndMode,
    ),
    sleepGuardEndLeadMin: clampInt(raw?.sleepGuardEndLeadMin, 0, 240, DEFAULT_REMINDER_PREFS.sleepGuardEndLeadMin),
    sleepGuardEndCustomTime: normalizeClockTime(
      raw?.sleepGuardEndCustomTime,
      DEFAULT_REMINDER_PREFS.sleepGuardEndCustomTime,
    ),
  };
}

/**
 * Subtracts `leadMin` minutes from an "HH:MM" string, wrapping cleanly around midnight.
 * Returns { hour, minute, time } or null if `hhmm` is invalid.
 * @param {unknown} hhmm
 * @param {number} leadMin
 * @returns {ClockTime | null}
 */
export function subtractMinutesFromTime(hhmm, leadMin) {
  const base = S.toMinutes(hhmm);
  if (base == null) return null;
  const wrapped = (((base - leadMin) % 1440) + 1440) % 1440;
  const hour = Math.floor(wrapped / 60);
  const minute = wrapped % 60;
  return {
    hour,
    minute,
    time: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
  };
}

/**
 * @param {{ mode: string, leadMin: number, customTime: string, idealBedtime: string, goalBedtime: string }} options
 * @returns {ClockTime | null}
 */
function resolveBedtimeTrigger({ mode, leadMin, customTime, idealBedtime, goalBedtime }) {
  if (mode === 'custom') return parseClockTime(customTime);
  const anchor = mode === 'goal' ? goalBedtime : idealBedtime;
  return subtractMinutesFromTime(anchor, leadMin);
}

/**
 * @param {{ mode: string, leadMin: number, customTime: string, idealWake: string, goalWake: string }} options
 * @returns {ClockTime | null}
 */
function resolveWakeCutoffTrigger({ mode, leadMin, customTime, idealWake, goalWake }) {
  if (mode === 'custom') return parseClockTime(customTime);
  const anchor = mode === 'goalWake' ? goalWake : idealWake;
  return subtractMinutesFromTime(anchor, leadMin);
}

/**
 * Computes all Android reminder & overnight Sleep Guard schedules from sleep objectives
 * and device preferences.
 * @param {StoredSettings['objectives'] | Objectives | null | undefined} objectives
 * @param {Partial<Record<keyof ReminderPrefs, unknown>> | null} [prefsInput]
 */
export function computeReminderSchedule(objectives, prefsInput = DEFAULT_REMINDER_PREFS) {
  const prefs = normalizeReminderPrefs(prefsInput);
  const idealBedtime = objectives?.bedtime?.ideal || S.DEFAULT_OBJECTIVES.bedtime.ideal;
  const goalBedtime = objectives?.bedtime?.goal || S.DEFAULT_OBJECTIVES.bedtime.goal;
  const idealWake = objectives?.wake?.ideal || S.DEFAULT_OBJECTIVES.wake.ideal;
  const goalWake = objectives?.wake?.goal || S.DEFAULT_OBJECTIVES.wake.goal;

  const windDown = resolveBedtimeTrigger({
    mode: prefs.windDownMode,
    leadMin: prefs.windDownLeadMin,
    customTime: prefs.windDownCustomTime,
    idealBedtime,
    goalBedtime,
  });

  const bedtimeAlert = resolveBedtimeTrigger({
    mode: prefs.bedtimeAlertMode,
    leadMin: prefs.bedtimeAlertLeadMin,
    customTime: prefs.bedtimeAlertCustomTime,
    idealBedtime,
    goalBedtime,
  });

  const guardStart = resolveBedtimeTrigger({
    mode: prefs.sleepGuardStartMode,
    leadMin: prefs.sleepGuardStartLeadMin,
    customTime: prefs.sleepGuardStartCustomTime,
    idealBedtime,
    goalBedtime,
  });

  const guardEnd = resolveWakeCutoffTrigger({
    mode: prefs.sleepGuardEndMode,
    leadMin: prefs.sleepGuardEndLeadMin,
    customTime: prefs.sleepGuardEndCustomTime,
    idealWake,
    goalWake,
  });

  const windDownBody =
    prefs.windDownMode === 'goal'
      ? `Try to step away from screens soon — your goal bedtime is ${goalBedtime}.`
      : `Try to step away from screens soon — your ideal bedtime is ${idealBedtime}.`;

  const bedtimeSubtitle =
    prefs.bedtimeAlertMode === 'ideal'
      ? `Ideal bedtime: ${idealBedtime}`
      : prefs.bedtimeAlertMode === 'custom'
        ? `Scheduled reminder · Goal bedtime: ${goalBedtime}`
        : `Goal bedtime: ${goalBedtime}`;

  return {
    windDownEnabled: prefs.windDownEnabled && Boolean(windDown),
    windDownMode: prefs.windDownMode,
    windDownHour: windDown ? windDown.hour : 21,
    windDownMinute: windDown ? windDown.minute : 30,
    windDownTime: windDown ? windDown.time : null,
    windDownLeadMin: prefs.windDownLeadMin,
    windDownCustomTime: prefs.windDownCustomTime,
    windDownBody,
    idealBedtime,

    bedtimeAlertEnabled: prefs.bedtimeAlertEnabled && Boolean(bedtimeAlert),
    bedtimeAlertMode: prefs.bedtimeAlertMode,
    bedtimeAlertHour: bedtimeAlert ? bedtimeAlert.hour : 22,
    bedtimeAlertMinute: bedtimeAlert ? bedtimeAlert.minute : 55,
    bedtimeAlertTime: bedtimeAlert ? bedtimeAlert.time : null,
    bedtimeAlertLeadMin: prefs.bedtimeAlertLeadMin,
    bedtimeAlertCustomTime: prefs.bedtimeAlertCustomTime,
    bedtimeSubtitle,
    goalBedtime,

    sleepGuardEnabled: prefs.sleepGuardEnabled && Boolean(guardStart) && Boolean(guardEnd),
    sleepGuardStartMode: prefs.sleepGuardStartMode,
    sleepGuardStartHour: guardStart ? guardStart.hour : 23,
    sleepGuardStartMinute: guardStart ? guardStart.minute : 0,
    sleepGuardStartTime: guardStart ? guardStart.time : null,
    sleepGuardStartLeadMin: prefs.sleepGuardStartLeadMin,
    sleepGuardStartCustomTime: prefs.sleepGuardStartCustomTime,

    sleepGuardEndMode: prefs.sleepGuardEndMode,
    sleepGuardEndHour: guardEnd ? guardEnd.hour : 4,
    sleepGuardEndMinute: guardEnd ? guardEnd.minute : 30,
    sleepGuardEndTime: guardEnd ? guardEnd.time : null,
    sleepGuardEndLeadMin: prefs.sleepGuardEndLeadMin,
    sleepGuardEndCustomTime: prefs.sleepGuardEndCustomTime,
    idealWake,
    goalWake,
  };
}

/**
 * Returns true if `nowMin` (0..1439) falls inside `[startMin, endMin)`, handling overnight wrap-around.
 * @param {number} nowMin
 * @param {number} startMin
 * @param {number} endMin
 * @returns {boolean}
 */
export function isWithinSleepWindow(nowMin, startMin, endMin) {
  if (startMin === endMin) return false;
  if (startMin < endMin) {
    return nowMin >= startMin && nowMin < endMin;
  }
  return nowMin >= startMin || nowMin < endMin;
}

/**
 * Returns the date key ("YYYY-MM-DD") for the current sleep night:
 * times before noon (00:00..11:59) belong to yesterday's night, matching assisted.js / stats.js.
 * @param {Date} [now]
 * @returns {string}
 */
export function currentNightKey(now = new Date()) {
  const today = S.toKey(now);
  return now.getHours() < 12 ? S.addDays(today, -1) : today;
}

/**
 * Returns `{ [nightKey]: bedtimeHHMM }` for recent nights (2 days ago through tomorrow).
 * @param {EntriesByDate | null | undefined} entries
 * @param {Date} [now]
 * @returns {Record<string, string>}
 */
export function recentLoggedNightBedtimes(entries, now = new Date()) {
  /** @type {Record<string, string>} */
  const out = {};
  if (!entries || typeof entries !== 'object') return out;
  const today = S.toKey(now);
  const keys = [S.addDays(today, -2), S.addDays(today, -1), today, S.addDays(today, 1)];
  for (const k of keys) {
    const bed = entries[k]?.bedtime;
    if (typeof bed === 'string' && bed.trim().length > 0) {
      out[k] = bed.trim();
    }
  }
  return out;
}

/**
 * Returns recent morning date keys where `wake` has already been logged.
 * @param {EntriesByDate | null | undefined} entries
 * @param {Date} [now]
 * @returns {string[]}
 */
export function recentLoggedMorningWakeKeys(entries, now = new Date()) {
  if (!entries || typeof entries !== 'object') return [];
  const today = S.toKey(now);
  const keys = [S.addDays(today, -1), today, S.addDays(today, 1)];
  return keys.filter((k) => {
    const wake = entries[k]?.wake;
    return typeof wake === 'string' && wake.trim().length > 0;
  });
}

/**
 * Converts a night key ("YYYY-MM-DD") + bedtime ("HH:MM") into local epoch milliseconds.
 * Bedtimes before noon belong to `nightKey + 1` calendar day.
 * @param {string} nightKey
 * @param {unknown} bedtimeHHMM
 * @returns {number | null}
 */
export function bedtimeToTimestampMs(nightKey, bedtimeHHMM) {
  const parsed = parseClockTime(bedtimeHHMM);
  if (!parsed || !/^\d{4}-\d{2}-\d{2}$/.test(String(nightKey || ''))) return null;
  const baseDate = S.fromKey(nightKey);
  if (parsed.hour < 12) {
    baseDate.setDate(baseDate.getDate() + 1);
  }
  baseDate.setHours(parsed.hour, parsed.minute, 0, 0);
  return baseDate.getTime();
}

/**
 * @param {number} ms Epoch milliseconds.
 * @returns {string} Local 'HH:MM'.
 */
function formatClockFromMs(ms) {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/**
 * Sleep note describing a screen session during the night.
 * @param {{ unlocked: boolean, startedAtMs: number, endedAtMs: number, durationMin: number,
 *   deviceLabel?: string }} session
 * @returns {string}
 */
export function formatNightInterruptionNote({ unlocked, startedAtMs, endedAtMs, durationMin, deviceLabel = 'Phone' }) {
  const label = String(deviceLabel || 'Phone').trim() || 'Phone';
  const startStr = formatClockFromMs(startedAtMs);
  const endStr = formatClockFromMs(endedAtMs);
  if (!unlocked) {
    return `${label} screen checked at ${startStr} during the night (not unlocked)`;
  }
  if (durationMin < 1) {
    return `${label} unlocked for <1 min during the night (${startStr})`;
  }
  return `${label} unlocked for ${durationMin} min during the night (${startStr}–${endStr})`;
}

/**
 * Evaluates a completed screen-on -> screen-off session during the overnight sleep window
 * against the existing `entries` map and returns `{ kind, updatedEntries, summary }` or `null`:
 *
 * - Requires a logged bedtime on `nightKey` (if none, returns null).
 * - If the device was unlocked AND `startedAtMs - bedtimeMs <= 1 hour` (60 min) AND `endedAtMs > bedtimeMs`:
 *   updates `entries[nightKey].bedtime` to `endedAtMs`'s HH:MM (user was still awake past bedtime).
 * - If `startedAtMs - bedtimeMs > 1 hour`:
 *   logs a night interruption on `morningKey` (`nightKey + 1`): sets `disrupted = true`,
 *   adds elapsed minutes to `disruptedMin`, and appends a descriptive note to `sleepNote`.
 *   Applies both to unlocked sessions AND screen-on peeks (without unlocking).
 * @param {EntriesByDate | null | undefined} entries
 * @param {SleepGuardEvent | null | undefined} event
 * @returns {SleepGuardResult | null}
 */
export function applySleepGuardEvent(entries, event) {
  if (!entries || !event || !event.nightKey) return null;
  const nightKey = event.nightKey;
  const morningKey = event.morningKey || S.addDays(nightKey, 1);
  const existingNight = entries[nightKey];
  const loggedBedtime = typeof existingNight?.bedtime === 'string' ? existingNight.bedtime.trim() : '';
  if (!loggedBedtime) return null;

  const bedtimeMs = bedtimeToTimestampMs(nightKey, loggedBedtime);
  if (bedtimeMs == null) return null;

  const startedAtMs = Number(event.startedAtMs);
  const endedAtMs = Number(event.endedAtMs);
  if (!Number.isFinite(startedAtMs) || !Number.isFinite(endedAtMs) || endedAtMs < startedAtMs) return null;

  const unlocked = Boolean(event.unlocked);
  const elapsedSinceBedtimeMs = startedAtMs - bedtimeMs;

  // Within 1 hour of logged bedtime & unlocked -> still awake, advance bedtime to screen-off time.
  if (unlocked && elapsedSinceBedtimeMs >= -5 * 60 * 1000 && elapsedSinceBedtimeMs <= BEDTIME_ACTIVE_WINDOW_MS) {
    if (endedAtMs <= bedtimeMs) return null;
    const newBedtime = formatClockFromMs(endedAtMs);
    if (newBedtime === loggedBedtime) return null;
    return {
      kind: 'bedtime_updated',
      targetKey: nightKey,
      newBedtime,
      updatedEntries: {
        [nightKey]: { ...existingNight, bedtime: newBedtime },
      },
      summary: `Updated bedtime to ${newBedtime}`,
    };
  }

  // More than 1 hour past logged bedtime -> user was asleep; log as a night interruption (unlock or peek).
  if (elapsedSinceBedtimeMs > BEDTIME_ACTIVE_WINDOW_MS) {
    const durationSec = Math.max(0, Math.round((endedAtMs - startedAtMs) / 1000));
    const durationMin = unlocked ? Math.max(1, Math.round(durationSec / 60)) : Math.round(durationSec / 60);
    const note =
      event.note ||
      formatNightInterruptionNote({
        unlocked,
        startedAtMs,
        endedAtMs,
        durationMin: Math.round(durationSec / 60),
        deviceLabel: event.deviceLabel || 'Phone',
      });

    const existingMorning = entries[morningKey] || {};
    const prevDisruptedMin = Number.isFinite(Number(existingMorning.disruptedMin))
      ? Number(existingMorning.disruptedMin)
      : 0;
    const prevNote = typeof existingMorning.sleepNote === 'string' ? existingMorning.sleepNote.trim() : '';
    const nextNote = prevNote ? `${prevNote} · ${note}` : note;

    return {
      kind: 'interruption',
      targetKey: morningKey,
      durationMin,
      note,
      updatedEntries: {
        [morningKey]: {
          ...existingMorning,
          disrupted: true,
          disruptedMin: prevDisruptedMin + durationMin,
          sleepNote: nextNote,
        },
      },
      summary: unlocked
        ? `Logged ${durationMin} min night interruption`
        : 'Logged overnight screen peek as night interruption',
    };
  }

  return null;
}
