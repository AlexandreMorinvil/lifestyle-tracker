// Pure sleep reminder schedule calculations. No DOM/Capacitor access so it can be unit-tested.
import * as S from './stats.js';

export const REMINDER_MODES = new Set(['ideal', 'goal', 'custom']);

export const DEFAULT_REMINDER_PREFS = {
  windDownEnabled: true,
  windDownMode: 'ideal',
  windDownLeadMin: 60,
  windDownCustomTime: '21:30',

  bedtimeAlertEnabled: true,
  bedtimeAlertMode: 'goal',
  bedtimeAlertLeadMin: 5,
  bedtimeAlertCustomTime: '22:55',
};

function clampInt(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function normalizeMode(mode, fallback) {
  return REMINDER_MODES.has(mode) ? mode : fallback;
}

/** Parses "HH:MM" into { hour, minute, time } or null if invalid. */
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

function normalizeClockTime(raw, fallback) {
  const parsed = parseClockTime(raw);
  return parsed ? parsed.time : fallback;
}

export function normalizeReminderPrefs(raw = {}) {
  const windDownLeadMin = clampInt(raw?.windDownLeadMin, 0, 240, DEFAULT_REMINDER_PREFS.windDownLeadMin);
  const bedtimeAlertLeadMin = clampInt(raw?.bedtimeAlertLeadMin, 0, 120, DEFAULT_REMINDER_PREFS.bedtimeAlertLeadMin);
  return {
    windDownEnabled: typeof raw?.windDownEnabled === 'boolean'
      ? raw.windDownEnabled
      : DEFAULT_REMINDER_PREFS.windDownEnabled,
    windDownMode: normalizeMode(raw?.windDownMode, DEFAULT_REMINDER_PREFS.windDownMode),
    windDownLeadMin,
    windDownCustomTime: normalizeClockTime(raw?.windDownCustomTime, DEFAULT_REMINDER_PREFS.windDownCustomTime),

    bedtimeAlertEnabled: typeof raw?.bedtimeAlertEnabled === 'boolean'
      ? raw.bedtimeAlertEnabled
      : DEFAULT_REMINDER_PREFS.bedtimeAlertEnabled,
    bedtimeAlertMode: normalizeMode(raw?.bedtimeAlertMode, DEFAULT_REMINDER_PREFS.bedtimeAlertMode),
    bedtimeAlertLeadMin,
    bedtimeAlertCustomTime: normalizeClockTime(raw?.bedtimeAlertCustomTime, DEFAULT_REMINDER_PREFS.bedtimeAlertCustomTime),
  };
}

/**
 * Subtracts `leadMin` minutes from an "HH:MM" string, wrapping cleanly around midnight.
 * Returns { hour, minute, time } or null if `hhmm` is invalid.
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

function resolveTrigger({ mode, leadMin, customTime, idealBedtime, goalBedtime }) {
  if (mode === 'custom') {
    return parseClockTime(customTime);
  }
  const anchor = mode === 'goal' ? goalBedtime : idealBedtime;
  return subtractMinutesFromTime(anchor, leadMin);
}

/**
 * Computes both Android reminder schedules from sleep objectives and device preferences.
 * Each reminder can be scheduled relative to Ideal bedtime, relative to Goal bedtime,
 * or at an explicit custom clock time ("HH:MM").
 */
export function computeReminderSchedule(objectives, prefsInput = DEFAULT_REMINDER_PREFS) {
  const prefs = normalizeReminderPrefs(prefsInput);
  const idealBedtime = objectives?.bedtime?.ideal || S.DEFAULT_OBJECTIVES.bedtime.ideal;
  const goalBedtime = objectives?.bedtime?.goal || S.DEFAULT_OBJECTIVES.bedtime.goal;

  const windDown = resolveTrigger({
    mode: prefs.windDownMode,
    leadMin: prefs.windDownLeadMin,
    customTime: prefs.windDownCustomTime,
    idealBedtime,
    goalBedtime,
  });

  const bedtimeAlert = resolveTrigger({
    mode: prefs.bedtimeAlertMode,
    leadMin: prefs.bedtimeAlertLeadMin,
    customTime: prefs.bedtimeAlertCustomTime,
    idealBedtime,
    goalBedtime,
  });

  const windDownBody = prefs.windDownMode === 'goal'
    ? `Try to step away from screens soon — your goal bedtime is ${goalBedtime}.`
    : `Try to step away from screens soon — your ideal bedtime is ${idealBedtime}.`;

  const bedtimeSubtitle = prefs.bedtimeAlertMode === 'ideal'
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
  };
}

/**
 * Returns the date key ("YYYY-MM-DD") for the current sleep night:
 * times before noon (00:00..11:59) belong to yesterday's night, matching assisted.js / stats.js.
 */
export function currentNightKey(now = new Date()) {
  const today = S.toKey(now);
  return now.getHours() < 12 ? S.addDays(today, -1) : today;
}

/**
 * Collects recent night keys (from 2 days ago through tomorrow) that already have a logged bedtime,
 * so the native Android scheduler can suppress tonight's reminders reliably even across midnight.
 */
export function recentLoggedBedtimeKeys(entries, now = new Date()) {
  if (!entries || typeof entries !== 'object') return [];
  const today = S.toKey(now);
  const keys = [
    S.addDays(today, -2),
    S.addDays(today, -1),
    today,
    S.addDays(today, 1),
  ];
  return keys.filter((k) => {
    const bed = entries[k]?.bedtime;
    return typeof bed === 'string' && bed.trim().length > 0;
  });
}
