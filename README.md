# 🌙 Lifestyle Assistant

A local app that replaces `Habits Template.xlsx`. For now it tracks **sleep only**: bedtime, wake-up, time to get
out of bed, night disruptions, naps and screens in bed. It shows statistics, sleep debt, streaks and insights.

> Other trackers (activity, work, habits, mood, body measurements, gamification) were removed to keep the app
> simple. They are documented in [docs/FUTURE_FEATURES.md](docs/FUTURE_FEATURES.md) so they can be added back later.

You only need **Node.js 22.5+** (built-in `node:sqlite`, zero npm dependencies for the server). Your server data stays in `data/lifestyle.db` (automatically migrated from `data/data.json` on first run), and clients cache data locally in IndexedDB for full offline support and multi-device synchronization.

## Start

Double-click **`start.bat`**, or run:

```powershell
node server.js
```

Then open <http://localhost:4321>.

## Features

| Page | What it does |
| --- | --- |
| 🏠 **Dashboard** | Today's sleep score, last night's sleep, sleep debt over the last 14 nights, logging streak, today at a glance, this week's progress and focus tip, sleep streaks, personalised insights, 12-month score calendar |
| 📝 **Log** | Log one day: wake-up and out-of-bed times, night disruption, sleep note, nap, bedtime, screen in bed. A live score preview updates as you type. Save with `Ctrl+S` |
| 📊 **Statistics** | Period summary compared with your objectives. Charts with ideal/goal/critical lines and 7-day averages for score, sleep duration, sleep debt, bedtime, wake-up and screen in bed. Weekly summary table and a calendar heatmap |
| 🗂️ **History** | All logged days, searchable by note. Click a row to edit that day |
| 🎯 **Objectives** | Edit the ideal / goal / critical thresholds, the sleep needed per night (for sleep debt) and your name |
| 💾 **Data** | JSON backup and restore, and CSV export (opens in Excel) |

### How the score works

Each metric gets 100 points at **ideal**, 75 at **goal**, and 0 at **critical** or worse. Values in between are
interpolated linearly. The daily score is the weighted average of the metrics you logged:

| Metric | Weight |
| --- | --- |
| Sleep duration | 40% |
| Bedtime | 20% |
| Wake-up | 15% |
| Screen in bed | 15% |
| Out of bed | 10% |

### Sleep convention (same as the spreadsheet)

The *bedtime* logged on day D is for the night that starts on D. It can be after midnight, for example `01:30`.
Sleep duration = bedtime of day D → wake-up time of day D+1.

## Importing the Excel file

Import the sleep columns of a workbook in the original template layout (run from this folder):

```powershell
python tools/import_excel.py "..\Habits Template.xlsx"           # adds missing days only
python tools/import_excel.py "..\Habits Template.xlsx" --force   # overwrites the sleep fields of existing days
```

Without a path, the importer looks for `Habits Template.xlsx` in this folder, then in its parent folder.

## Data, sync & Android tablet app

- **SQLite storage:** `data/lifestyle.db` stores all entries, settings, and per-field sync timestamps (`data/` is excluded from git). On first startup with an existing `data/data.json`, the server automatically backs it up and migrates everything into SQLite.
- **Multi-device offline sync:** Clients persist entries and pending changes in IndexedDB, push/pull field-level diffs via `POST /api/v1/sync`, and receive live cross-device updates over Server-Sent Events (`GET /api/v1/events`). Full API spec: [docs/openapi.yaml](docs/openapi.yaml).
- **Optional Bearer auth:** Set `API_TOKEN=<secret>` in the server environment to require `Authorization: Bearer <secret>` on `/api/v1/*` endpoints, then enter the token in **Data → Server connection**.
- **Android tablet app (Capacitor):** See [mobile/README.md](mobile/README.md) to build and install the Android APK synced with your Tailscale server.
- **Preserved legacy fields:** Archived fields from removed features (e.g. `steps`, `sport`) are preserved across edits and syncs.
- **Daily backups:** `data/backups/` gets an automatic JSON snapshot once per day (last 30 days kept).

## Deployment

To host the app 24/7 privately (only your own devices can reach it) with Google Cloud Always Free and Tailscale,
see [DEPLOY.md](DEPLOY.md).

## Tests

```powershell
npm test
```
