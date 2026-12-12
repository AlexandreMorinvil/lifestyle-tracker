// @ts-check
// Centralized registry of Android permissions requested by each feature of Lifestyle Assistant.
// Pure module (no DOM/Capacitor access) so it can be shared and unit-tested.

/**
 * One Android permission a feature needs.
 * @typedef {object} PermissionDef
 * @property {string} id
 * @property {string} label
 * @property {string} description
 * @property {string} statusKey Field of the native status object that is true when the permission is granted.
 * @property {string} action Native action that requests or opens the setting.
 * @property {string} actionLabelWhenDenied
 * @property {string | null} actionLabelWhenGranted `null` hides the button once granted.
 */

/**
 * The permissions of one feature.
 * @typedef {object} PermissionGroup
 * @property {string} id
 * @property {string} title
 * @property {string} icon
 * @property {string} description
 * @property {string} settingsHref
 * @property {string} settingsLabel
 * @property {readonly PermissionDef[]} permissions
 */

/**
 * A group checked against the live status, from `evaluatePermissionGroup()`.
 * @typedef {PermissionGroup & { items: (PermissionDef & { granted: boolean })[], grantedCount: number,
 *   missingCount: number, totalCount: number, allGranted: boolean }} EvaluatedPermissionGroup
 */

/** @typedef {Record<string, unknown>} NativePermissionStatus Status flags reported by the Android plugin. */

/** @type {readonly PermissionGroup[]} */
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

/**
 * @param {readonly PermissionGroup[] | unknown} [groups]
 * @returns {readonly PermissionGroup[]} An empty list when `groups` is not an array.
 */
export function listPermissionGroups(groups = ANDROID_PERMISSION_GROUPS) {
  return Array.isArray(groups) ? groups : [];
}

/**
 * @param {string} groupId
 * @param {readonly PermissionGroup[]} [groups]
 * @returns {PermissionGroup | null}
 */
export function getPermissionGroup(groupId, groups = ANDROID_PERMISSION_GROUPS) {
  return listPermissionGroups(groups).find((g) => g.id === groupId) || null;
}

/**
 * Evaluates a single feature permission group against a live native status object.
 * @param {PermissionGroup} group
 * @param {NativePermissionStatus | null} [status]
 * @returns {EvaluatedPermissionGroup}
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
 * @param {NativePermissionStatus | null} [status]
 * @param {readonly PermissionGroup[]} [groups]
 * @returns {{ groups: EvaluatedPermissionGroup[], uniqueIds: string[], grantedCount: number, missingCount: number,
 *   totalCount: number, allGranted: boolean }}
 */
export function summarizeAndroidPermissions(status = {}, groups = ANDROID_PERMISSION_GROUPS) {
  const evaluatedGroups = listPermissionGroups(groups).map((g) => evaluatePermissionGroup(g, status));
  /** @type {Map<string, boolean>} */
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
