// Pure activity statistics, scoring, streaks, and insights logic (no DOM access for unit testing).
import {
  addDays,
  avg,
  compareBy,
  dateRange,
  entriesUpTo,
  formatHours,
  fromKey,
  nightSleepHours,
  streak,
  tierScore,
  tierStatus,
  tiers,
  weekStart,
} from './stats.js';

/** Entry fields managed by the Activity category. All other fields (Sleep, archived) are preserved untouched. */
export const ACTIVITY_FIELDS = ['steps'];

export const ACTIVITY_SCORE_WEIGHTS = {
  steps: 100,
};

export function formatSteps(v) {
  if (v == null || Number.isNaN(Number(v))) return '—';
  return Math.round(Number(v)).toLocaleString();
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
 * Activity fields, preserving all unrelated fields (Sleep fields and archived fields).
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

/** All Activity metric values for a single day. */
export function activityDayMetrics(entries, key) {
  const e = entries?.[key];
  return {
    steps: hasActivityData(e) ? Number(e.steps) : null,
  };
}

/** Daily Activity score (0..100) for `key`, or null when `key` is missing. */
export function activityDayScore(entries, key, settings) {
  if (!entries?.[key]) return null;
  if (!hasActivityData(entries[key])) return { score: null, parts: {} };
  const m = activityDayMetrics(entries, key);
  const parts = {};
  for (const metric of Object.keys(ACTIVITY_SCORE_WEIGHTS)) {
    const s = tierScore(m[metric], tiers(settings.objectives, metric));
    if (s != null) parts[metric] = s;
  }
  let total = 0;
  let weight = 0;
  for (const [k, s] of Object.entries(parts)) {
    total += s * ACTIVITY_SCORE_WEIGHTS[k];
    weight += ACTIVITY_SCORE_WEIGHTS[k];
  }
  if (!weight) return { score: null, parts };
  return { score: Math.round(total / weight), parts };
}

/** Aggregate Activity summary across a list of date keys. */
export function activityPeriodSummary(entries, keys, settings) {
  const tSteps = tiers(settings.objectives, 'steps');
  const stepValues = [];
  let totalSteps = 0;
  let bestSteps = null;
  let bestStepsKey = null;
  let goalDays = 0;
  let idealDays = 0;
  const scores = [];

  for (const k of keys) {
    const e = entries?.[k];
    if (!hasActivityData(e)) continue;
    const v = Number(e.steps);
    stepValues.push(v);
    totalSteps += v;
    if (bestSteps == null || v > bestSteps) {
      bestSteps = v;
      bestStepsKey = k;
    }
    const st = tierStatus(v, tSteps);
    if (st === 'ideal' || st === 'goal') goalDays++;
    if (st === 'ideal') idealDays++;
    const sc = activityDayScore(entries, k, settings)?.score ?? null;
    if (sc != null) scores.push(sc);
  }

  return {
    days: keys.length,
    logged: stepValues.length,
    steps: avg(stepValues),
    totalSteps: stepValues.length ? totalSteps : null,
    bestSteps,
    bestStepsKey,
    goalDays,
    idealDays,
    score: avg(scores),
  };
}

/** Monday-based weekly Activity summaries from `start` through `end`. */
export function activityWeeklySummaries(entries, settings, start, end) {
  const weeks = [];
  for (let w = weekStart(start); w <= end; w = addDays(w, 7)) {
    const keys = dateRange(w, addDays(w, 6)).filter((k) => k >= start && k <= end);
    weeks.push({ week: w, ...activityPeriodSummary(entries, keys, settings) });
  }
  return weeks;
}

/**
 * Average daily steps over the past `days` days ending on `today`, plus how the most recent
 * logged day in that window affected the average ('up' | 'down' | 'flat' | null).
 */
export function recentStepsTrend(entries, today, { days = 14, flatThreshold = 50 } = {}) {
  const keys = dateRange(addDays(today, -(days - 1)), today);
  const logged = [];
  for (const k of keys) {
    if (hasActivityData(entries?.[k])) {
      logged.push({ key: k, steps: Number(entries[k].steps) });
    }
  }
  if (!logged.length) {
    return { average: null, previous: null, delta: null, direction: null, lastKey: null, lastSteps: null, count: 0 };
  }
  const average = avg(logged.map((d) => d.steps));
  const last = logged.at(-1);
  if (logged.length < 2) {
    return { average, previous: null, delta: null, direction: null, lastKey: last.key, lastSteps: last.steps, count: 1 };
  }
  const previous = avg(logged.slice(0, -1).map((d) => d.steps));
  const delta = average - previous;
  const eps = 1e-9;
  const direction = delta >= flatThreshold - eps
    ? 'up'
    : delta <= -(flatThreshold - eps)
      ? 'down'
      : 'flat';
  return { average, previous, delta, direction, lastKey: last.key, lastSteps: last.steps, count: logged.length };
}

/** Precomputes everything the Activity dashboard needs in a single pass, strictly as of `today`. */
export function buildActivityContext(entries, settings, today) {
  const scoped = entriesUpTo(entries, today);
  const allKeys = activityLogKeys(scoped);
  const first = allKeys[0] || today;
  const keys = dateRange(first < today ? first : today, today);
  const tSteps = tiers(settings.objectives, 'steps');

  const scores = Object.fromEntries(keys.map((k) => [k, activityDayScore(scoped, k, settings)?.score ?? null]));

  const goalOk = (k) => {
    if (!hasActivityData(scoped[k])) return null;
    return ['ideal', 'goal'].includes(tierStatus(Number(scoped[k].steps), tSteps));
  };
  const idealOk = (k) => {
    if (!hasActivityData(scoped[k])) return null;
    return tierStatus(Number(scoped[k].steps), tSteps) === 'ideal';
  };

  const streaks = {
    goal: streak(keys, goalOk, today),
    ideal: streak(keys, idealOk, today),
    logging: streak(keys, (k) => hasActivityData(scoped[k]) || null, today),
  };

  let bestSteps = null;
  let bestStepsKey = null;
  for (const k of allKeys) {
    const v = Number(scoped[k].steps);
    if (bestSteps == null || v > bestSteps) {
      bestSteps = v;
      bestStepsKey = k;
    }
  }

  return {
    entries: scoped,
    settings,
    today,
    keys,
    scores,
    streaks,
    bestSteps,
    bestStepsKey,
    loggedDays: allKeys.length,
    lastLogged: allKeys.at(-1) ?? null,
  };
}

/** Weekly focus tip when recent steps average is below ideal. */
export function activityWeeklyFocus(entries, settings, today) {
  const scoped = entriesUpTo(entries, today);
  const keys = dateRange(addDays(today, -6), today);
  const sum = activityPeriodSummary(scoped, keys, settings);
  if (sum.score == null) return null;
  const score = Math.round(sum.score);
  const tSteps = tiers(settings.objectives, 'steps');
  let tip;
  if (score >= 85) {
    tip = `You're averaging ${formatSteps(sum.steps)} steps/day this week — great momentum. Keep protecting your daily walking routine.`;
  } else if (sum.steps != null && tSteps && sum.steps < tSteps.goal) {
    const gap = Math.max(0, Math.round(tSteps.goal - sum.steps));
    tip = `You're about ${formatSteps(gap)} steps/day shy of your ${formatSteps(tSteps.goal)} goal. A 20-minute walk after lunch or taking calls on foot adds ~2,500 steps.`;
  } else {
    tip = 'Add a 20-minute walk after lunch or take calls on foot — it is about 2,500 steps toward your ideal target.';
  }
  return { metric: 'steps', label: 'daily steps', score, tip };
}

/** Human-readable insights for Activity comparing weeks, weekday vs weekend, and sleep correlation. */
export function activityInsights(entries, settings, today) {
  const scoped = entriesUpTo(entries, today);
  const out = [];
  const thisWeek = dateRange(addDays(today, -6), today);
  const lastWeek = dateRange(addDays(today, -13), addDays(today, -7));
  const a = activityPeriodSummary(scoped, thisWeek, settings);
  const b = activityPeriodSummary(scoped, lastWeek, settings);

  if (a.steps != null && b.steps != null && b.steps > 0) {
    const pct = Math.round(((a.steps - b.steps) / b.steps) * 100);
    if (Math.abs(pct) >= 5) {
      out.push({
        good: pct > 0,
        text: `Steps are ${pct > 0 ? 'up' : 'down'} ${Math.abs(pct)}% vs last week (avg ${formatSteps(a.steps)}/day).`,
      });
    }
  }
  if (a.score != null && b.score != null) {
    const d = Math.round(a.score - b.score);
    if (Math.abs(d) >= 3) {
      out.push({
        good: d > 0,
        text: `Average activity score ${d > 0 ? 'improved' : 'dropped'} by ${Math.abs(d)} points vs last week.`,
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

  const tSteps = tiers(settings.objectives, 'steps');
  if (tSteps) {
    const sleepCorr = compareBy(
      all,
      (k) => Number(scoped[k].steps) >= tSteps.goal,
      (k) => nightSleepHours(scoped, k),
    );
    if (sleepCorr.nYes >= 3 && sleepCorr.nNo >= 3 && Math.abs(sleepCorr.yes - sleepCorr.no) >= 0.25) {
      const moreSleep = sleepCorr.yes > sleepCorr.no;
      out.push({
        good: moreSleep,
        text: `After hitting your steps goal, you sleep ${formatHours(Math.abs(sleepCorr.yes - sleepCorr.no))} ${moreSleep ? 'more' : 'less'} that night (${formatHours(sleepCorr.yes)} vs ${formatHours(sleepCorr.no)}).`,
      });
    }
  }

  return out;
}

/** Short encouraging message for the Activity dashboard hero. */
export function activityMotivationMessage(ctx) {
  const { streaks, entries, today, settings } = ctx;
  const tSteps = tiers(settings.objectives, 'steps');
  if (!ctx.loggedDays) return 'Welcome! Log your first day of steps to start tracking your activity.';
  if (!hasActivityData(entries[today])) {
    if (streaks.goal.current > 0) {
      return `${streaks.goal.current}-day steps goal streak — log today's steps to keep it going.`;
    }
    if (streaks.logging.current > 0) {
      return `${streaks.logging.current}-day logging streak — log today's steps to keep it going.`;
    }
    return `Welcome back! Your last activity log was on ${ctx.lastLogged}. Log today's steps to pick up where you left off.`;
  }
  const steps = Number(entries[today].steps);
  const st = tierStatus(steps, tSteps);
  if (st === 'ideal') return `Crushed it — ${formatSteps(steps)} steps today! Keep this active momentum going.`;
  if (st === 'goal') {
    const toIdeal = tSteps ? Math.max(0, Math.round(tSteps.ideal - steps)) : 0;
    return toIdeal > 0
      ? `Steps goal reached! ${formatSteps(toIdeal)} more steps to reach your ideal target.`
      : 'Steps goal reached! Solid consistency today.';
  }
  const toGoal = tSteps ? Math.max(0, Math.round(tSteps.goal - steps)) : 0;
  if (toGoal > 0) return `${formatSteps(steps)} steps logged — ${formatSteps(toGoal)} more to hit your daily goal.`;
  return `${formatSteps(steps)} steps logged today.`;
}
