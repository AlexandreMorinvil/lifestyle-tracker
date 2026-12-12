// Centralized registry of Android permissions requested by each feature of Lifestyle Assistant.
// Pure module (no DOM/Capacitor access) so it can be shared and unit-tested.

export const ANDROID_PERMISSION_GROUPS = Object.freeze([
  Object.freeze({
    id: 'sleep',
    title: 'Sleep',
    icon: 'moon',
    description:
      'Used by Android screen wind-down notifications, full-screen bedtime alerts, and overnight Sleep Guard.',
    settingsHref: '#/settings/sleep/reminders',
    settingsLabel: 'Sleep reminders',
    permissions: Object.freeze([
      Object.freeze({
        id: 'notifications',
        label: 'Notifications',
        description: 'Required for the screen wind-down reminder and overnight sleep guard indicator.',
        statusKey: 'notificationsGranted',
        action: 'notifications',
        actionLabelWhenDenied: 'Allow',
        actionLabelWhenGranted: null,
      }),
      Object.freeze({
        id: 'overlay',
        label: 'Display over other apps',
        description: 'Allows the bedtime alert and overnight sleep guard to appear on wake & unlock.',
        statusKey: 'overlayGranted',
        action: 'overlay',
        actionLabelWhenDenied: 'Enable',
        actionLabelWhenGranted: 'Settings',
      }),
      Object.freeze({
        id: 'exactAlarms',
        label: 'Exact alarms',
        description: 'Ensures reminders and overnight sleep guard start right on time.',
        statusKey: 'exactAlarmsGranted',
        action: 'exactAlarms',
        actionLabelWhenDenied: 'Enable',
        actionLabelWhenGranted: null,
      }),
      Object.freeze({
        id: 'battery',
        label: 'Unrestricted battery',
        description: 'Recommended so Android does not pause overnight sleep guard in the middle of the night.',
        statusKey: 'batteryOptimizationIgnored',
        action: 'battery',
        actionLabelWhenDenied: 'Enable',
        actionLabelWhenGranted: 'Settings',
      }),
    ]),
  }),
]);

export function listPermissionGroups(groups = ANDROID_PERMISSION_GROUPS) {
  return Array.isArray(groups) ? groups : [];
}

export function getPermissionGroup(groupId, groups = ANDROID_PERMISSION_GROUPS) {
  return listPermissionGroups(groups).find((g) => g.id === groupId) || null;
}

/**
 * Evaluates a single feature permission group against a live native status object.
 */
export function evaluatePermissionGroup(group, status = {}) {
  const safeStatus = status && typeof status === 'object' ? status : {};
  const perms = Array.isArray(group?.permissions) ? group.permissions : [];
  const items = perms.map((perm) => ({
    ...perm,
    granted: Boolean(safeStatus[perm.statusKey]),
  }));
  const grantedCount = items.filter((item) => item.granted).length;
  const totalCount = items.length;
  const missingCount = totalCount - grantedCount;

  return {
    ...group,
    items,
    grantedCount,
    missingCount,
    totalCount,
    allGranted: totalCount > 0 && missingCount === 0,
  };
}

/**
 * Evaluates all registered feature permission groups and computes deduplicated
 * overall counts across unique Android permissions.
 */
export function summarizeAndroidPermissions(status = {}, groups = ANDROID_PERMISSION_GROUPS) {
  const evaluatedGroups = listPermissionGroups(groups).map((g) => evaluatePermissionGroup(g, status));
  const uniqueStatusById = new Map();

  for (const group of evaluatedGroups) {
    for (const item of group.items) {
      if (!uniqueStatusById.has(item.id)) {
        uniqueStatusById.set(item.id, item.granted);
      } else if (item.granted) {
        uniqueStatusById.set(item.id, true);
      }
    }
  }

  const uniqueIds = [...uniqueStatusById.keys()];
  const totalCount = uniqueIds.length;
  const grantedCount = [...uniqueStatusById.values()].filter(Boolean).length;
  const missingCount = totalCount - grantedCount;

  return {
    groups: evaluatedGroups,
    uniqueIds,
    grantedCount,
    missingCount,
    totalCount,
    allGranted: totalCount > 0 && missingCount === 0,
  };
}
