// Android Capacitor bridge for native sleep reminders (safe no-op in regular browsers).
import * as R from '../shared/reminders.js';
import { getConnectionConfig, isCapacitorNative } from './config.js';

const PREFS_KEY = 'ht.androidReminders';

function getPlugin() {
  if (!isCapacitorNative()) return null;
  return window.Capacitor?.Plugins?.SleepReminder || null;
}

export function isAndroidRemindersSupported() {
  return Boolean(getPlugin());
}

export function getReminderPrefs() {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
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
  const loggedNightKeys = R.recentLoggedBedtimeKeys(entries);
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

      loggedNightKeys,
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

export function onAndroidSleepAction(callback) {
  const plugin = getPlugin();
  if (!plugin || typeof plugin.addListener !== 'function') return () => {};
  let handle = null;
  Promise.resolve(plugin.addListener('sleepAction', (payload) => {
    if (payload?.action) callback(payload.action);
  })).then((h) => { handle = h; }).catch(() => {});
  return () => {
    try { handle?.remove?.(); } catch {}
  };
}
