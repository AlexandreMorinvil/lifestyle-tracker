# 🔥 Habit Tracker

A local app that replaces `Habits Template.xlsx`. It tracks sleep, activity, focus, habits and body measurements, with statistics, objectives and motivation features.

It needs no installation beyond **Node.js 18+**, and your data stays on your computer in `data/data.json`.

## Start

Double-click **`start.bat`**, or run:

```powershell
node server.js
```

Then open <http://localhost:4321>.

## Features

| Page | What it does |
| --- | --- |
| 🏠 **Dashboard** | Today's score, level/XP, logging streak, 14-night sleep debt, today's status for each objective, weekly objectives and focus tip, streaks, personalised insights, achievements, 12-month score calendar, quote of the day |
| 📝 **Log** | Logs one day: wake/out-of-bed/bed times, night disruption, screen in bed, steps, workout, work hours (deep vs shallow), phone time, habit checklist, mood and energy, body measurements, notes. A live score preview updates as you type. Save with `Ctrl+S` |
| 📊 **Statistics** | Period summary against your objectives, plus charts with ideal/goal/critical lines and 7-day averages for score, sleep, sleep debt, bedtime, wake-up, steps, work, screen time, mood, weight and body fat. Also a weekly summary table and a calendar heatmap |
| 🗂️ **History** | All logged days, searchable. Click a row to edit it |
| 🎯 **Objectives** | Edit ideal / goal / critical thresholds, weekly workouts, weight and body-fat targets, profile, and your own habit checklist |
| 💾 **Data** | JSON backup and restore, and CSV export (opens in Excel) |

### How the score works

Each metric gets 100 points at **ideal**, 75 at **goal** and 0 at **critical** or worse, with linear interpolation in between. The daily score is the weighted average of the metrics you logged: sleep 25%, habits 20%, bedtime 15%, steps 15%, wake-up 10%, screen in bed 10%, phone 10%, out of bed 5%.

XP per day = 10 for logging + the score + 30 for a workout + 5 per completed habit.

### Sleep convention (same as the spreadsheet)

The *bedtime* logged on day D is the night that starts on D. It may be after midnight, for example `01:30`. Sleep duration = D's bedtime → D+1's wake-up time.

## Importing the Excel file

Import a workbook in the original template layout (run from this folder):

```powershell
python tools/import_excel.py "..\Habits Template.xlsx"           # adds missing days only
python tools/import_excel.py "..\Habits Template.xlsx" --force   # overwrites existing days
```

Without a path, the importer looks for `Habits Template.xlsx` in this folder, then in its parent.

## Data & backups

- `data/data.json`: all your entries and settings. Saves are atomic. The `data/` folder is excluded from git because it holds personal data; it is created automatically on first save.
- `data/backups/`: an automatic copy of the previous version, once per day; the last 30 are kept.
- To use the app from your phone on the same Wi-Fi, start it with `$env:HOST="0.0.0.0"; node server.js` and open `http://<your-pc-ip>:4321`. Anyone on that network can then access the app; it has no login.

## Deployment

To host the app 24/7 privately (accessible only from your own devices) using Google Cloud Always Free + Tailscale, see [DEPLOY.md](DEPLOY.md).

## Tests

```powershell
node --test "tests/*.test.mjs"
```
