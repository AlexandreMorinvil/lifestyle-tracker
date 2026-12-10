package com.lifestyleassistant.app;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Calendar;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * SharedPreferences-backed persistence for Android sleep reminders, overnight Sleep Guard,
 * logged night bedtimes, logged morning wakes, and pending screen-session events.
 */
public final class SleepReminderStore {
    private static final String PREFS_NAME = "la_sleep_reminders";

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

    private static final String KEY_SLEEP_GUARD_ENABLED = "sleep_guard_enabled";
    private static final String KEY_SLEEP_GUARD_START_HOUR = "sleep_guard_start_hour";
    private static final String KEY_SLEEP_GUARD_START_MINUTE = "sleep_guard_start_minute";
    private static final String KEY_SLEEP_GUARD_END_HOUR = "sleep_guard_end_hour";
    private static final String KEY_SLEEP_GUARD_END_MINUTE = "sleep_guard_end_minute";
    private static final String KEY_NEXT_SLEEP_GUARD_START_AT = "next_sleep_guard_start_at";
    private static final String KEY_NEXT_SLEEP_GUARD_STOP_AT = "next_sleep_guard_stop_at";

    private static final String KEY_LOGGED_NIGHT_KEYS = "logged_night_keys";
    private static final String KEY_LOGGED_NIGHT_BEDTIMES = "logged_night_bedtimes_json";
    private static final String KEY_LOGGED_MORNING_WAKES = "logged_morning_wakes";
    private static final String KEY_PENDING_SLEEP_EVENTS = "pending_sleep_events_json";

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

    public boolean isSleepGuardEnabled() {
        return prefs.getBoolean(KEY_SLEEP_GUARD_ENABLED, true);
    }

    public int getSleepGuardStartHour() {
        return prefs.getInt(KEY_SLEEP_GUARD_START_HOUR, 23);
    }

    public int getSleepGuardStartMinute() {
        return prefs.getInt(KEY_SLEEP_GUARD_START_MINUTE, 0);
    }

    public int getSleepGuardEndHour() {
        return prefs.getInt(KEY_SLEEP_GUARD_END_HOUR, 4);
    }

    public int getSleepGuardEndMinute() {
        return prefs.getInt(KEY_SLEEP_GUARD_END_MINUTE, 30);
    }

    public String getSleepGuardEndFormatted() {
        return String.format(Locale.US, "%02d:%02d", getSleepGuardEndHour(), getSleepGuardEndMinute());
    }

    public long getNextSleepGuardStartAt() {
        return prefs.getLong(KEY_NEXT_SLEEP_GUARD_START_AT, 0L);
    }

    public void setNextSleepGuardStartAt(long millis) {
        prefs.edit().putLong(KEY_NEXT_SLEEP_GUARD_START_AT, millis).apply();
    }

    public long getNextSleepGuardStopAt() {
        return prefs.getLong(KEY_NEXT_SLEEP_GUARD_STOP_AT, 0L);
    }

    public void setNextSleepGuardStopAt(long millis) {
        prefs.edit().putLong(KEY_NEXT_SLEEP_GUARD_STOP_AT, millis).apply();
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
        boolean sleepGuardEnabled,
        int sleepGuardStartHour,
        int sleepGuardStartMinute,
        int sleepGuardEndHour,
        int sleepGuardEndMinute,
        Map<String, String> loggedNightBedtimes,
        Set<String> loggedMorningWakes,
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

        ed.putBoolean(KEY_SLEEP_GUARD_ENABLED, sleepGuardEnabled);
        ed.putInt(KEY_SLEEP_GUARD_START_HOUR, sleepGuardStartHour);
        ed.putInt(KEY_SLEEP_GUARD_START_MINUTE, sleepGuardStartMinute);
        ed.putInt(KEY_SLEEP_GUARD_END_HOUR, sleepGuardEndHour);
        ed.putInt(KEY_SLEEP_GUARD_END_MINUTE, sleepGuardEndMinute);

        JSONObject mapObj = new JSONObject();
        Set<String> keys = new HashSet<>();
        if (loggedNightBedtimes != null) {
            for (Map.Entry<String, String> entry : loggedNightBedtimes.entrySet()) {
                if (entry.getKey() != null && entry.getValue() != null && !entry.getValue().trim().isEmpty()) {
                    try {
                        mapObj.put(entry.getKey(), entry.getValue().trim());
                        keys.add(entry.getKey());
                    } catch (Exception ignored) {}
                }
            }
        }
        ed.putString(KEY_LOGGED_NIGHT_BEDTIMES, mapObj.toString());
        ed.putStringSet(KEY_LOGGED_NIGHT_KEYS, keys);
        ed.putStringSet(
            KEY_LOGGED_MORNING_WAKES,
            new HashSet<>(loggedMorningWakes != null ? loggedMorningWakes : Collections.emptySet())
        );

        ed.putString(KEY_SERVER_URL, serverUrl != null ? serverUrl.trim() : "");
        ed.putString(KEY_API_TOKEN, apiToken != null ? apiToken.trim() : "");
        ed.apply();
    }

