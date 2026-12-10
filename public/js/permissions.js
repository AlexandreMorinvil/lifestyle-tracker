// Centralized Android permissions bridge & live status cache (safe no-op in regular browsers).
// Synchronizes Android permission status across feature settings (e.g. Sleep reminders)
// and the centralized Settings -> Android -> Permissions page.
import * as Reminders from './reminders.js';

let cachedStatus = null;
const listeners = new Set();

function emitStatus(status) {
  for (const fn of listeners) {
    try {
      fn(status);
    } catch {
      // Ignore listener errors so other subscribers still receive updates.
    }
  }
}

export function isAndroidPermissionsSupported() {
  return Reminders.isAndroidRemindersSupported();
}

export function getCachedPermissionsStatus() {
  return cachedStatus;
}

export function setCachedPermissionsStatus(status) {
  if (!status || typeof status !== 'object') return cachedStatus;
  cachedStatus = { ...cachedStatus, ...status };
  emitStatus(cachedStatus);
  return cachedStatus;
}

export function onAndroidPermissionsChange(listener) {
  if (typeof listener !== 'function') return () => {};
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Fetches live permission status from all Android native plugins and updates the shared cache.
 */
export async function getAndroidPermissionsStatus() {
  if (!isAndroidPermissionsSupported()) return null;
  const sleepStatus = await Reminders.getAndroidReminderStatus();
  if (!sleepStatus) return cachedStatus;
  return setCachedPermissionsStatus(sleepStatus);
}

/**
 * Triggers the native Android permission prompt or system settings screen for a permission action.
 * Returns the refreshed status when available.
 */
export async function triggerAndroidPermissionAction(action) {
  if (!isAndroidPermissionsSupported()) return null;
  if (action === 'notifications') {
    const res = await Reminders.requestNotificationPermission();
    if (res) setCachedPermissionsStatus(res);
    if (res && !res.notificationsGranted) {
      await Reminders.openNotificationSettings();
    }
    return getAndroidPermissionsStatus();
  }
  if (action === 'overlay') {
    await Reminders.openOverlaySettings();
    return cachedStatus;
  }
  if (action === 'exactAlarms') {
    await Reminders.openExactAlarmSettings();
    return cachedStatus;
  }
  if (action === 'battery') {
    await Reminders.openBatterySettings();
    return cachedStatus;
  }
  return cachedStatus;
}
