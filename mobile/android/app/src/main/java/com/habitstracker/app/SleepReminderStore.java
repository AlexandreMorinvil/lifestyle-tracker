package com.habitstracker.app;

import android.content.Context;
import android.content.SharedPreferences;

import java.util.Calendar;
import java.util.Collections;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

/**
 * SharedPreferences-backed persistence for Android sleep reminders, logged nights,
 * and pending deep-link actions from BedtimeAlertActivity.
 */
public final class SleepReminderStore {
    private static final String PREFS_NAME = "ht_sleep_reminders";

    private static final String KEY_WIND_DOWN_ENABLED = "wind_down_enabled";
    private static final String KEY_WIND_DOWN_HOUR = "wind_down_hour";
    private static final String KEY_WIND_DOWN_MINUTE = "wind_down_minute";
    private static final String KEY_WIND_DOWN_LEAD_MIN = "wind_down_lead_min";
    private static final String KEY_WIND_DOWN_BODY = "wind_down_body";
    private static final String KEY_IDEAL_BEDTIME = "ideal_bedtime";

    private static final String KEY_BEDTIME_ALERT_ENABLED = "bedtime_alert_enabled";
    private static final String KEY_BEDTIME_ALERT_HOUR = "bedtime_alert_hour";
    private static final String KEY_BEDTIME_ALERT_MINUTE = "bedtime_alert_minute";
    private static final String KEY_BEDTIME_ALERT_LEAD_MIN = "bedtime_alert_lead_min";
    private static final String KEY_BEDTIME_SUBTITLE = "bedtime_subtitle";
    private static final String KEY_GOAL_BEDTIME = "goal_bedtime";

    private static final String KEY_LOGGED_NIGHT_KEYS = "logged_night_keys";
    private static final String KEY_SERVER_URL = "server_url";
    private static final String KEY_API_TOKEN = "api_token";
    private static final String KEY_PENDING_ACTION = "pending_action";
    private static final String KEY_NEXT_WIND_DOWN_AT = "next_wind_down_at";
    private static final String KEY_NEXT_BEDTIME_ALERT_AT = "next_bedtime_alert_at";
    private static final String KEY_SNOOZE_UNTIL_AT = "snooze_until_at";

    private final SharedPreferences prefs;

