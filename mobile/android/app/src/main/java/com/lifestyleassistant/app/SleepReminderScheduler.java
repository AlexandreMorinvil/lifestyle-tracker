package com.lifestyleassistant.app;

import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.PowerManager;

import androidx.core.content.ContextCompat;

import java.util.Calendar;

/**
 * Schedules and cancels Android alarms, notification channels, and the overnight SleepGuardService:
 * 1) Wind-down screen reminder notification (default 60 min before ideal bedtime)
 * 2) Full-screen bedtime alert (default 5 min before goal bedtime)
 * 3) Overnight Sleep Guard window (default Goal bedtime -> 1 hour before Ideal wake-up)
 * 4) Snooze / delayed test alarms
 */
public final class SleepReminderScheduler {
    public static final String ACTION_WIND_DOWN = "com.lifestyleassistant.app.ACTION_WIND_DOWN";
    public static final String ACTION_BEDTIME_ALERT = "com.lifestyleassistant.app.ACTION_BEDTIME_ALERT";
    public static final String ACTION_BEDTIME_SNOOZE = "com.lifestyleassistant.app.ACTION_BEDTIME_SNOOZE";
    public static final String ACTION_SLEEP_GUARD_START = "com.lifestyleassistant.app.ACTION_SLEEP_GUARD_START";
    public static final String ACTION_SLEEP_GUARD_STOP = "com.lifestyleassistant.app.ACTION_SLEEP_GUARD_STOP";
    public static final String EXTRA_IS_TEST = "la_is_test";

    public static final String CHANNEL_WIND_DOWN = "la_wind_down";
    public static final String CHANNEL_BEDTIME_ALERT = "la_bedtime_alert";
    public static final String CHANNEL_SLEEP_GUARD = "la_sleep_guard";

    public static final int NOTIF_ID_WIND_DOWN = 4101;
    public static final int NOTIF_ID_BEDTIME_FALLBACK = 4102;
    public static final int NOTIF_ID_SLEEP_GUARD = 4103;

    private static final int REQ_WIND_DOWN = 4101;
    private static final int REQ_BEDTIME_ALERT = 4102;
    private static final int REQ_BEDTIME_SNOOZE = 4103;
    private static final int REQ_BEDTIME_TEST = 4104;
    private static final int REQ_SLEEP_GUARD_START = 4105;
    private static final int REQ_SLEEP_GUARD_STOP = 4106;

    private SleepReminderScheduler() {}

    public static void ensureNotificationChannels(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;

        NotificationChannel windDown = new NotificationChannel(
            CHANNEL_WIND_DOWN,
            "Screen wind-down reminder",
            NotificationManager.IMPORTANCE_DEFAULT
        );
        windDown.setDescription("Reminds you to step away from screens before your ideal bedtime.");
        nm.createNotificationChannel(windDown);

        NotificationChannel bedtime = new NotificationChannel(
            CHANNEL_BEDTIME_ALERT,
            "Bedtime alert",
            NotificationManager.IMPORTANCE_HIGH
        );
        bedtime.setDescription("Silent bedtime reminder with gentle vibration if full-screen overlay permission is off.");
        bedtime.setSound(null, null);
        bedtime.enableVibration(true);
        bedtime.setVibrationPattern(new long[] { 0, 140, 120, 180 });
        nm.createNotificationChannel(bedtime);

        NotificationChannel guard = new NotificationChannel(
            CHANNEL_SLEEP_GUARD,
            "Overnight sleep guard",
            NotificationManager.IMPORTANCE_LOW
        );
        guard.setDescription("Quiet ongoing indicator shown only during your overnight sleep window.");
        guard.setSound(null, null);
        guard.enableVibration(false);
        nm.createNotificationChannel(guard);
    }

