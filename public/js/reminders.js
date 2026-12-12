// Android Capacitor bridge for native sleep reminders & overnight Sleep Guard (safe no-op in regular browsers).
import * as R from '../shared/reminders.js';
import { getConnectionConfig, isCapacitorNative } from './config.js';

const PREFS_KEY = 'la.androidReminders';
const LEGACY_PREFS_KEY = 'ht.androidReminders';

function getPlugin() {
  if (!isCapacitorNative()) return null;
  return window.Capacitor?.Plugins?.SleepReminder || null;
}

export function isAndroidRemindersSupported() {
  return Boolean(getPlugin());
}

export function getReminderPrefs() {
  try {
    let raw = localStorage.getItem(PREFS_KEY);
    if (raw == null) {
      raw = localStorage.getItem(LEGACY_PREFS_KEY);
      if (raw != null) {
        try {
          localStorage.setItem(PREFS_KEY, raw);
        } catch {
          /* storage full or unavailable: migrate again next time */
        }
      }
    }
    return R.normalizeReminderPrefs(raw ? JSON.parse(raw) : {});
  } catch {
    return { ...R.DEFAULT_REMINDER_PREFS };
  }
}

export function saveReminderPrefs(patch) {
  const next = R.normalizeReminderPrefs({ ...getReminderPrefs(), ...(patch || {}) });
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota issues.
  }
  return next;
}

export async function syncAndroidReminders({ settings, entries }) {
  const plugin = getPlugin();
  if (!plugin) return null;

  const prefs = getReminderPrefs();
  const schedule = R.computeReminderSchedule(settings?.objectives, prefs);
  const loggedNightBedtimes = R.recentLoggedNightBedtimes(entries);
  const loggedNightKeys = Object.keys(loggedNightBedtimes);
  const loggedMorningWakeKeys = R.recentLoggedMorningWakeKeys(entries);
  const conn = getConnectionConfig();

  try {
    return await plugin.syncConfig({
      windDownEnabled: schedule.windDownEnabled,
      windDownHour: schedule.windDownHour,
      windDownMinute: schedule.windDownMinute,
      windDownLeadMin: schedule.windDownLeadMin,
      windDownBody: schedule.windDownBody,
      idealBedtime: schedule.idealBedtime,

      bedtimeAlertEnabled: schedule.bedtimeAlertEnabled,
      bedtimeAlertHour: schedule.bedtimeAlertHour,
      bedtimeAlertMinute: schedule.bedtimeAlertMinute,
      bedtimeAlertLeadMin: schedule.bedtimeAlertLeadMin,
      bedtimeSubtitle: schedule.bedtimeSubtitle,
      goalBedtime: schedule.goalBedtime,

      sleepGuardEnabled: schedule.sleepGuardEnabled,
      sleepGuardStartHour: schedule.sleepGuardStartHour,
      sleepGuardStartMinute: schedule.sleepGuardStartMinute,
      sleepGuardEndHour: schedule.sleepGuardEndHour,
      sleepGuardEndMinute: schedule.sleepGuardEndMinute,

      loggedNightBedtimes,
      loggedNightKeys,
      loggedMorningWakeKeys,
      serverUrl: conn.serverUrl || '',
      apiToken: conn.apiToken || '',
    });
  } catch {
    return null;
  }
}

export async function getAndroidReminderStatus() {
  const plugin = getPlugin();
  if (!plugin) return null;
  try {
    return await plugin.getStatus();
  } catch {
    return null;
  }
}

export async function requestNotificationPermission() {
  const plugin = getPlugin();
  if (!plugin) return null;
  return plugin.requestNotificationPermission();
}

export async function openNotificationSettings() {
  const plugin = getPlugin();
  if (!plugin) return;
  await plugin.openNotificationSettings();
}

export async function openOverlaySettings() {
  const plugin = getPlugin();
  if (!plugin) return;
  await plugin.openOverlaySettings();
}

export async function openExactAlarmSettings() {
  const plugin = getPlugin();
  if (!plugin) return;
  await plugin.openExactAlarmSettings();
}

export async function openBatterySettings() {
  const plugin = getPlugin();
  if (!plugin) return;
  await plugin.openBatterySettings();
}

export async function testWindDownReminder() {
  const plugin = getPlugin();
  if (!plugin) return null;
  return plugin.testWindDown();
}

export async function testBedtimeAlertReminder(delaySec = 0) {
  const plugin = getPlugin();
  if (!plugin) return null;
  return plugin.testBedtimeAlert({ delaySec });
}

export async function testSleepGuardScreen() {
  const plugin = getPlugin();
  if (!plugin) return null;
  return plugin.testSleepGuard();
}

export async function consumePendingSleepAction() {
  const plugin = getPlugin();
  if (!plugin) return null;
  try {
    const res = await plugin.consumePendingAction();
    return res?.action || null;
  } catch {
    return null;
  }
}

export async function consumePendingSleepEvents() {
  const plugin = getPlugin();
  if (!plugin) return [];
  try {
    const res = await plugin.consumePendingSleepEvents();
    return Array.isArray(res?.events) ? res.events : [];
  } catch {
    return [];
  }
}

export function onAndroidSleepAction(callback) {
  const plugin = getPlugin();
  if (!plugin || typeof plugin.addListener !== 'function') return () => {};
  let handle = null;
  Promise.resolve(
    plugin.addListener('sleepAction', (payload) => {
      if (payload?.action) callback(payload.action);
    }),
  )
    .then((h) => {
      handle = h;
    })
    .catch(() => {});
  return () => {
    try {
      handle?.remove?.();
    } catch {
      /* listener already gone */
    }
  };
}
