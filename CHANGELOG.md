# Changelog

All notable changes to this project are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[semantic versioning](https://semver.org/spec/v2.0.0.html) as described in the README (*Versions and releases*).

## [Unreleased]

### Changed

- The systemd service is now called `lifestyle-assistant` (was `habit-tracker`), and deploys restart it by that name.
  An existing VM must rename its service first: see `docs/deployment.md`, *Renaming an older `habit-tracker`
  service*.
- Windows helper scripts moved out of the project root: `start.bat` is now `scripts/windows/start.bat`, and
  `deploy-android.bat`, `deploy-android-release.bat` and `deploy-android.ps1` are now in `mobile/scripts/`.
- `DEPLOY.md` moved to `docs/deployment.md`, and `docs/FUTURE_FEATURES.md` to `docs/roadmap.md`. `docs/README.md`
  lists the documentation.

### Deprecated

- The `ht.serverUrl`, `ht.apiToken` and `ht.clientId` browser storage keys from the Habit Tracker era. They are still
  copied to the `la.*` keys on first read; this migration will be removed after 2027-12-11.

## [2.1.0] - 2026-12-12

A release about safety, tests and predictable deploys. The app looks and works as in 2.0.0, apart from the fixes
below.

### Added

- `npm run demo` starts the app with fictional demo data in a temporary folder.
- `npm run dev` restarts the server when a file changes. `npm start` and `npm run dev` read an optional `.env` file.
- Each deploy backs up the database first (`data/backups/pre-deploy-*.db`) and `scripts/backup-db.mjs` makes such a
  copy while the server runs.
- A manual run of the deploy workflow can deploy an earlier tag or commit, to roll back a release.
- MIT license, `SECURITY.md`, this changelog.

### Changed

- **Node.js 22.13 or later is required** (the first 22.x where `node:sqlite` needs no flag).
- The server refuses to start with an unsafe or invalid configuration, for example a non-loopback `HOST` without
  `API_TOKEN`, or an invalid `PORT`. Set `ALLOW_NO_TOKEN=1` to accept the risk.
- CORS only allows the Android app, `localhost` and the origins listed in `CORS_ORIGINS`.
- API writes must be sent as `application/json`, and dates must be real calendar dates.
- Deploys run the exact commit that CI tested and fail unless `/api/v1/health` reports the new version.
- The Android app's version now follows the app (`versionName` 2.1.0, `versionCode` 20100), so it installs over
  the 2.0.0 build (`versionCode` 1).
- The offline cache is named after the version and a hash of the client files, so each change refreshes it.

### Removed

- The legacy `GET /api/data` and `PUT /api/data` endpoints. Use `GET /api/v1/export` and `POST /api/v1/import`.

### Fixed

- The Move steps dialog threw when opened, so steps could not be saved from it.
- Sync changes that the server rejects are dropped and reported in the backend settings, instead of being resent
  forever.
- A malformed stored threshold falls back to its default instead of giving wrong or `NaN` sleep scores.
- A request body over the size limit gets a 413 answer instead of a dropped connection.

### Security

- Static files are sent with security headers and a Content-Security-Policy.
- Unexpected server errors are logged on the server and answered with a generic 500, without internal details.
- A replace-mode import first saves the current data to `data/backups/pre-import-*.json`.
- Android backup of the app's data is disabled.
- CI runs a dependency audit, and Dependabot proposes weekly updates.

## [2.0.0] - 2026-12-11

The first tagged version, as deployed before the December 2026 audit. Earlier history (a habit tracker with JSON
storage, from 2026-12-04) was not released separately.

### Added

- Offline-first sync: a Node.js server storing data in SQLite (`node:sqlite`) with field-level last-write-wins
  merging across devices, live updates over server-sent events, and the `/api/v1` API described in
  `docs/openapi.yaml`.
- Android app (Capacitor) with a bedtime wind-down notification, a full-screen bedtime alert, the overnight Sleep
  Guard and a Permissions page.
- Move category: daily steps around a weekly rhythm, with goals, records and 1-week to multi-week trends.
- Landing page with categories and a Summary view with the sleep score calendar; Settings, Profile and Data pages.
- Sleep: guided check-in (assisted fill), time-aware quick stamps, statistics with full-page graphs, history, and a
  weekly summary with a graph mode.

### Changed

- Renamed from Habit Tracker to Lifestyle Assistant, and refocused on sleep (removed features are listed in
  `docs/FUTURE_FEATURES.md`). Data from `data/data.json` and `data/habits.db` is migrated on first start.

[Unreleased]: https://github.com/AlexandreMorinvil/lifestyle-assistant/compare/v2.1.0...HEAD
[2.1.0]: https://github.com/AlexandreMorinvil/lifestyle-assistant/compare/v2.0.0...v2.1.0
[2.0.0]: https://github.com/AlexandreMorinvil/lifestyle-assistant/releases/tag/v2.0.0
