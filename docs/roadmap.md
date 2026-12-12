# Future features (removed for now)

The app was once cut down to **sleep tracking only** to keep it simple. This file lists everything that was
removed, so it can be brought back later, one feature at a time.

> **Status:** daily **steps** have since come back as the **Move** category (see section 1). Everything else
> below is still *not implemented*.

> **Full previous version:** git commit `3202ae9` ("Document passwordless sudoers rule for CI deploy") holds the
> whole app with every feature below. Get any old file with
> `git show 3202ae9:public/js/app.js` (or `stats.js`, `motivation.js`, `tools/import_excel.py`, …).

## Existing data is kept

Old entries in `data/data.json` may still hold fields for removed features (for example `steps`, `sport`,
`workHours`, `shallowHours`). The app **does not delete them**: when a day is saved again, all fields the
sleep form does not manage are kept. Settings such as `objectives.steps`, `objectives.phone`,
`objectives.weightTarget` or `habits` are kept the same way. A future feature can reuse the old data
directly.

## Removed features

### 1. Activity: steps and workouts

> **Partly restored:** steps are tracked again in the **Move** category (`public/shared/activity.js`), with a
> redesigned UI (weekly rhythm, daily and stretch goals, records, trends). Steps no longer count toward the sleep
> score. Workouts (`sport`, `sportMin`) are still not implemented. The original design is kept below for reference.

- **Fields:** `steps` (number), `sport` (free text, for example "Gym upper body"), `sportMin` (workout minutes).
- **Objectives:** `steps: { ideal: 10000, goal: 7000, critical: 2000 }` (higher is better), `sportPerWeek: 3`.
- **UI:** "🏃 Activity" card in the log, with quick buttons for the last 6 workout names (`<datalist>`). Steps chart
  (bars plus 7-day average, ideal/goal lines), "Workouts" tile (count, per week compared with the goal), weekly
  table columns, history columns, and weekly objective progress bars ("🏋️ Workouts x / 3", "🚶 Avg steps").
- **Score:** steps counted for 15% of the daily score.
- **Insights:** "Steps are up/down X% vs last week" and "After a workout day you sleep Xh more/less".

### 2. Work and focus

- **Fields:** `workHours`, `shallowHours` (non-deep part of `workHours`), `workedOn` (text).
  Deep work = `max(0, workHours - shallowHours)`.
- **Objectives:** `deepWork: { ideal: 4, goal: 2, critical: 0 }` hours (shown in stats only, not in the score).
- **UI:** "🧠 Work & focus" log card, stacked deep/shallow bar chart, "Deep work" and "Work total" tiles.

### 3. Phone screen time (whole day)

- **Field:** `phoneMin` (minutes per day). This is not the same as *screen in bed*, which was kept.
- **Objectives:** `phone: { ideal: 120, goal: 180, critical: 300 }` minutes (lower is better).
- **Score:** 10%.

### 4. Habits checklist

- **Settings:** `habits: [{ id, name, icon }]`. Defaults: Ate healthy 🥗, No eating late at night 🌙,
  Learned something 📚, Social connection 🤝. Edited in the Objectives page (add, remove, change icon).
- **Field:** `habits: { [habitId]: true | false }` (unset = not tracked that day).
- **Score:** completion ratio of the habits tracked that day, 20% of the score. Each habit had its own streak.

### 5. Mood and energy

- **Fields:** `mood`, `energy` (1–5, picked with emoji buttons).
- **UI:** a line chart with both values.
- **Idea for later:** compare mood and energy with the previous night's sleep (see `compareBy` in `stats.js`).

### 6. Body measurements

- **Fields:** `weight`, `bodyFat` (%), `bodyWater` (%), `muscle` (%), `bone`, `bmr` (kcal), `bmi`.
- **Profile:** `heightCm` (used for automatic BMI), `weightUnit` (`lb` | `kg`).
- **Objectives:** `weightTarget: 165`, `bodyFatTarget: 11`.
- **UI:** weight and body-fat charts with a target line, and a "Body objectives" card that estimates when the
  target will be reached (linear regression over the last 45 days: `trendSlope` / `projectGoal`).

