package com.lifestyleassistant.app;

import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.TextView;
import android.widget.Toast;

import androidx.appcompat.app.AppCompatActivity;
import androidx.core.app.NotificationManagerCompat;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * Calm, silent full-screen bedtime screen shown in front of whatever app is open
 * when goal bedtime approaches and sleep has not been logged yet.
 *
 * Intentionally does NOT wake the screen or show over a locked/off screen.
 */
public class BedtimeAlertActivity extends AppCompatActivity {
    public static final String EXTRA_LA_ACTION = "la_action";
    public static final String ACTION_LOG_SLEEP = "log_sleep";

    private TextView clockView;
    private TextView subtitleView;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_bedtime_alert);

        // Dismiss fallback notification if the user opened this screen via it.
        NotificationManagerCompat.from(this).cancel(SleepReminderScheduler.NOTIF_ID_BEDTIME_FALLBACK);

        clockView = findViewById(R.id.bedtime_clock);
        subtitleView = findViewById(R.id.bedtime_subtitle);

        // Constrain card width on wide tablets so buttons stay comfortable to read and tap.
        View container = findViewById(R.id.bedtime_card_container);
        if (container != null) {
            float density = getResources().getDisplayMetrics().density;
            int maxPx = Math.round(460f * density);
            int screenWidth = getResources().getDisplayMetrics().widthPixels;
            int horizontalPad = Math.round(56f * density);
            if (screenWidth - horizontalPad > maxPx) {
                ViewGroup.LayoutParams lp = container.getLayoutParams();
                lp.width = maxPx;
                container.setLayoutParams(lp);
            }
        }

        Button sleepNowBtn = findViewById(R.id.btn_sleep_now);
        Button snoozeBtn = findViewById(R.id.btn_snooze);
        Button dismissBtn = findViewById(R.id.btn_dismiss);

        refreshLabels();
        triggerGentleVibration();

        sleepNowBtn.setOnClickListener(v -> {
            SleepReminderScheduler.cancelSnooze(this);
            SleepReminderStore store = new SleepReminderStore(this);
            store.setPendingAction(ACTION_LOG_SLEEP);

            Intent mainIntent = new Intent(this, MainActivity.class);
            mainIntent.addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK
                    | Intent.FLAG_ACTIVITY_CLEAR_TOP
                    | Intent.FLAG_ACTIVITY_SINGLE_TOP
            );
            mainIntent.putExtra(EXTRA_LA_ACTION, ACTION_LOG_SLEEP);
            startActivity(mainIntent);
            finish();
        });

        snoozeBtn.setOnClickListener(v -> {
            SleepReminderScheduler.scheduleSnooze(this, 10);
            Toast.makeText(this, "Reminder snoozed for 10 minutes", Toast.LENGTH_SHORT).show();
            finish();
        });

        dismissBtn.setOnClickListener(v -> finish());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        refreshLabels();
        triggerGentleVibration();
    }

    private void refreshLabels() {
        SleepReminderStore store = new SleepReminderStore(this);
        SimpleDateFormat fmt = new SimpleDateFormat("HH:mm", Locale.getDefault());
        clockView.setText(fmt.format(new Date()));

        String subtitle = store.getBedtimeSubtitle();
        if (subtitle != null && !subtitle.isEmpty()) {
            subtitleView.setText(subtitle);
        } else {
            subtitleView.setText("Time to step away from screens");
        }
    }

    private void triggerGentleVibration() {
        try {
            Vibrator vibrator;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                VibratorManager vm = (VibratorManager) getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
                vibrator = vm != null ? vm.getDefaultVibrator() : null;
            } else {
                vibrator = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
            }
            if (vibrator == null || !vibrator.hasVibrator()) return;

            long[] timings = new long[] { 0, 140, 120, 180 };
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                if (vibrator.hasAmplitudeControl()) {
                    int[] amplitudes = new int[] { 0, 90, 0, 110 };
                    vibrator.vibrate(VibrationEffect.createWaveform(timings, amplitudes, -1));
                } else {
                    vibrator.vibrate(VibrationEffect.createWaveform(timings, -1));
                }
            } else {
                //noinspection deprecation
                vibrator.vibrate(timings, -1);
            }
        } catch (Exception ignored) {
            // Best-effort haptics only.
        }
    }
}
