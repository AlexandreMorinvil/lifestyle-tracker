package com.lifestyleassistant.app;

import android.Manifest;
import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Calendar;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Receives scheduled sleep reminder alarms as well as boot / time-change broadcasts.
 *
 * - Wind-down reminder: posts a gentle notification 1 hour before ideal bedtime (unless already logged).
 * - Full-screen bedtime alert: 5 minutes before goal bedtime, ONLY when the screen is currently on
 *   and tonight's bedtime hasn't been logged yet (including an optional quick server check).
 *   If the screen is off, it stays completely quiet and does not wake the screen.
 */
public class SleepReminderReceiver extends BroadcastReceiver {
    private static final ExecutorService IO_EXECUTOR = Executors.newSingleThreadExecutor();

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;
        String action = intent.getAction();
        if (action == null) return;

        if (
            Intent.ACTION_BOOT_COMPLETED.equals(action)
                || Intent.ACTION_TIME_CHANGED.equals(action)
                || Intent.ACTION_TIMEZONE_CHANGED.equals(action)
                || Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)
                || (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
                    && AlarmManager.ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED.equals(action))
        ) {
            SleepReminderScheduler.rescheduleAll(context);
            return;
        }

        boolean isTest = intent.getBooleanExtra(SleepReminderScheduler.EXTRA_IS_TEST, false);

        if (SleepReminderScheduler.ACTION_WIND_DOWN.equals(action)) {
            if (!isTest) {
                SleepReminderScheduler.rescheduleNextWindDown(context);
            }
            handleWindDown(context.getApplicationContext(), isTest);
            return;
        }

        if (
            SleepReminderScheduler.ACTION_BEDTIME_ALERT.equals(action)
                || SleepReminderScheduler.ACTION_BEDTIME_SNOOZE.equals(action)
        ) {
            if (SleepReminderScheduler.ACTION_BEDTIME_ALERT.equals(action) && !isTest) {
                SleepReminderScheduler.rescheduleNextBedtimeAlert(context);
            }
            if (SleepReminderScheduler.ACTION_BEDTIME_SNOOZE.equals(action)) {
                new SleepReminderStore(context).setSnoozeUntilAt(0L);
            }
            handleBedtimeAlert(context.getApplicationContext(), isTest);
            return;
        }

        if (SleepReminderScheduler.ACTION_SLEEP_GUARD_START.equals(action)) {
            SleepReminderScheduler.rescheduleSleepGuard(context);
            return;
        }

        if (SleepReminderScheduler.ACTION_SLEEP_GUARD_STOP.equals(action)) {
            SleepReminderScheduler.stopSleepGuardService(context);
            SleepReminderScheduler.rescheduleSleepGuard(context);
        }
    }

    private void handleWindDown(Context appContext, boolean isTest) {
        SleepReminderStore store = new SleepReminderStore(appContext);
        if (!isTest && !store.isWindDownEnabled()) return;

        String nightKey = SleepReminderStore.nightKeyForCalendar(Calendar.getInstance());
        if (!isTest && store.isNightLogged(nightKey)) return;

        if (isTest || store.getServerUrl().isEmpty()) {
            showWindDownNotification(appContext, store);
            return;
        }

        final PendingResult pendingResult = goAsync();
        IO_EXECUTOR.execute(() -> {
            try {
                if (isRemoteBedtimeLogged(store, nightKey)) {
                    store.markNightLogged(nightKey);
                    return;
                }
                showWindDownNotification(appContext, store);
            } finally {
                pendingResult.finish();
            }
        });
    }

    private void handleBedtimeAlert(Context appContext, boolean isTest) {
        SleepReminderStore store = new SleepReminderStore(appContext);
        if (!isTest && !store.isBedtimeAlertEnabled()) return;

        // Core requirement: if the device screen is already off, stay quiet and do NOT wake the screen.
        if (!isScreenOn(appContext)) return;

        String nightKey = SleepReminderStore.nightKeyForCalendar(Calendar.getInstance());
        if (!isTest && store.isNightLogged(nightKey)) return;

        if (isTest || store.getServerUrl().isEmpty()) {
            triggerBedtimeAlertScreen(appContext, store);
            return;
        }

        final PendingResult pendingResult = goAsync();
        IO_EXECUTOR.execute(() -> {
            try {
                if (isRemoteBedtimeLogged(store, nightKey)) {
                    store.markNightLogged(nightKey);
                    SleepReminderScheduler.cancelSnooze(appContext);
                    return;
                }
                // Re-check in case the user turned off the screen during the network check.
                if (!isScreenOn(appContext)) return;
                triggerBedtimeAlertScreen(appContext, store);
            } finally {
                pendingResult.finish();
            }
        });
    }

    public static boolean isScreenOn(Context context) {
        PowerManager pm = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
        if (pm == null) return true;
        return pm.isInteractive();
    }

    public static void showWindDownNotification(Context context, SleepReminderStore store) {
        SleepReminderScheduler.ensureNotificationChannels(context);
        if (!hasNotificationPermission(context)) return;

        Intent openIntent = new Intent(context, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent contentIntent = PendingIntent.getActivity(context, 4201, openIntent, flags);

        String body = store.getWindDownBody();

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, SleepReminderScheduler.CHANNEL_WIND_DOWN)
            .setSmallIcon(R.drawable.ic_stat_sleep)
            .setContentTitle("Time to wind down")
            .setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setAutoCancel(true)
            .setContentIntent(contentIntent);

        NotificationManagerCompat.from(context).notify(SleepReminderScheduler.NOTIF_ID_WIND_DOWN, builder.build());
    }

    public static void triggerBedtimeAlertScreen(Context context, SleepReminderStore store) {
        if (canDrawOverlays(context)) {
            Intent alertIntent = new Intent(context, BedtimeAlertActivity.class);
            alertIntent.addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK
                    | Intent.FLAG_ACTIVITY_CLEAR_TOP
                    | Intent.FLAG_ACTIVITY_SINGLE_TOP
            );
            try {
                context.startActivity(alertIntent);
                return;
            } catch (Exception ignored) {
                // Fall through to silent heads-up notification fallback below.
            }
        }

        // Fallback if "Display over other apps" permission has not been granted yet.
        showBedtimeFallbackNotification(context, store);
    }

    private static void showBedtimeFallbackNotification(Context context, SleepReminderStore store) {
        SleepReminderScheduler.ensureNotificationChannels(context);
        if (!hasNotificationPermission(context)) return;

        Intent openAlert = new Intent(context, BedtimeAlertActivity.class);
        openAlert.addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK
                | Intent.FLAG_ACTIVITY_CLEAR_TOP
                | Intent.FLAG_ACTIVITY_SINGLE_TOP
        );
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent contentIntent = PendingIntent.getActivity(context, 4202, openAlert, flags);

        String goalBedtime = store.getGoalBedtime();
        String body = "Now is the time you've told yourself you would sleep. (Goal: " + goalBedtime + ")";

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, SleepReminderScheduler.CHANNEL_BEDTIME_ALERT)
            .setSmallIcon(R.drawable.ic_stat_sleep)
            .setContentTitle("Bedtime")
            .setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setSilent(false)
            .setSound(null)
            .setVibrate(new long[] { 0, 140, 120, 180 })
            .setAutoCancel(true)
            .setContentIntent(contentIntent);

        NotificationManagerCompat.from(context).notify(SleepReminderScheduler.NOTIF_ID_BEDTIME_FALLBACK, builder.build());
    }

    public static boolean canDrawOverlays(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true;
        return Settings.canDrawOverlays(context);
    }

    public static boolean hasNotificationPermission(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) {
                return false;
            }
        }
        return NotificationManagerCompat.from(context).areNotificationsEnabled();
    }

    /**
     * Quick, best-effort check against the user's configured sync server (2s timeout)
     * so bedtime logged on another device (e.g. PC) suppresses the alert here too.
     */
    private static boolean isRemoteBedtimeLogged(SleepReminderStore store, String nightKey) {
        String baseUrl = store.getServerUrl();
        if (baseUrl == null || baseUrl.isEmpty() || nightKey == null || nightKey.isEmpty()) {
            return false;
        }
        HttpURLConnection conn = null;
        try {
            String normalized = baseUrl.endsWith("/") ? baseUrl.substring(0, baseUrl.length() - 1) : baseUrl;
            URL url = new URL(normalized + "/api/v1/entries/" + nightKey);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(2000);
            conn.setReadTimeout(2000);
            conn.setRequestProperty("Accept", "application/json");
            String token = store.getApiToken();
            if (token != null && !token.isEmpty()) {
                conn.setRequestProperty("Authorization", "Bearer " + token);
            }
            int code = conn.getResponseCode();
            if (code != 200) return false;

            StringBuilder sb = new StringBuilder();
            try (BufferedReader br = new BufferedReader(
                new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8)
            )) {
                String line;
                while ((line = br.readLine()) != null) {
                    sb.append(line);
                }
            }
            JSONObject root = new JSONObject(sb.toString());
            JSONObject data = root.optJSONObject("data");
            if (data == null) return false;
            String bedtime = data.optString("bedtime", "").trim();
            return !bedtime.isEmpty();
        } catch (Exception ignored) {
            return false;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }
}
