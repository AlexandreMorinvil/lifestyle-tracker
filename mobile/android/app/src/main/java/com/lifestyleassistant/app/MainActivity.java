package com.lifestyleassistant.app;

import android.content.Intent;
import android.graphics.Rect;
import android.os.Build;
import android.os.Bundle;
import android.view.View;

import com.getcapacitor.BridgeActivity;

import java.util.Collections;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(SleepReminderPlugin.class);
        super.onCreate(savedInstanceState);
        SleepReminderScheduler.ensureNotificationChannels(this);
        installLeftEdgeSwipeExclusion();
        captureIntentAction(getIntent(), false);
    }

    /**
     * Reserve a 200dp vertical band on the left edge so swiping from the left
     * opens the in-app sidebar instead of triggering Android's system back gesture.
     */
    private void installLeftEdgeSwipeExclusion() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return;
        final View decorView = getWindow() != null ? getWindow().getDecorView() : null;
        if (decorView == null) return;

        final float density = getResources().getDisplayMetrics().density;
        final int edgeWidthPx = Math.round(48f * density);
        final int maxHeightPx = Math.round(200f * density);

        decorView.addOnLayoutChangeListener((v, left, top, right, bottom, oldLeft, oldTop, oldRight, oldBottom) -> {
            int height = bottom - top;
            if (height <= 0) return;
            int bandHeight = Math.min(height, maxHeightPx);
            int bandTop = Math.max(0, (height - bandHeight) / 2);
            Rect leftBand = new Rect(0, bandTop, edgeWidthPx, bandTop + bandHeight);
            v.setSystemGestureExclusionRects(Collections.singletonList(leftBand));
        });
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        captureIntentAction(intent, true);
    }

    private void captureIntentAction(Intent intent, boolean notifyActivePlugin) {
        if (intent == null) return;
        String action = intent.getStringExtra(BedtimeAlertActivity.EXTRA_LA_ACTION);
        if (action == null || action.isEmpty()) return;

        // Clear extra so configuration changes / re-deliveries don't re-trigger it.
        intent.removeExtra(BedtimeAlertActivity.EXTRA_LA_ACTION);

        SleepReminderStore store = new SleepReminderStore(this);
        store.setPendingAction(action);

        if (notifyActivePlugin) {
            SleepReminderPlugin.dispatchAction(action);
        }
    }
}