    public Map<String, String> getLoggedNightBedtimes() {
        Map<String, String> out = new HashMap<>();
        String raw = prefs.getString(KEY_LOGGED_NIGHT_BEDTIMES, "");
        if (raw != null && !raw.isEmpty()) {
            try {
                JSONObject obj = new JSONObject(raw);
                Iterator<String> it = obj.keys();
                while (it.hasNext()) {
                    String k = it.next();
                    String v = obj.optString(k, "").trim();
                    if (!v.isEmpty()) out.put(k, v);
                }
            } catch (Exception ignored) {}
        }
        return out;
    }

    public String getLoggedBedtime(String nightKey) {
        if (nightKey == null || nightKey.isEmpty()) return null;
        return getLoggedNightBedtimes().get(nightKey);
    }

    public boolean isNightLogged(String nightKey) {
        if (nightKey == null || nightKey.isEmpty()) return false;
        if (getLoggedBedtime(nightKey) != null) return true;
        Set<String> keys = prefs.getStringSet(KEY_LOGGED_NIGHT_KEYS, Collections.emptySet());
        return keys != null && keys.contains(nightKey);
    }

    public void setLoggedBedtime(String nightKey, String bedtimeHHMM) {
        if (nightKey == null || nightKey.isEmpty()) return;
        Map<String, String> map = getLoggedNightBedtimes();
        if (bedtimeHHMM != null && !bedtimeHHMM.trim().isEmpty()) {
            map.put(nightKey, bedtimeHHMM.trim());
        }
        JSONObject obj = new JSONObject();
        Set<String> keys = new HashSet<>();
        for (Map.Entry<String, String> e : map.entrySet()) {
            try {
                obj.put(e.getKey(), e.getValue());
                keys.add(e.getKey());
            } catch (Exception ignored) {}
        }
        prefs.edit()
            .putString(KEY_LOGGED_NIGHT_BEDTIMES, obj.toString())
            .putStringSet(KEY_LOGGED_NIGHT_KEYS, keys)
            .apply();
    }

    public void markNightLogged(String nightKey) {
        if (nightKey == null || nightKey.isEmpty()) return;
        Set<String> existing = prefs.getStringSet(KEY_LOGGED_NIGHT_KEYS, Collections.emptySet());
        Set<String> next = new HashSet<>(existing != null ? existing : Collections.emptySet());
        next.add(nightKey);
        prefs.edit().putStringSet(KEY_LOGGED_NIGHT_KEYS, next).apply();
    }

    public boolean isMorningWakeLogged(String morningKey) {
        if (morningKey == null || morningKey.isEmpty()) return false;
        Set<String> wakes = prefs.getStringSet(KEY_LOGGED_MORNING_WAKES, Collections.emptySet());
        return wakes != null && wakes.contains(morningKey);
    }

    public synchronized void enqueuePendingSleepEvent(JSONObject eventObj) {
        if (eventObj == null) return;
        JSONArray arr = getPendingSleepEventsArray();
        arr.put(eventObj);
        // Keep queue bounded defensively.
        while (arr.length() > 50) {
            arr.remove(0);
        }
        prefs.edit().putString(KEY_PENDING_SLEEP_EVENTS, arr.toString()).apply();
    }

