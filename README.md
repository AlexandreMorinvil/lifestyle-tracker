# 🌙 Sleep Tracker

A local app that replaces `Habits Template.xlsx`. For now it tracks **sleep only**: bedtime, wake-up, time to get
out of bed, night disruptions, naps and screens in bed. It shows statistics, sleep debt, streaks and insights.

> Other trackers (activity, work, habits, mood, body measurements, gamification) were removed to keep the app
> simple. They are documented in [docs/FUTURE_FEATURES.md](docs/FUTURE_FEATURES.md) so they can be added back later.

You only need **Node.js 18+** to run it. Your data stays on your computer, in `data/data.json`.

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

## Data & backups

- `data/data.json` holds all your entries and settings. Saves are atomic. The `data/` folder is excluded from git
  because it holds personal data. It is created automatically on the first save.
- Fields from removed features that are already in `data/data.json` (for example old `steps` values) are
  **kept** when you edit a day, so they can be reused if those features come back.
- `data/backups/` gets an automatic copy of the previous version once per day. The last 30 copies are kept.
- To use the app from your phone on the same Wi-Fi, start it with `$env:HOST="0.0.0.0"; node server.js` and open
  `http://<your-pc-ip>:4321`. Anyone on that network can then open the app, because it has no login.

## Deployment

To host the app 24/7 privately (only your own devices can reach it) with Google Cloud Always Free and Tailscale,
see [DEPLOY.md](DEPLOY.md).

## Tests

```powershell
npm test
```
