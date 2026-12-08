# Habits Tracker — Android Tablet App (Capacitor)

This folder wraps the offline-first web client (`../public`) into a native Android APK using **Capacitor**, keeping the Node.js server completely zero-dependency.

## Prerequisites

* **Node.js 22+** (already required by the server)
* **Android Studio** (with Android SDK & JDK 17+ installed)
* **Tailscale** installed and signed in on your Android tablet (same tailnet as your GCP server)

## First-Time Setup

Run these commands from the `mobile/` folder:

```powershell
cd mobile
npm.cmd install
npm.cmd run cap:add:android
npm.cmd run cap:sync
```

*(In bash/macOS/Linux, use `npm` instead of `npm.cmd`.)*

## Building & Installing on Your Tablet

### Option 1: Via Android Studio (Recommended)

```powershell
npm.cmd run cap:open
```

1. Connect your Android tablet via USB (with **USB debugging** enabled) or pair over Wi-Fi debugging.
2. Wait for Gradle sync to finish, select your tablet in the device dropdown, and click **Run ▶** (or **Build → Build Bundle(s) / APK(s) → Build APK(s)** to copy the `.apk` to your tablet).

### Option 2: Command-line Debug APK

```powershell
cd mobile/android
.\gradlew.bat assembleDebug
```

The APK will be at `mobile/android/app/build/outputs/apk/debug/app-debug.apk`.

## Syncing After Web UI Updates

Whenever files in `../public/` change, refresh the Android bundle with:

```powershell
cd mobile
npm.cmd run cap:sync
```

## Connecting the Tablet App to Your Server

1. Turn **Tailscale** ON on your tablet.
2. Open **Habits Tracker** on the tablet and go to **Data → Server connection & multi-device sync**.
3. Enter your private server URL (for example `https://habit-tracker.<your-tailnet>.ts.net`).
4. If you configured `API_TOKEN` on your server, paste the same token into **API Bearer Token**.
5. Tap **Test connection**, then **Save & sync**.

### Using Plain HTTP over Tailscale (Option B in DEPLOY.md)

If your server uses plain `http://` instead of `tailscale serve` HTTPS:
1. Set `"androidScheme": "http"` and `"allowMixedContent": true` in `capacitor.config.json`.
2. Add `android:usesCleartextTraffic="true"` to `<application>` in `android/app/src/main/AndroidManifest.xml`.
3. Run `npm.cmd run cap:sync`.

> **Recommended:** Use `tailscale serve` (Option A in `../DEPLOY.md`) so the server uses real HTTPS with zero cleartext exceptions needed.