    public static void rescheduleAll(Context context) {
        ensureNotificationChannels(context);
        SleepReminderStore store = new SleepReminderStore(context);
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;

        long nowMs = System.currentTimeMillis();

        // 1) Wind-down notification
        if (store.isWindDownEnabled() && isValidTime(store.getWindDownHour(), store.getWindDownMinute())) {
            long triggerMs = computeNextTriggerMs(store, store.getWindDownHour(), store.getWindDownMinute(), nowMs, true);
            scheduleAlarm(am, triggerMs, buildReceiverPendingIntent(context, ACTION_WIND_DOWN, REQ_WIND_DOWN, false));
            store.setNextWindDownAt(triggerMs);
        } else {
            cancelAlarm(context, am, ACTION_WIND_DOWN, REQ_WIND_DOWN);
            store.setNextWindDownAt(0L);
        }

        // 2) Full-screen bedtime alert
        if (store.isBedtimeAlertEnabled() && isValidTime(store.getBedtimeAlertHour(), store.getBedtimeAlertMinute())) {
            long triggerMs = computeNextTriggerMs(store, store.getBedtimeAlertHour(), store.getBedtimeAlertMinute(), nowMs, true);
            scheduleAlarm(am, triggerMs, buildReceiverPendingIntent(context, ACTION_BEDTIME_ALERT, REQ_BEDTIME_ALERT, false));
            store.setNextBedtimeAlertAt(triggerMs);
        } else {
            cancelAlarm(context, am, ACTION_BEDTIME_ALERT, REQ_BEDTIME_ALERT);
            store.setNextBedtimeAlertAt(0L);
        }

        // If current night is already logged or bedtime alert is disabled, cancel any active snooze.
        String currentNight = SleepReminderStore.nightKeyForCalendar(Calendar.getInstance());
        if (!store.isBedtimeAlertEnabled() || store.isNightLogged(currentNight)) {
            cancelSnooze(context);
        }

        // 3) Overnight Sleep Guard window (runs even when bedtime IS logged!)
        rescheduleSleepGuard(context, am, store, nowMs);
    }

    public static void rescheduleSleepGuard(Context context) {
        ensureNotificationChannels(context);
        SleepReminderStore store = new SleepReminderStore(context);
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        rescheduleSleepGuard(context, am, store, System.currentTimeMillis());
    }

    private static void rescheduleSleepGuard(Context context, AlarmManager am, SleepReminderStore store, long nowMs) {
        boolean valid = store.isSleepGuardEnabled()
            && isValidTime(store.getSleepGuardStartHour(), store.getSleepGuardStartMinute())
            && isValidTime(store.getSleepGuardEndHour(), store.getSleepGuardEndMinute());

        if (!valid) {
            cancelAlarm(context, am, ACTION_SLEEP_GUARD_START, REQ_SLEEP_GUARD_START);
            cancelAlarm(context, am, ACTION_SLEEP_GUARD_STOP, REQ_SLEEP_GUARD_STOP);
            store.setNextSleepGuardStartAt(0L);
            store.setNextSleepGuardStopAt(0L);
            stopSleepGuardService(context);
            return;
        }

        long nextStartMs = computeNextTriggerMs(store, store.getSleepGuardStartHour(), store.getSleepGuardStartMinute(), nowMs, false);
        long nextStopMs = computeNextTriggerMs(store, store.getSleepGuardEndHour(), store.getSleepGuardEndMinute(), nowMs, false);

        scheduleAlarm(am, nextStartMs, buildReceiverPendingIntent(context, ACTION_SLEEP_GUARD_START, REQ_SLEEP_GUARD_START, false));
        scheduleAlarm(am, nextStopMs, buildReceiverPendingIntent(context, ACTION_SLEEP_GUARD_STOP, REQ_SLEEP_GUARD_STOP, false));
        store.setNextSleepGuardStartAt(nextStartMs);
        store.setNextSleepGuardStopAt(nextStopMs);

        // Immediately reconcile live service state with whether we are currently inside the sleep window.
        if (store.isWithinSleepGuardWindow(Calendar.getInstance())) {
            startSleepGuardService(context);
        } else {
            stopSleepGuardService(context);
        }
    }

    public static void startSleepGuardService(Context context) {
        Intent svc = new Intent(context, SleepGuardService.class);
        svc.setAction(SleepGuardService.ACTION_START);
        try {
            ContextCompat.startForegroundService(context, svc);
        } catch (Exception ignored) {
            // Gracefully ignore if OS restricts background FGS start before permissions are granted.
        }
    }

    public static void stopSleepGuardService(Context context) {
        if (!SleepGuardService.isRunning()) return;
        Intent svc = new Intent(context, SleepGuardService.class);
        try {
            context.stopService(svc);
        } catch (Exception ignored) {}
    }

    public static void rescheduleNextWindDown(Context context) {
        SleepReminderStore store = new SleepReminderStore(context);
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;

        if (!store.isWindDownEnabled() || !isValidTime(store.getWindDownHour(), store.getWindDownMinute())) {
            cancelAlarm(context, am, ACTION_WIND_DOWN, REQ_WIND_DOWN);
            store.setNextWindDownAt(0L);
            return;
        }
        long baseMs = System.currentTimeMillis() + 65_000L;
        long triggerMs = computeNextTriggerMs(store, store.getWindDownHour(), store.getWindDownMinute(), baseMs, true);
        scheduleAlarm(am, triggerMs, buildReceiverPendingIntent(context, ACTION_WIND_DOWN, REQ_WIND_DOWN, false));
        store.setNextWindDownAt(triggerMs);
    }

