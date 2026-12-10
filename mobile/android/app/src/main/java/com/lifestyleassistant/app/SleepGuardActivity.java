package com.lifestyleassistant.app;

import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.TextView;

import androidx.appcompat.app.AppCompatActivity;

import java.lang.ref.WeakReference;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * Full-screen overnight Sleep Guard shown whenever the user lights up or unlocks
 * their Android device during the configured sleep window.
 *
 * Shows over the lock screen (setShowWhenLocked) when the user turns on the screen,
 * but intentionally never wakes a turned-off screen on its own.
 */
public class SleepGuardActivity extends AppCompatActivity {
    public static final String EXTRA_TRIGGER = "la_guard_trigger";

    private static WeakReference<SleepGuardActivity> activeInstance = new WeakReference<>(null);

    private TextView clockView;
    private TextView subtitleView;
    private TextView triggerBadgeView;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true);
        } else {
            //noinspection deprecation
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED);
        }

        setContentView(R.layout.activity_sleep_guard);
        activeInstance = new WeakReference<>(this);

        clockView = findViewById(R.id.guard_clock);
        subtitleView = findViewById(R.id.guard_subtitle);
        triggerBadgeView = findViewById(R.id.guard_trigger_badge);

        View container = findViewById(R.id.guard_card_container);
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

        Button closeBtn = findViewById(R.id.btn_guard_close);
        Button openAppBtn = findViewById(R.id.btn_guard_open_app);

        refreshLabels(getIntent());

        closeBtn.setOnClickListener(v -> finish());
        openAppBtn.setOnClickListener(v -> {
            Intent mainIntent = new Intent(this, MainActivity.class);
            mainIntent.addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK
                    | Intent.FLAG_ACTIVITY_CLEAR_TOP
                    | Intent.FLAG_ACTIVITY_SINGLE_TOP
            );
            startActivity(mainIntent);
            finish();
        });
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        refreshLabels(intent);
    }

    @Override
    protected void onDestroy() {
        SleepGuardActivity cur = activeInstance.get();
        if (cur == this) {
            activeInstance = new WeakReference<>(null);
        }
        super.onDestroy();
    }

    public static void dismissIfShowing() {
        SleepGuardActivity act = activeInstance.get();
        if (act != null && !act.isFinishing()) {
            act.runOnUiThread(() -> {
                if (!act.isFinishing()) {
                    act.finish();
                }
            });
        }
    }

    private void refreshLabels(Intent intent) {
        SleepReminderStore store = new SleepReminderStore(this);
        SimpleDateFormat fmt = new SimpleDateFormat("HH:mm", Locale.getDefault());
        clockView.setText(fmt.format(new Date()));
        subtitleView.setText("Sleep guard active until " + store.getSleepGuardEndFormatted());

        String trigger = intent != null ? intent.getStringExtra(EXTRA_TRIGGER) : null;
        if ("unlock".equals(trigger)) {
            triggerBadgeView.setText("Device unlocked during sleep hours");
        } else if ("screen_on".equals(trigger)) {
            triggerBadgeView.setText("Screen turned on during sleep hours");
        } else {
            triggerBadgeView.setText("Overnight sleep guard");
        }
    }
}
