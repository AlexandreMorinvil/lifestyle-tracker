// Pure Activity domain logic: daily + stretch goals, weekly pace & streaks,
// monthly calendar grids, personal records, distance estimates, and insights.
// No DOM access so everything can be unit-tested with `node --test`.
import {
  addDays,
  avg,
  compareBy,
  dateRange,
  entriesUpTo,
  formatHours,
  fromKey,
  nightSleepHours,
  toKey,
  weekStart,
} from './stats.js';

/** Entry fields managed by the Activity category. Sleep and archived fields are preserved untouched. */
export const ACTIVITY_FIELDS = ['steps'];

export function formatSteps(v) {
  if (v == null || Number.isNaN(Number(v))) return '—';
  return Math.round(Number(v)).toLocaleString();
}

export function formatCompactSteps(v) {
  if (v == null || Number.isNaN(Number(v))) return '—';
  const n = Math.round(Number(v));
  if (n >= 100000) return `${Math.round(n / 1000)}k`;
  if (n >= 10000) {
    const k = n / 1000;
    return `${Number.isInteger(k) ? k : k.toFixed(1).replace(/\.0$/, '')}k`;
  }
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return String(n);
}

/** Normalized Activity goals (reuses `objectives.steps.goal` and `ideal` as optional stretch target). */
export function activityObjectives(settings = {}) {
  const raw = settings?.objectives?.steps || {};
  const dailyGoal = Number.isFinite(Number(raw.goal)) && Number(raw.goal) > 0 ? Math.round(Number(raw.goal)) : 7000;
  const rawStretch = raw.ideal != null ? Number(raw.ideal) : 10000;
  const stretchGoal = Number.isFinite(rawStretch) && rawStretch > dailyGoal ? Math.round(rawStretch) : null;
  const rawWeekly = raw.weeklySteps != null ? Number(raw.weeklySteps) : dailyGoal * 7;
  const weeklySteps = Number.isFinite(rawWeekly) && rawWeekly > 0 ? Math.round(rawWeekly) : dailyGoal * 7;
  const rawActiveDays = raw.activeDaysPerWeek != null ? Number(raw.activeDaysPerWeek) : 5;
  const activeDaysPerWeek = Number.isFinite(rawActiveDays)
    ? Math.max(1, Math.min(7, Math.round(rawActiveDays)))
    : 5;
  const showDistance = raw.showDistance !== false;
  const distanceUnit = raw.distanceUnit === 'mi' ? 'mi' : 'km';
  const rawStride = raw.strideCm != null ? Number(raw.strideCm) : 76;
  const strideCm = Number.isFinite(rawStride) && rawStride >= 30 && rawStride <= 150 ? Math.round(rawStride) : 76;

  return {
    dailyGoal,
    stretchGoal,
    weeklySteps,
    activeDaysPerWeek,
    showDistance,
    distanceUnit,
    strideCm,
  };
}

/** Approximate walking distance from step count using configured stride length. */
export function estimateDistance(steps, obj) {
  if (steps == null || Number.isNaN(Number(steps))) return null;
  const km = (Number(steps) * (obj.strideCm || 76)) / 100000;
  return obj.distanceUnit === 'mi' ? km * 0.621371 : km;
}

export function formatDistance(steps, obj) {
  const dist = estimateDistance(steps, obj);
  if (dist == null) return '—';
  const digits = dist >= 100 ? 0 : 1;
  return `${dist.toFixed(digits)} ${obj.distanceUnit}`;
}

/** True when an entry holds a valid numeric steps count (0 counts as logged). */
export function hasActivityData(entry) {
  if (!entry || entry.steps == null || entry.steps === '') return false;
  const n = Number(entry.steps);
  return Number.isFinite(n) && n >= 0;
}

/** Sorted list of date keys that have Activity data logged. */
export function activityLogKeys(entries) {
  return Object.keys(entries || {})
    .filter((k) => hasActivityData(entries[k]))
    .sort();
}

/**
 * Returns an updated entry object (or null when empty) for `key` after setting or clearing
 * Activity fields, preserving all unrelated fields (Sleep and archived fields).
 */
export function mergeActivityLog(entries, key, { steps } = {}) {
  const existing = entries?.[key] || {};
  const next = Object.fromEntries(
    Object.entries(existing).filter(([k]) => !ACTIVITY_FIELDS.includes(k)),
  );
  if (steps != null && steps !== '' && Number.isFinite(Number(steps)) && Number(steps) >= 0) {
    next.steps = Math.round(Number(steps));
  }
  return Object.keys(next).length ? next : null;
}

export function daySteps(entries, key) {
  return hasActivityData(entries?.[key]) ? Number(entries[key].steps) : null;
}