    public SleepReminderStore(Context context) {
        this.prefs = context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    public boolean isWindDownEnabled() {
        return prefs.getBoolean(KEY_WIND_DOWN_ENABLED, true);
    }

    public int getWindDownHour() {
        return prefs.getInt(KEY_WIND_DOWN_HOUR, 21);
    }

    public int getWindDownMinute() {
        return prefs.getInt(KEY_WIND_DOWN_MINUTE, 30);
    }

    public int getWindDownLeadMin() {
        return prefs.getInt(KEY_WIND_DOWN_LEAD_MIN, 60);
    }

    public String getIdealBedtime() {
        return prefs.getString(KEY_IDEAL_BEDTIME, "22:30");
    }

    public String getWindDownBody() {
        String custom = prefs.getString(KEY_WIND_DOWN_BODY, "");
        if (custom != null && !custom.isEmpty()) return custom;
        return "Try to step away from screens soon — your ideal bedtime is " + getIdealBedtime() + ".";
    }

    public boolean isBedtimeAlertEnabled() {
        return prefs.getBoolean(KEY_BEDTIME_ALERT_ENABLED, true);
    }

    public int getBedtimeAlertHour() {
        return prefs.getInt(KEY_BEDTIME_ALERT_HOUR, 22);
    }

    public int getBedtimeAlertMinute() {
        return prefs.getInt(KEY_BEDTIME_ALERT_MINUTE, 55);
    }

    public int getBedtimeAlertLeadMin() {
        return prefs.getInt(KEY_BEDTIME_ALERT_LEAD_MIN, 5);
    }

    public String getGoalBedtime() {
        return prefs.getString(KEY_GOAL_BEDTIME, "23:00");
    }

    public String getBedtimeSubtitle() {
        String custom = prefs.getString(KEY_BEDTIME_SUBTITLE, "");
        if (custom != null && !custom.isEmpty()) return custom;
        return "Goal bedtime: " + getGoalBedtime();
    }

    public String getServerUrl() {
        return prefs.getString(KEY_SERVER_URL, "");
    }

    public String getApiToken() {
        return prefs.getString(KEY_API_TOKEN, "");
    }

    public long getNextWindDownAt() {
        return prefs.getLong(KEY_NEXT_WIND_DOWN_AT, 0L);
    }

    public void setNextWindDownAt(long millis) {
        prefs.edit().putLong(KEY_NEXT_WIND_DOWN_AT, millis).apply();
    }

    public long getNextBedtimeAlertAt() {
        return prefs.getLong(KEY_NEXT_BEDTIME_ALERT_AT, 0L);
    }

    public void setNextBedtimeAlertAt(long millis) {
        prefs.edit().putLong(KEY_NEXT_BEDTIME_ALERT_AT, millis).apply();
    }

    public long getSnoozeUntilAt() {
        return prefs.getLong(KEY_SNOOZE_UNTIL_AT, 0L);
    }

    public void setSnoozeUntilAt(long millis) {
        prefs.edit().putLong(KEY_SNOOZE_UNTIL_AT, millis).apply();
    }

    public void saveConfig(
        boolean windDownEnabled,
        int windDownHour,
        int windDownMinute,
        int windDownLeadMin,
        String windDownBody,
        String idealBedtime,
        boolean bedtimeAlertEnabled,
        int bedtimeAlertHour,
        int bedtimeAlertMinute,
        int bedtimeAlertLeadMin,
        String bedtimeSubtitle,
        String goalBedtime,
        Set<String> loggedNightKeys,
        String serverUrl,
        String apiToken
    ) {
        SharedPreferences.Editor ed = prefs.edit();
        ed.putBoolean(KEY_WIND_DOWN_ENABLED, windDownEnabled);
        ed.putInt(KEY_WIND_DOWN_HOUR, windDownHour);
        ed.putInt(KEY_WIND_DOWN_MINUTE, windDownMinute);
        ed.putInt(KEY_WIND_DOWN_LEAD_MIN, windDownLeadMin);
        ed.putString(KEY_WIND_DOWN_BODY, windDownBody != null ? windDownBody : "");
        ed.putString(KEY_IDEAL_BEDTIME, idealBedtime != null ? idealBedtime : "22:30");

        ed.putBoolean(KEY_BEDTIME_ALERT_ENABLED, bedtimeAlertEnabled);
        ed.putInt(KEY_BEDTIME_ALERT_HOUR, bedtimeAlertHour);
        ed.putInt(KEY_BEDTIME_ALERT_MINUTE, bedtimeAlertMinute);
        ed.putInt(KEY_BEDTIME_ALERT_LEAD_MIN, bedtimeAlertLeadMin);
        ed.putString(KEY_BEDTIME_SUBTITLE, bedtimeSubtitle != null ? bedtimeSubtitle : "");
        ed.putString(KEY_GOAL_BEDTIME, goalBedtime != null ? goalBedtime : "23:00");

        ed.putStringSet(KEY_LOGGED_NIGHT_KEYS, new HashSet<>(loggedNightKeys != null ? loggedNightKeys : Collections.emptySet()));
        ed.putString(KEY_SERVER_URL, serverUrl != null ? serverUrl.trim() : "");
        ed.putString(KEY_API_TOKEN, apiToken != null ? apiToken.trim() : "");
        ed.apply();
    }

    public boolean isNightLogged(String nightKey) {
        if (nightKey == null || nightKey.isEmpty()) return false;
        Set<String> keys = prefs.getStringSet(KEY_LOGGED_NIGHT_KEYS, Collections.emptySet());
        return keys != null && keys.contains(nightKey);
    }

    public void markNightLogged(String nightKey) {
        if (nightKey == null || nightKey.isEmpty()) return;
        Set<String> existing = prefs.getStringSet(KEY_LOGGED_NIGHT_KEYS, Collections.emptySet());
        Set<String> next = new HashSet<>(existing != null ? existing : Collections.emptySet());
        next.add(nightKey);
        prefs.edit().putStringSet(KEY_LOGGED_NIGHT_KEYS, next).apply();
    }

    public void setPendingAction(String action) {
        if (action == null || action.isEmpty()) {
            prefs.edit().remove(KEY_PENDING_ACTION).apply();
        } else {
            prefs.edit().putString(KEY_PENDING_ACTION, action).apply();
        }
    }

    public String consumePendingAction() {
        String action = prefs.getString(KEY_PENDING_ACTION, "");
        if (action != null && !action.isEmpty()) {
            prefs.edit().remove(KEY_PENDING_ACTION).apply();
            return action;
        }
        return null;
    }

    /**
     * Matches the web app's night-key convention (assisted.js / stats.js):
     * times before noon (00:00..11:59) belong to the previous calendar day's night.
     */
    public static String nightKeyForCalendar(Calendar cal) {
        Calendar copy = (Calendar) cal.clone();
        if (copy.get(Calendar.HOUR_OF_DAY) < 12) {
            copy.add(Calendar.DAY_OF_MONTH, -1);
        }
        return String.format(
            Locale.US,
            "%04d-%02d-%02d",
            copy.get(Calendar.YEAR),
            copy.get(Calendar.MONTH) + 1,
            copy.get(Calendar.DAY_OF_MONTH)
        );
    }
}
