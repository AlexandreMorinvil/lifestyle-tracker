# Lifestyle Assistant — Android Tablet App (Capacitor)

This folder wraps the offline-first web client (`../public`) into a native Android APK using **Capacitor**, keeping the Node.js server completely zero-dependency.

## Prerequisites

* **Node.js 22.13+** (already required by the server)
* **Android Studio**, or the command-line tools, with the toolchain below
* **Tailscale** installed and signed in on your Android tablet (same tailnet as your GCP server)

### Toolchain

These are the versions CI builds with (`.github/workflows/android.yml`). Other versions may work, but these are
known to.

| Tool | Version | Where it is set |
| --- | --- | --- |
| JDK | 21 (Temurin) | Your machine (`JAVA_HOME`); Android Studio's bundled JDK 21 also works |
| Android SDK platform | 35 (`compileSdkVersion` and `targetSdkVersion`); `minSdkVersion` 23 | `android/variables.gradle` |
| Android Gradle Plugin | 8.7.2 | `android/build.gradle` |
| Gradle | 8.11.1, downloaded by the wrapper | `android/gradle/wrapper/gradle-wrapper.properties` |
| Capacitor | 7 | `package.json` (the lockfile pins the exact versions) |

The app's `versionName` and `versionCode` are written by `npm run sync-version` in the project root, from the root
`package.json` (2.1.0 becomes `versionCode` 20100). Do not edit them in `android/app/build.gradle`.

## First-Time Setup

The native Android project (`mobile/android/`) is already committed, so you only need to install the Capacitor
packages and copy the web assets into it. Run these commands from the `mobile/` folder:

```powershell
cd mobile
npm.cmd install
npm.cmd run cap:sync
```

*(In bash/macOS/Linux, use `npm` instead of `npm.cmd`. `npm run cap:add:android` is only needed if you delete
`mobile/android/` and want to regenerate it; the custom Java sources under `app/src/main/java/` would then need to be restored.)*

The release and debug deploy scripts in `mobile/scripts/` (`deploy-android*.bat`, `deploy-android.ps1`) are Windows-only; on other platforms
use Option 2 or Option 3 below.

## Building & Installing on Your Tablet

### Option 1: One-Click Deploy Script (Fastest)

Connect your Android phone or tablet via USB (with **USB debugging** enabled) and either:
* Double-click `mobile/scripts/deploy-android.bat` (or run `npm.cmd run deploy:android` in `mobile/`) for a **debug** build, or
* Double-click `mobile/scripts/deploy-android-release.bat` (or run `npm.cmd run deploy:android:release` in `mobile/`) for a signed **release** build (see **Release Signing Setup** below).

You can also pass flags directly to `mobile\scripts\deploy-android.ps1`:
* `-Release` — build and install the signed production APK (`assembleRelease`).
* `-BuildOnly` — sync and build the APK without requiring ADB (useful to copy the APK over USB MTP manually).
* `-All` — install & launch on every connected Android device at once.
* `-Device <serial>` — target a specific device serial.
* `-SkipBuild` — reinstall the existing APK without rebuilding.
* `-NoLaunch` — install without auto-opening the app.

### Release Signing Setup (One-Time, Required for Release Builds)

1. Generate a signing keystore from `mobile/android/`:
   ```powershell
   cd mobile\android
   keytool -genkey -v -keystore release-keystore.jks -alias lifestyle-assistant -keyalg RSA -keysize 2048 -validity 10000
   ```
2. Copy `mobile/android/keystore.properties.example` to `mobile/android/keystore.properties` (git-ignored) and fill in your passwords and alias.
3. Run `mobile\scripts\deploy-android-release.bat` (or `.\mobile\scripts\deploy-android.ps1 -Release -BuildOnly` to produce `mobile\android\app\build\outputs\apk\release\app-release.apk` and copy it over USB manually).

> **Switching from Debug to Release:** Sync/back up your data first, then uninstall the debug build once—Android won't overwrite a debug-signed app with a release-signed one (`INSTALL_FAILED_UPDATE_INCOMPATIBLE`). Keep `release-keystore.jks` safe so all future release builds upgrade cleanly in place.

### Option 2: Via Android Studio

```powershell
npm.cmd run cap:open
```

1. Connect your Android tablet via USB (with **USB debugging** enabled) or pair over Wi-Fi debugging.
2. Wait for Gradle sync to finish, select your tablet in the device dropdown, and click **Run ▶** (or **Build → Build Bundle(s) / APK(s) → Build APK(s)** to copy the `.apk` to your tablet).

### Option 3: Command-line APK Build

```powershell
cd mobile/android
.\gradlew.bat assembleDebug    # -> app/build/outputs/apk/debug/app-debug.apk
.\gradlew.bat assembleRelease  # -> app/build/outputs/apk/release/app-release.apk
```

## Syncing After Web UI Updates

Whenever files in `../public/` change, refresh the Android bundle with:

```powershell
cd mobile
npm.cmd run cap:sync
```

## Connecting the Tablet App to Your Server

1. Turn **Tailscale** ON on your tablet.
2. Open **Lifestyle Assistant** on the tablet and go to **Settings → Backend connection**.
3. Enter your private server URL (for example `https://lifestyle-assistant.<your-tailnet>.ts.net`).
4. If you configured `API_TOKEN` on your server, paste the same token into **API Bearer Token**.
5. Tap **Test connection**, then **Save & sync**.

### Using Plain HTTP over Tailscale (Option B in the deployment guide)

If your server uses plain `http://` instead of `tailscale serve` HTTPS:
1. Set `"androidScheme": "http"` and `"allowMixedContent": true` in `capacitor.config.json`.
2. Add `android:usesCleartextTraffic="true"` to `<application>` in `android/app/src/main/AndroidManifest.xml`.
3. Run `npm.cmd run cap:sync`.

> **Recommended:** Use `tailscale serve` (Option A in [docs/deployment.md](../docs/deployment.md)) so the server uses real HTTPS with zero cleartext exceptions needed.