### 7. General daily notes

- **Field:** `notes` (free text: "How was your day?"). The sleep-specific notes `sleepNote` and `screenNote`
  were kept.

### 8. Gamification

- **XP:** each logged day gave 10 XP, plus the day score, plus 30 for a workout, plus 5 per completed habit.
- **Levels:** level *n* needed `150 · n · (n − 1) / 2` XP in total. Titles: Beginner, Starter, Committed,
  Consistent, Disciplined, Focused, Resilient, Unstoppable, Master of Habits, Legend.
- **Achievements** (badge, progress bar, "next up" list, celebration popup with confetti when unlocked):

  | Id | Badge | Condition |
  | --- | --- | --- |
  | first-log | 🌱 First step | Log 1 day |
  | log-7 / log-30 | 📅 / 🗓️ | Logging streak of 7 / 30 days |
  | log-100 | 💯 Centurion | 100 days logged |
  | sleep-7 | 😴 Well rested | 7 nights in a row at the sleep goal |
  | bed-5 | 🛏️ Early bird in training | Bedtime on goal 5 nights in a row |
  | no-screen-7 | 📵 Screen-free nights | 7 nights in a row with no screen in bed |
  | debt-free | 🔋 Fully recharged | Sleep debt back to 0 after reaching 5h or more |
  | steps-goal-7 | 🚶 On the move | Steps goal 7 days in a row |
  | steps-15k | 🥾 Explorer | 15,000 steps in one day |
  | sport-5 / sport-25 | 🏋️ / 💪 | 5 / 25 workouts |
  | perfect-day | ⭐ Perfect day | Score of 90 or more |
  | great-week | 🏆 Great week | 7 days in a row scoring 70 or more |
  | level-5 / level-10 | 🚀 / 👑 | Reach level 5 / 10 |
  | weight-goal | 🎯 Target weight | Reach the weight objective |

  The sleep badges (sleep-7, bed-5, no-screen-7, debt-free) would be the natural first ones to bring back.
- **Quote of the day:** a fixed list of 14 motivational quotes, picked from a hash of the date.

## Previous score weights

| Metric | Weight |
| --- | --- |
| Sleep duration | 25% |
| Habits | 20% |
| Bedtime | 15% |
| Steps | 15% |
| Wake-up | 10% |
| Screen in bed | 10% |
| Phone time | 10% |
| Out of bed | 5% |

The sleep-only score now uses: sleep 40%, bedtime 20%, wake-up 15%, screen in bed 15%, out of bed 10%.
That keeps roughly the same balance between the sleep metrics.

## Excel import: full column mapping

In the `Measures` sheet of `Habits Template.xlsx` (row 3 onwards, date serial in column C):

| Column | Field | Notes |
| --- | --- | --- |
| D | `weight` | |
| E | `bmr` | |
| F | `bmi` | |
| G | `bodyFat` | |
| H | `bodyWater` | |
| I | `muscle` | |
| J | `bone` | |
| L | `wake` | day fraction → `HH:MM` *(still imported)* |
| M | `outOfBed` | *(still imported)* |
| N | `napHours` | day fraction × 24 *(still imported)* |
| O | `bedtime` | *(still imported)* |
| P | `disrupted` / `sleepNote` | *(still imported)* |
| Q | `screenInBedMin` / `screenNote` | free text parsed, for example "Tablet 40min" *(still imported)* |
| S | `workHours` | day fraction × 24 |
| T | `shallowHours` | day fraction × 24 |
| V | `sport` | `-` = none |
| W | `steps` | |

`Objectives` sheet rows (column A label → column B value) that are no longer imported: `Weight Objective`,
`Body Fat Objective`, `Goal phone time per day`, `Limit phone time per day`, `Critical phone time per day`,
`Steps goal`, `Bonus steps goal`.