    public synchronized JSONArray getPendingSleepEventsArray() {
        String raw = prefs.getString(KEY_PENDING_SLEEP_EVENTS, "");
        if (raw != null && !raw.isEmpty()) {
            try {
                return new JSONArray(raw);
            } catch (Exception ignored) {}
        }
        return new JSONArray();
    }

    public synchronized JSONArray consumePendingSleepEvents() {
        JSONArray arr = getPendingSleepEventsArray();
        prefs.edit().remove(KEY_PENDING_SLEEP_EVENTS).apply();
        return arr;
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

    public boolean isWithinSleepGuardWindow(Calendar now) {
        if (!isSleepGuardEnabled()) return false;
        int nowMin = now.get(Calendar.HOUR_OF_DAY) * 60 + now.get(Calendar.MINUTE);
        int startMin = getSleepGuardStartHour() * 60 + getSleepGuardStartMinute();
        int endMin = getSleepGuardEndHour() * 60 + getSleepGuardEndMinute();
        if (startMin == endMin) return false;
        boolean inWindow = startMin < endMin
            ? (nowMin >= startMin && nowMin < endMin)
            : (nowMin >= startMin || nowMin < endMin);
        if (!inWindow) return false;

        // If user already logged morning wake-up for this night, stop sleep guard.
        String nightKey = nightKeyForCalendar(now);
        String morningKey = addDays(nightKey, 1);
        return !isMorningWakeLogged(morningKey);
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
        return formatDateKey(copy);
    }

    public static String formatDateKey(Calendar cal) {
        return String.format(
            Locale.US,
            "%04d-%02d-%02d",
            cal.get(Calendar.YEAR),
            cal.get(Calendar.MONTH) + 1,
            cal.get(Calendar.DAY_OF_MONTH)
        );
    }

    public static String addDays(String dateKey, int days) {
        try {
            String[] parts = dateKey.split("-");
            Calendar cal = Calendar.getInstance();
            cal.set(Calendar.YEAR, Integer.parseInt(parts[0]));
            cal.set(Calendar.MONTH, Integer.parseInt(parts[1]) - 1);
            cal.set(Calendar.DAY_OF_MONTH, Integer.parseInt(parts[2]));
            cal.set(Calendar.HOUR_OF_DAY, 12);
            cal.set(Calendar.MINUTE, 0);
            cal.set(Calendar.SECOND, 0);
            cal.set(Calendar.MILLISECOND, 0);
            cal.add(Calendar.DAY_OF_MONTH, days);
            return formatDateKey(cal);
        } catch (Exception ignored) {
            return dateKey;
        }
    }

    /**
     * Converts a nightKey ("YYYY-MM-DD") + bedtime ("HH:MM") into local epoch milliseconds.
     * Bedtimes before noon belong to nightKey + 1 day.
     */
    public static long bedtimeToTimestampMs(String nightKey, String bedtimeHHMM) {
        if (nightKey == null || bedtimeHHMM == null) return -1L;
        try {
            String[] dParts = nightKey.split("-");
            String[] tParts = bedtimeHHMM.trim().split(":");
            if (dParts.length != 3 || tParts.length != 2) return -1L;
            int hour = Integer.parseInt(tParts[0]);
            int minute = Integer.parseInt(tParts[1]);
            if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return -1L;

            Calendar cal = Calendar.getInstance();
            cal.set(Calendar.YEAR, Integer.parseInt(dParts[0]));
            cal.set(Calendar.MONTH, Integer.parseInt(dParts[1]) - 1);
            cal.set(Calendar.DAY_OF_MONTH, Integer.parseInt(dParts[2]));
            if (hour < 12) {
                cal.add(Calendar.DAY_OF_MONTH, 1);
            }
            cal.set(Calendar.HOUR_OF_DAY, hour);
            cal.set(Calendar.MINUTE, minute);
            cal.set(Calendar.SECOND, 0);
            cal.set(Calendar.MILLISECOND, 0);
            return cal.getTimeInMillis();
        } catch (Exception ignored) {
            return -1L;
        }
    }
}