/**
 * Positive 0..4 intensity level (no punitive "critical" failure state):
 *   0 = quiet/rest day (< 25% of goal)
 *   1 = moving (25%..59% of goal)
 *   2 = active (60%..99% of goal)
 *   3 = daily goal reached
 *   4 = stretch / bonus goal reached
 */
export function stepIntensityLevel(steps, obj) {
  if (steps == null || Number.isNaN(Number(steps))) return null;
  const v = Number(steps);
  if (obj.stretchGoal && v >= obj.stretchGoal) return 4;
  if (v >= obj.dailyGoal) return 3;
  if (v >= obj.dailyGoal * 0.6) return 2;
  if (v >= obj.dailyGoal * 0.25) return 1;
  return 0;
}

const LEVEL_STATUS = ['quiet', 'moving', 'active', 'goal', 'stretch'];

export function stepStatus(steps, obj) {
  const lvl = stepIntensityLevel(steps, obj);
  return lvl == null ? null : LEVEL_STATUS[lvl];
}

export const STEP_STATUS_LABELS = {
  stretch: 'Stretch goal',
  goal: 'Goal reached',
  active: 'Getting close',
  moving: 'Moving',
  quiet: 'Rest / light day',
};

/** Full Mon–Sun week breakdown with weekly total, active days, and pace vs weekly target. */
export function weekSummary(entries, mondayKey, settings, today) {
  const obj = activityObjectives(settings);
  const start = weekStart(mondayKey);
  const end = addDays(start, 6);
  const currentWeekStart = weekStart(today);
  const isCurrentWeek = start === currentWeekStart;
  const keys = dateRange(start, end);

  let totalSteps = 0;
  let loggedDays = 0;
  let activeDays = 0;
  let stretchDays = 0;
  let bestDay = null;
  let daysElapsed = 0;

  const days = keys.map((k, idx) => {
    const isFuture = k > today;
    const isToday = k === today;
    if (!isFuture) daysElapsed++;
    const steps = isFuture ? null : daySteps(entries, k);
    const logged = steps != null;
    const level = logged ? stepIntensityLevel(steps, obj) : null;
    const status = logged ? LEVEL_STATUS[level] : null;
    if (logged) {
      totalSteps += steps;
      loggedDays++;
      if (steps >= obj.dailyGoal) activeDays++;
      if (obj.stretchGoal && steps >= obj.stretchGoal) stretchDays++;
      if (!bestDay || steps > bestDay.steps) bestDay = { key: k, steps };
    }
    return { key: k, dowIndex: idx, steps, logged, level, status, isToday, isFuture };
  });

  const elapsed = Math.max(1, daysElapsed);
  const expectedByNow = Math.round((obj.weeklySteps / 7) * elapsed);
  const paceDelta = totalSteps - expectedByNow;
  const weeklyGoalMet = totalSteps >= obj.weeklySteps;
  const activeDaysGoalMet = activeDays >= obj.activeDaysPerWeek;
  const weekSuccess = weeklyGoalMet || activeDaysGoalMet;
  const avgSteps = loggedDays ? totalSteps / loggedDays : null;
  const progress = Math.min(1, totalSteps / Math.max(1, obj.weeklySteps));
  const remainingSteps = Math.max(0, obj.weeklySteps - totalSteps);

  return {
    weekStart: start,
    weekEnd: end,
    isCurrentWeek,
    daysElapsed: elapsed,
    days,
    totalSteps,
    loggedDays,
    activeDays,
    stretchDays,
    avgSteps,
    bestDay,
    expectedByNow,
    paceDelta,
    weeklyGoalMet,
    activeDaysGoalMet,
    weekSuccess,
    progress,
    remainingSteps,
  };
}

function entriesInRange(entries, start, end) {
  const out = {};
  for (const [k, v] of Object.entries(entries || {})) {
    if (start && k < start) continue;
    if (end && k > end) continue;
    out[k] = v;
  }
  return out;
}

/**
 * Consecutive weeks meeting either the weekly steps goal OR the weekly active-days goal.
 * An in-progress current week that hasn't hit the goal yet does not break an active streak.
 * Optionally scoped to `[start, end]` (always capped at `today`).
 */
