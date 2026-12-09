package com.habitstracker.app;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.lang.ref.WeakReference;
import java.util.HashSet;
import java.util.Set;

/**
 * Capacitor native bridge for Android sleep reminders:
 * - Screen wind-down notification (1h before ideal bedtime)
 * - Full-screen bedtime alert (5m before goal bedtime, only if screen is on and bedtime unlogged)
 */
@CapacitorPlugin(
    name = "SleepReminder",
    permissions = {
        @Permission(
            alias = "notifications",
            strings = { Manifest.permission.POST_NOTIFICATIONS }
        )
    }
)
public class SleepReminderPlugin extends Plugin {
    private static WeakReference<SleepReminderPlugin> activeInstance = new WeakReference<>(null);

    @Override
    public void load() {
        super.load();
        activeInstance = new WeakReference<>(this);
        SleepReminderScheduler.ensureNotificationChannels(getContext());
    }

    @Override
    protected void handleOnDestroy() {
        SleepReminderPlugin current = activeInstance.get();
        if (current == this) {
            activeInstance = new WeakReference<>(null);
        }
        super.handleOnDestroy();
    }

    public static void dispatchAction(String action) {
        if (action == null || action.isEmpty()) return;
        SleepReminderPlugin plugin = activeInstance.get();
        if (plugin == null) return;
        JSObject payload = new JSObject();
        payload.put("action", action);
        plugin.notifyListeners("sleepAction", payload);
    }

    @PluginMethod
    public void syncConfig(PluginCall call) {
        Context ctx = getContext();
        SleepReminderStore store = new SleepReminderStore(ctx);

        boolean windDownEnabled = Boolean.TRUE.equals(call.getBoolean("windDownEnabled", true));
        int windDownHour = call.getInt("windDownHour", 21);
        int windDownMinute = call.getInt("windDownMinute", 30);
        int windDownLeadMin = call.getInt("windDownLeadMin", 60);
        String windDownBody = call.getString("windDownBody", "");
        String idealBedtime = call.getString("idealBedtime", "22:30");

        boolean bedtimeAlertEnabled = Boolean.TRUE.equals(call.getBoolean("bedtimeAlertEnabled", true));
        int bedtimeAlertHour = call.getInt("bedtimeAlertHour", 22);
        int bedtimeAlertMinute = call.getInt("bedtimeAlertMinute", 55);
        int bedtimeAlertLeadMin = call.getInt("bedtimeAlertLeadMin", 5);
        String bedtimeSubtitle = call.getString("bedtimeSubtitle", "");
        String goalBedtime = call.getString("goalBedtime", "23:00");

        String serverUrl = call.getString("serverUrl", "");
        String apiToken = call.getString("apiToken", "");

        Set<String> loggedNightKeys = new HashSet<>();
        JSArray arr = call.getArray("loggedNightKeys");
        if (arr != null) {
            for (int i = 0; i < arr.length(); i++) {
                String k = arr.optString(i, "").trim();
                if (!k.isEmpty()) loggedNightKeys.add(k);
            }
        }

        store.saveConfig(
            windDownEnabled,
            windDownHour,
            windDownMinute,
            windDownLeadMin,
            windDownBody,
            idealBedtime,
            bedtimeAlertEnabled,
            bedtimeAlertHour,
            bedtimeAlertMinute,
            bedtimeAlertLeadMin,
            bedtimeSubtitle,
            goalBedtime,
            loggedNightKeys,
            serverUrl,
            apiToken
        );

        SleepReminderScheduler.rescheduleAll(ctx);
        call.resolve(buildStatusObject(ctx, store));
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        Context ctx = getContext();
        SleepReminderStore store = new SleepReminderStore(ctx);
        call.resolve(buildStatusObject(ctx, store));
    }

