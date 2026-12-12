import test from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../../public/shared/permissions.js';
import * as AndroidPermissions from '../../public/js/permissions.js';

test('sleep permission group registers all four Android sleep permissions', () => {
  const sleep = P.getPermissionGroup('sleep');
  assert.ok(sleep);
  assert.equal(sleep.title, 'Sleep');
  assert.equal(sleep.settingsHref, '#/settings/sleep/reminders');
  assert.deepEqual(
    sleep.permissions.map((p) => p.id),
    ['notifications', 'overlay', 'exactAlarms', 'battery'],
  );
  assert.equal(P.getPermissionGroup('unknown'), null);
});

test('evaluatePermissionGroup computes partial, empty, and all-granted states', () => {
  const sleep = P.getPermissionGroup('sleep');

  const empty = P.evaluatePermissionGroup(sleep, {});
  assert.equal(empty.grantedCount, 0);
  assert.equal(empty.missingCount, 4);
  assert.equal(empty.totalCount, 4);
  assert.equal(empty.allGranted, false);

  const partial = P.evaluatePermissionGroup(sleep, {
    notificationsGranted: true,
    overlayGranted: false,
    exactAlarmsGranted: true,
    batteryOptimizationIgnored: false,
  });
  assert.equal(partial.grantedCount, 2);
  assert.equal(partial.missingCount, 2);
  assert.equal(partial.allGranted, false);
  assert.deepEqual(
    partial.items.map((i) => [i.id, i.granted]),
    [
      ['notifications', true],
      ['overlay', false],
      ['exactAlarms', true],
      ['battery', false],
    ],
  );

  const full = P.evaluatePermissionGroup(sleep, {
    notificationsGranted: true,
    overlayGranted: true,
    exactAlarmsGranted: true,
    batteryOptimizationIgnored: true,
  });
  assert.equal(full.grantedCount, 4);
  assert.equal(full.missingCount, 0);
  assert.equal(full.allGranted, true);
});

test('summarizeAndroidPermissions deduplicates shared permissions across multiple feature groups', () => {
  const sleep = P.getPermissionGroup('sleep');
  const mockGroups = [
    sleep,
    {
      id: 'hydration',
      title: 'Hydration',
      icon: 'sparkles',
      description: 'Hydration reminders.',
      permissions: [
        {
          id: 'notifications',
          label: 'Notifications',
          description: 'Used for water reminders.',
          statusKey: 'notificationsGranted',
          action: 'notifications',
        },
        {
          id: 'healthConnect',
          label: 'Health Connect',
          description: 'Sync water intake.',
          statusKey: 'healthConnectGranted',
          action: 'healthConnect',
        },
      ],
    },
  ];

  const summary = P.summarizeAndroidPermissions(
    {
      notificationsGranted: true,
      overlayGranted: true,
      exactAlarmsGranted: false,
      batteryOptimizationIgnored: true,
      healthConnectGranted: false,
    },
    mockGroups,
  );

  assert.equal(summary.groups.length, 2);
  assert.deepEqual(summary.uniqueIds, ['notifications', 'overlay', 'exactAlarms', 'battery', 'healthConnect']);
  assert.equal(summary.totalCount, 5);
  assert.equal(summary.grantedCount, 3);
  assert.equal(summary.missingCount, 2);
  assert.equal(summary.allGranted, false);
});

test('AndroidPermissions client bridge synchronizes status and dispatches actions via Capacitor plugin', async () => {
  const prevWindow = globalThis.window;
  try {
    // Non-native browser environment
    globalThis.window = {};
    assert.equal(AndroidPermissions.isAndroidPermissionsSupported(), false);
    assert.equal(await AndroidPermissions.getAndroidPermissionsStatus(), null);

    // Simulated Capacitor Android environment
    const calls = [];
    let currentStatus = {
      notificationsGranted: false,
      overlayGranted: false,
      exactAlarmsGranted: true,
      batteryOptimizationIgnored: false,
    };

    globalThis.window = {
      Capacitor: {
        isNativePlatform: () => true,
        Plugins: {
          SleepReminder: {
            getStatus: async () => ({ ...currentStatus }),
            requestNotificationPermission: async () => {
              calls.push('requestNotificationPermission');
              currentStatus = { ...currentStatus, notificationsGranted: true };
              return { ...currentStatus };
            },
            openNotificationSettings: async () => {
              calls.push('openNotificationSettings');
            },
            openOverlaySettings: async () => {
              calls.push('openOverlaySettings');
            },
            openExactAlarmSettings: async () => {
              calls.push('openExactAlarmSettings');
            },
            openBatterySettings: async () => {
              calls.push('openBatterySettings');
            },
          },
        },
      },
    };

    assert.equal(AndroidPermissions.isAndroidPermissionsSupported(), true);

    const observed = [];
    const unsubscribe = AndroidPermissions.onAndroidPermissionsChange((st) => observed.push({ ...st }));

    const initial = await AndroidPermissions.getAndroidPermissionsStatus();
    assert.equal(initial.notificationsGranted, false);
    assert.equal(AndroidPermissions.getCachedPermissionsStatus().exactAlarmsGranted, true);

    const afterNotif = await AndroidPermissions.triggerAndroidPermissionAction('notifications');
    assert.equal(afterNotif.notificationsGranted, true);
    assert.deepEqual(calls, ['requestNotificationPermission']);

    await AndroidPermissions.triggerAndroidPermissionAction('overlay');
    await AndroidPermissions.triggerAndroidPermissionAction('exactAlarms');
    await AndroidPermissions.triggerAndroidPermissionAction('battery');
    assert.deepEqual(calls, [
      'requestNotificationPermission',
      'openOverlaySettings',
      'openExactAlarmSettings',
      'openBatterySettings',
    ]);
    assert.ok(observed.length >= 2);
    assert.equal(observed.at(-1).notificationsGranted, true);
    unsubscribe();
  } finally {
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
  }
});