    public static void rescheduleNextBedtimeAlert(Context context) {
        SleepReminderStore store = new SleepReminderStore(context);
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;

        if (!store.isBedtimeAlertEnabled() || !isValidTime(store.getBedtimeAlertHour(), store.getBedtimeAlertMinute())) {
            cancelAlarm(context, am, ACTION_BEDTIME_ALERT, REQ_BEDTIME_ALERT);
            store.setNextBedtimeAlertAt(0L);
            return;
        }
        long baseMs = System.currentTimeMillis() + 65_000L;
        long triggerMs = computeNextTriggerMs(store, store.getBedtimeAlertHour(), store.getBedtimeAlertMinute(), baseMs, true);
        scheduleAlarm(am, triggerMs, buildReceiverPendingIntent(context, ACTION_BEDTIME_ALERT, REQ_BEDTIME_ALERT, false));
        store.setNextBedtimeAlertAt(triggerMs);
    }

    public static long scheduleSnooze(Context context, int minutes) {
        ensureNotificationChannels(context);
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        SleepReminderStore store = new SleepReminderStore(context);
        if (am == null) return 0L;

        long triggerMs = System.currentTimeMillis() + Math.max(1, minutes) * 60_000L;
        PendingIntent pi = buildReceiverPendingIntent(context, ACTION_BEDTIME_SNOOZE, REQ_BEDTIME_SNOOZE, false);
        scheduleAlarm(am, triggerMs, pi);
        store.setSnoozeUntilAt(triggerMs);
        return triggerMs;
    }

    public static void cancelSnooze(Context context) {
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        SleepReminderStore store = new SleepReminderStore(context);
        if (am != null) {
            cancelAlarm(context, am, ACTION_BEDTIME_SNOOZE, REQ_BEDTIME_SNOOZE);
        }
        store.setSnoozeUntilAt(0L);
    }

    public static long scheduleTestBedtimeAlert(Context context, int delaySec) {
        ensureNotificationChannels(context);
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return 0L;

        long triggerMs = System.currentTimeMillis() + Math.max(1, delaySec) * 1000L;
        PendingIntent pi = buildReceiverPendingIntent(context, ACTION_BEDTIME_ALERT, REQ_BEDTIME_TEST, true);
        scheduleAlarm(am, triggerMs, pi);
        return triggerMs;
    }

    public static boolean canScheduleExactAlarms(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return true;
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        return am != null && am.canScheduleExactAlarms();
    }

    public static boolean isBatteryOptimizationIgnored(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true;
        PowerManager pm = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
        return pm != null && pm.isIgnoringBatteryOptimizations(context.getPackageName());
    }

    private static boolean isValidTime(int hour, int minute) {
        return hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59;
    }

    private static long computeNextTriggerMs(
        SleepReminderStore store,
        int hour,
        int minute,
        long nowMs,
        boolean skipLoggedNight
    ) {
        Calendar cal = Calendar.getInstance();
        cal.setTimeInMillis(nowMs);
        cal.set(Calendar.HOUR_OF_DAY, hour);
        cal.set(Calendar.MINUTE, minute);
        cal.set(Calendar.SECOND, 0);
        cal.set(Calendar.MILLISECOND, 0);

        if (cal.getTimeInMillis() <= nowMs + 5_000L) {
            cal.add(Calendar.DAY_OF_MONTH, 1);
        }

        if (skipLoggedNight) {
            String targetNightKey = SleepReminderStore.nightKeyForCalendar(cal);
            if (store.isNightLogged(targetNightKey)) {
                cal.add(Calendar.DAY_OF_MONTH, 1);
            }
        }

        return cal.getTimeInMillis();
    }

    private static PendingIntent buildReceiverPendingIntent(
        Context context,
        String action,
        int requestCode,
        boolean isTest
    ) {
        Intent intent = new Intent(context, SleepReminderReceiver.class);
        intent.setAction(action);
        if (isTest) {
            intent.putExtra(EXTRA_IS_TEST, true);
        }
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        return PendingIntent.getBroadcast(context, requestCode, intent, flags);
    }

    private static void scheduleAlarm(AlarmManager am, long triggerAtMillis, PendingIntent pi) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            if (am.canScheduleExactAlarms()) {
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMillis, pi);
            } else {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMillis, pi);
            }
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMillis, pi);
        } else {
            am.setExact(AlarmManager.RTC_WAKEUP, triggerAtMillis, pi);
        }
    }

    private static void cancelAlarm(Context context, AlarmManager am, String action, int requestCode) {
        Intent intent = new Intent(context, SleepReminderReceiver.class);
        intent.setAction(action);
        int flags = PendingIntent.FLAG_NO_CREATE;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent existing = PendingIntent.getBroadcast(context, requestCode, intent, flags);
        if (existing != null) {
            am.cancel(existing);
            existing.cancel();
        }
    }
}
