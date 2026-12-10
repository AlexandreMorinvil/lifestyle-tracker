package com.lifestyleassistant.app;

import android.content.Intent;
import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(SleepReminderPlugin.class);
        super.onCreate(savedInstanceState);
        SleepReminderScheduler.ensureNotificationChannels(this);
        captureIntentAction(getIntent(), false);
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