export function weeklyStreak(entries, settings, today, { start = null, end = null } = {}) {
  const endBound = end && end < today ? end : today;
  const scoped = entriesInRange(entries, start, endBound);
  const keys = activityLogKeys(scoped);
  if (!keys.length) return { current: 0, best: 0, totalGoalWeeks: 0 };

  const firstWeek = start ? weekStart(start) : weekStart(keys[0]);
  const lastWeek = weekStart(endBound);
  const weeks = [];
  for (let w = firstWeek; w <= lastWeek; w = addDays(w, 7)) {
    weeks.push(weekSummary(scoped, w, settings, today));
  }

  let best = 0;
  let run = 0;
  let totalGoalWeeks = 0;
  for (const w of weeks) {
    if (w.weekSuccess) {
      run++;
      totalGoalWeeks++;
      best = Math.max(best, run);
    } else if (!w.isCurrentWeek) {
      run = 0;
    }
  }

  let current = 0;
  let idx = weeks.length - 1;
  if (idx >= 0 && weeks[idx].isCurrentWeek && !weeks[idx].weekSuccess) {
    idx--;
  }
  while (idx >= 0 && weeks[idx].weekSuccess) {
    current++;
    idx--;
  }

  return { current, best, totalGoalWeeks };
}

/** Monday-first monthly calendar grid + monthly totals for `(year, month)` (`month`: 0..11). */
export function monthCalendarData(entries, year, month, settings, today) {
  const obj = activityObjectives(settings);
  const firstDate = new Date(year, month, 1);
  const lastDate = new Date(year, month + 1, 0);
  const daysInMonth = lastDate.getDate();
  const leadingBlanks = (firstDate.getDay() + 6) % 7;

  const cells = [];
  for (let i = 0; i < leadingBlanks; i++) cells.push({ blank: true });

  let totalSteps = 0;
  let loggedDays = 0;
  let activeDays = 0;
  let stretchDays = 0;
  let bestDay = null;

  for (let d = 1; d <= daysInMonth; d++) {
    const key = toKey(new Date(year, month, d));
    const isFuture = key > today;
    const isToday = key === today;
    const steps = isFuture ? null : daySteps(entries, key);
    const logged = steps != null;
    const level = logged ? stepIntensityLevel(steps, obj) : null;
    const status = logged ? LEVEL_STATUS[level] : null;
    const goalProgress = logged ? Math.min(1, steps / Math.max(1, obj.dailyGoal)) : 0;

    if (logged) {
      totalSteps += steps;
      loggedDays++;
      if (steps >= obj.dailyGoal) activeDays++;
      if (obj.stretchGoal && steps >= obj.stretchGoal) stretchDays++;
      if (!bestDay || steps > bestDay.steps) bestDay = { key, steps };
    }

    cells.push({
      blank: false,
      day: d,
      key,
      isFuture,
      isToday,
      steps,
      logged,
      level,
      status,
      goalProgress,
    });
  }

  while (cells.length % 7 !== 0) cells.push({ blank: true });

  return {
    year,
    month,
    daysInMonth,
    cells,
    totalSteps,
    loggedDays,
    activeDays,
    stretchDays,
    avgSteps: loggedDays ? totalSteps / loggedDays : null,
    bestDay,
  };
}

/** Weekly volume series between `start` and `end` (Monday-based). */
export function activityWeeklySeries(entries, settings, start, end, today = end) {
  const weeks = [];
  for (let w = weekStart(start); w <= end; w = addDays(w, 7)) {
    weeks.push(weekSummary(entries, w, settings, today));
  }
  return weeks;
}

/** Personal records and cumulative milestones strictly as of `today` (optionally scoped to `[start, end]`). */
export function activityRecords(entries, settings, today, { start = null, end = null } = {}) {
  const endBound = end && end < today ? end : today;
  const scoped = entriesInRange(entries, start, endBound);
  const obj = activityObjectives(settings);
  const keys = activityLogKeys(scoped);
  if (!keys.length) {
    return {
      bestDay: null,
      bestWeek: null,
      currentMonthTotal: 0,
      currentMonthLogged: 0,
      totalSteps: 0,
      allTimeSteps: 0,
      totalLoggedDays: 0,
      totalActiveDays: 0,
      lastLogged: null,
    };
  }

  let bestDay = null;
  let totalSteps = 0;
  let totalActiveDays = 0;
  let currentMonthTotal = 0;
  let currentMonthLogged = 0;
  const monthPrefix = endBound.slice(0, 7);
  const weekTotals = new Map();

  for (const k of keys) {
    const steps = Number(scoped[k].steps);
    totalSteps += steps;
    if (steps >= obj.dailyGoal) totalActiveDays++;
    if (!bestDay || steps > bestDay.steps) bestDay = { key: k, steps };
    if (k.startsWith(monthPrefix)) {
      currentMonthTotal += steps;
      currentMonthLogged++;
    }
    const ws = weekStart(k);
    const cur = weekTotals.get(ws) || { weekStart: ws, totalSteps: 0, activeDays: 0, loggedDays: 0 };
    cur.totalSteps += steps;
    cur.loggedDays++;
    if (steps >= obj.dailyGoal) cur.activeDays++;
    weekTotals.set(ws, cur);
  }

  let bestWeek = null;
  for (const w of weekTotals.values()) {
    if (!bestWeek || w.totalSteps > bestWeek.totalSteps) bestWeek = w;
  }

  return {
    bestDay,
    bestWeek,
    currentMonthTotal,
    currentMonthLogged,
    totalSteps,
    allTimeSteps: totalSteps,
    totalLoggedDays: keys.length,
    totalActiveDays,
    lastLogged: keys.at(-1) ?? null,
  };
}