    @PluginMethod
    public void requestNotificationPermission(PluginCall call) {
        Context ctx = getContext();
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            if (!SleepReminderReceiver.hasNotificationPermission(ctx)) {
                openAppNotificationSettings(ctx);
            }
            call.resolve(buildStatusObject(ctx, new SleepReminderStore(ctx)));
            return;
        }

        if (getPermissionState("notifications") == PermissionState.GRANTED) {
            call.resolve(buildStatusObject(ctx, new SleepReminderStore(ctx)));
            return;
        }

        requestPermissionForAlias("notifications", call, "notificationPermissionCallback");
    }

    @PermissionCallback
    private void notificationPermissionCallback(PluginCall call) {
        Context ctx = getContext();
        call.resolve(buildStatusObject(ctx, new SleepReminderStore(ctx)));
    }

    @PluginMethod
    public void openNotificationSettings(PluginCall call) {
        openAppNotificationSettings(getContext());
        call.resolve();
    }

    @PluginMethod
    public void openOverlaySettings(PluginCall call) {
        Context ctx = getContext();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            Intent intent = new Intent(
                Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                Uri.parse("package:" + ctx.getPackageName())
            );
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(intent);
        }
        call.resolve();
    }

    @PluginMethod
    public void openExactAlarmSettings(PluginCall call) {
        Context ctx = getContext();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            Intent intent = new Intent(
                Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM,
                Uri.parse("package:" + ctx.getPackageName())
            );
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(intent);
        }
        call.resolve();
    }

    @PluginMethod
    public void consumePendingAction(PluginCall call) {
        SleepReminderStore store = new SleepReminderStore(getContext());
        String action = store.consumePendingAction();
        JSObject res = new JSObject();
        res.put("action", action);
        call.resolve(res);
    }

    @PluginMethod
    public void testWindDown(PluginCall call) {
        Context ctx = getContext();
        SleepReminderStore store = new SleepReminderStore(ctx);
        boolean permitted = SleepReminderReceiver.hasNotificationPermission(ctx);
        if (permitted) {
            SleepReminderReceiver.showWindDownNotification(ctx, store);
        }
        JSObject res = new JSObject();
        res.put("sent", permitted);
        call.resolve(res);
    }

    @PluginMethod
    public void testBedtimeAlert(PluginCall call) {
        Context ctx = getContext();
        int delaySec = call.getInt("delaySec", 0);
        if (delaySec > 0) {
            long triggerAt = SleepReminderScheduler.scheduleTestBedtimeAlert(ctx, delaySec);
            JSObject res = new JSObject();
            res.put("scheduled", true);
            res.put("triggerAt", triggerAt);
            call.resolve(res);
            return;
        }

        Intent alertIntent = new Intent(ctx, BedtimeAlertActivity.class);
        alertIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        ctx.startActivity(alertIntent);
        JSObject res = new JSObject();
        res.put("opened", true);
        call.resolve(res);
    }

    private void openAppNotificationSettings(Context ctx) {
        Intent intent = new Intent();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            intent.setAction(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
            intent.putExtra(Settings.EXTRA_APP_PACKAGE, ctx.getPackageName());
        } else {
            intent.setAction(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
            intent.setData(Uri.parse("package:" + ctx.getPackageName()));
        }
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        ctx.startActivity(intent);
    }

    private JSObject buildStatusObject(Context ctx, SleepReminderStore store) {
        JSObject obj = new JSObject();
        obj.put("notificationsGranted", SleepReminderReceiver.hasNotificationPermission(ctx));
        obj.put("overlayGranted", SleepReminderReceiver.canDrawOverlays(ctx));
        obj.put("exactAlarmsGranted", SleepReminderScheduler.canScheduleExactAlarms(ctx));
        obj.put("sdkInt", Build.VERSION.SDK_INT);
        obj.put("nextWindDownAt", store.getNextWindDownAt());
        obj.put("nextBedtimeAlertAt", store.getNextBedtimeAlertAt());
        obj.put("snoozeUntilAt", store.getSnoozeUntilAt());
        return obj;
    }
}