/** Momentum-focused insights comparing recent weeks, weekday/weekend rhythm, and sleep. */
export function activityInsights(entries, settings, today) {
  const scoped = entriesUpTo(entries, today);
  const obj = activityObjectives(settings);
  const out = [];

  const curWeekStart = weekStart(today);
  const prevWeekStart = addDays(curWeekStart, -7);
  const curW = weekSummary(scoped, curWeekStart, settings, today);
  const prevW = weekSummary(scoped, prevWeekStart, settings, today);

  if (curW.avgSteps != null && prevW.avgSteps != null && prevW.avgSteps > 0) {
    const pct = Math.round(((curW.avgSteps - prevW.avgSteps) / prevW.avgSteps) * 100);
    if (Math.abs(pct) >= 5) {
      out.push({
        good: pct > 0,
        text: `Daily average is ${pct > 0 ? 'up' : 'down'} ${Math.abs(pct)}% vs last week (${formatSteps(curW.avgSteps)} vs ${formatSteps(prevW.avgSteps)} steps/day).`,
      });
    }
  }

  const all = activityLogKeys(scoped);
  const wknd = compareBy(
    all,
    (k) => {
      const dow = fromKey(k).getDay();
      return dow === 0 || dow === 6;
    },
    (k) => Number(scoped[k].steps),
  );
  if (wknd.nYes >= 3 && wknd.nNo >= 3 && Math.abs(wknd.yes - wknd.no) >= 500) {
    const moreOnWeekends = wknd.yes > wknd.no;
    out.push({
      good: true,
      text: `You average ${formatSteps(Math.abs(wknd.yes - wknd.no))} more steps on ${moreOnWeekends ? 'weekends' : 'weekdays'} (${formatSteps(moreOnWeekends ? wknd.yes : wknd.no)} vs ${formatSteps(moreOnWeekends ? wknd.no : wknd.yes)}).`,
    });
  }

  const sleepCorr = compareBy(
    all,
    (k) => Number(scoped[k].steps) >= obj.dailyGoal,
    (k) => nightSleepHours(scoped, k),
  );
  if (sleepCorr.nYes >= 3 && sleepCorr.nNo >= 3 && Math.abs(sleepCorr.yes - sleepCorr.no) >= 0.25) {
    const moreSleep = sleepCorr.yes > sleepCorr.no;
    out.push({
      good: moreSleep,
      text: `On days you hit your ${formatSteps(obj.dailyGoal)} steps goal, you sleep ${formatHours(Math.abs(sleepCorr.yes - sleepCorr.no))} ${moreSleep ? 'more' : 'less'} that night (${formatHours(sleepCorr.yes)} vs ${formatHours(sleepCorr.no)}).`,
    });
  }

  return out;
}

/** Positive, human copy for the Overview progress card. */
export function activityOverviewMessage(todaySteps, week, obj, hasAnyHistory) {
  if (!hasAnyHistory) {
    return 'Tap below to record your first day of steps — weekly pace and streaks will build automatically.';
  }
  if (todaySteps == null) {
    if (week.weeklyGoalMet) return `Weekly step goal already hit (${formatSteps(week.totalSteps)} steps)! Tap to log today whenever you're ready.`;
    if (week.activeDaysGoalMet) return `You've hit ${week.activeDays}/${obj.activeDaysPerWeek} active days this week! Log today's steps to add to your total.`;
    return 'No steps logged yet today — tap to enter your step count.';
  }
  if (obj.stretchGoal && todaySteps >= obj.stretchGoal) {
    return `Stretch goal crushed — ${formatSteps(todaySteps)} steps today!`;
  }
  if (todaySteps >= obj.dailyGoal) {
    if (obj.stretchGoal) {
      return `Daily goal reached! ${formatSteps(obj.stretchGoal - todaySteps)} more steps for your stretch goal.`;
    }
    return `Daily goal reached — ${formatSteps(todaySteps)} steps today!`;
  }
  const toGoal = Math.max(0, obj.dailyGoal - todaySteps);
  if (todaySteps >= obj.dailyGoal * 0.6) {
    return `Almost there — just ${formatSteps(toGoal)} more steps to hit your daily goal.`;
  }
  return `${formatSteps(toGoal)} steps to go for today's goal. Every walk counts!`;
}
