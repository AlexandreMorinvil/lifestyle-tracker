// @ts-check
// Sleep insights layer: streaks, weekly focus and personalised insights (pure logic).
import {
  addDays,
  avg,
  bedtimeMinutes,
  compareBy,
  dateRange,
  dayMetrics,
  dayScore,
  entriesUpTo,
  formatBedtime,
  formatHours,
  hasSleepData,
  nightSleepHours,
  periodSummary,
  sleepDebtSeries,
  streak,
  tierStatus,
  tiers,
} from './stats.js';

/** @import { EntriesByDate, Settings } from './types.js' */

/** @typedef {{ current: number, best: number }} Streak */

/**
 * Everything the sleep dashboard needs, computed once, from `buildContext()`.
 * @typedef {object} SleepContext
 * @property {EntriesByDate} entries Entries up to `today` only.
 * @property {Settings} settings
 * @property {string} today
 * @property {string[]} keys Every day from the first logged day to `today`.
 * @property {Record<string, number | null>} scores Sleep score per day of `keys`.
 * @property {{ logging: Streak, sleep: Streak, bedtime: Streak, noScreen: Streak }} streaks
 * @property {{ key: string, hours: number | null, debt: number }[]} debt Running sleep debt per day.
 * @property {number} loggedDays Days with sleep data.
 * @property {string | null} lastLogged Most recent day with sleep data.
 */

/** @typedef {{ good: boolean, text: string }} Insight */

/**
 * Precomputes everything the dashboard needs in a single pass, strictly as of `today`.
 * @param {EntriesByDate} entries
 * @param {Settings} settings
 * @param {string} today
 * @returns {SleepContext}
 */
export function buildContext(entries, settings, today) {
  const scoped = entriesUpTo(entries, today);
  const allKeys = Object.keys(scoped)
    .filter((k) => hasSleepData(scoped[k]))
    .sort();
  const first = allKeys[0] || today;
  const keys = dateRange(first < today ? first : today, today);
  const { objectives } = settings;
  const tSleep = tiers(objectives, 'sleepHours');
  const tBed = tiers(objectives, 'bedtime');

  const scores = Object.fromEntries(keys.map((k) => [k, dayScore(scoped, k, settings)?.score ?? null]));

  /** @param {ReturnType<typeof tierStatus>} status */
  const onTarget = (status) => status === 'ideal' || status === 'goal';
  /** @param {string} k */
  const sleepOk = (k) => {
    const h = nightSleepHours(scoped, k);
    return h == null ? null : onTarget(tierStatus(h, tSleep));
  };
  /** @param {string} k */
  const bedOk = (k) => {
    const b = bedtimeMinutes(scoped[k]?.bedtime);
    return b == null ? null : onTarget(tierStatus(b, tBed));
  };
  const noScreen = (k) => (scoped[k]?.screenInBedMin == null ? null : scoped[k].screenInBedMin === 0);

  const streaks = {
    logging: streak(keys, (k) => hasSleepData(scoped[k]) || null, today),
    sleep: streak(keys, sleepOk, addDays(today, -1)),
    bedtime: streak(keys, bedOk, today),
    noScreen: streak(keys, noScreen, today),
  };

  return {
    entries: scoped,
    settings,
    today,
    keys,
    scores,
    streaks,
    debt: sleepDebtSeries(scoped, keys, objectives.sleepNeed ?? 7),
    loggedDays: allKeys.length,
    lastLogged: allKeys.at(-1) ?? null,
  };
}

/** @type {Record<string, string>} */
const METRIC_LABELS = {
  sleepHours: 'sleep duration',
  bedtime: 'bedtime',
  wake: 'wake-up time',
  outOfBed: 'getting out of bed',
  screenInBed: 'screens in bed',
};

/** @type {Record<string, string>} */
const FOCUS_TIPS = {
  sleepHours: 'Protect a fixed 8-hour sleep window and set a wind-down alarm 45 minutes before bed.',
  bedtime: 'Move your bedtime 15 minutes earlier each week instead of jumping straight to the target.',
  wake: 'Wake up at the same time every day, weekends included, and get daylight right away.',
  outOfBed: 'Put your alarm across the room so getting up is part of switching it off.',
  screenInBed: 'Charge your phone/tablet outside the bedroom; keep a paper book by the bed.',
};

/**
 * The metric with the lowest average score in the last 7 days – the thing to focus on this week.
 * @param {EntriesByDate} entries
 * @param {Settings} settings
 * @param {string} today
 * @returns {{ metric: string, label: string, score: number, tip: string } | null} `null` without scored days.
 */
export function weeklyFocus(entries, settings, today) {
  const scoped = entriesUpTo(entries, today);
  const keys = dateRange(addDays(today, -6), today);
  /** @type {Record<string, number[]>} */
  const totals = {};
  for (const k of keys) {
    const parts = dayScore(scoped, k, settings)?.parts || {};
    for (const [m, s] of Object.entries(parts)) (totals[m] ||= []).push(s);
  }
  const ranked = Object.entries(totals)
    .map(([m, s]) => /** @type {[string, number]} */ ([m, avg(s)]))
    .sort((a, b) => a[1] - b[1]);
  if (!ranked.length) return null;
  const [metric, score] = ranked[0];
  return { metric, label: METRIC_LABELS[metric], score: Math.round(score), tip: FOCUS_TIPS[metric] };
}

/**
 * Human readable insights comparing this week to last week and correlations in the data, as of `today`.
 * @param {EntriesByDate} entries
 * @param {Settings} settings
 * @param {string} today
 * @returns {Insight[]}
 */
export function insights(entries, settings, today) {
  const scoped = entriesUpTo(entries, today);
  /** @type {Insight[]} */
  const out = [];
  const thisWeek = dateRange(addDays(today, -6), today);
  const lastWeek = dateRange(addDays(today, -13), addDays(today, -7));
  const a = periodSummary(scoped, thisWeek, settings);
  const b = periodSummary(scoped, lastWeek, settings);

  if (a.sleepHours != null && b.sleepHours != null) {
    const d = a.sleepHours - b.sleepHours;
    if (Math.abs(d) >= 0.25)
      out.push({
        good: d > 0,
        text: `You slept ${formatHours(Math.abs(d))} ${d > 0 ? 'more' : 'less'} per night than last week.`,
      });
  }
  if (a.bedtime != null && b.bedtime != null) {
    const d = a.bedtime - b.bedtime;
    if (Math.abs(d) >= 15)
      out.push({
        good: d < 0,
        text: `Your bedtime moved ${Math.round(Math.abs(d))} min ${d < 0 ? 'earlier' : 'later'} (avg ${formatBedtime(a.bedtime)}).`,
      });
  }
  if (a.score != null && b.score != null) {
    const d = Math.round(a.score - b.score);
    if (d)
      out.push({
        good: d > 0,
        text: `Average sleep score ${d > 0 ? 'improved' : 'dropped'} by ${Math.abs(d)} points.`,
      });
  }

  const all = Object.keys(scoped).sort();
  const screen = compareBy(
    all,
    (k) => (scoped[k]?.screenInBedMin == null ? null : scoped[k].screenInBedMin > 0),
    (k) => nightSleepHours(scoped, k),
  );
  if (
    screen.yes != null &&
    screen.no != null &&
    screen.nYes >= 3 &&
    screen.nNo >= 3 &&
    Math.abs(screen.yes - screen.no) >= 0.2
  ) {
    out.push({
      good: screen.no > screen.yes,
      text: `On nights without screens in bed you sleep ${formatHours(Math.abs(screen.no - screen.yes))} ${screen.no > screen.yes ? 'more' : 'less'} (${formatHours(screen.no)} vs ${formatHours(screen.yes)}).`,
    });
  }
  const lateBed = compareBy(
    all,
    (k) => {
      const bm = bedtimeMinutes(scoped[k]?.bedtime);
      return bm == null ? null : bm > 24 * 60;
    },
    (k) => dayMetrics(scoped, addDays(k, 1)).outOfBed,
  );
  if (
    lateBed.yes != null &&
    lateBed.no != null &&
    lateBed.nYes >= 3 &&
    lateBed.nNo >= 3 &&
    Math.abs(lateBed.yes - lateBed.no) >= 5
  ) {
    out.push({
      good: lateBed.no < lateBed.yes,
      text: `After going to bed past midnight, it takes you ${Math.round(lateBed.yes)} min to get out of bed vs ${Math.round(lateBed.no)} min otherwise.`,
    });
  }
  return out;
}

/**
 * Short encouraging message based on today's situation.
 * @param {SleepContext} ctx
 * @returns {string}
 */
export function motivationMessage(ctx) {
  const { streaks, entries, today } = ctx;
  if (!ctx.loggedDays) return 'Welcome! Log your first night to start tracking your sleep.';
  if (!hasSleepData(entries[today]) && streaks.sleep.current > 0)
    return `${streaks.sleep.current}-night sleep goal streak – log today to keep it going.`;
  if (!hasSleepData(entries[today]) && streaks.logging.current > 0)
    return `${streaks.logging.current}-day logging streak – log today to keep it going.`;
  if (!hasSleepData(entries[today]))
    return `Welcome back! Your last log was on ${ctx.lastLogged}. Log today to pick up where you left off.`;
  const s = ctx.scores[today];
  if (s != null && s >= 85) return 'Great sleep! Keep this rhythm going.';
  if (s != null && s >= 70) return 'Solid night. Consistency is what makes the difference.';
  if (s != null) return 'Every logged night helps. Tonight is a fresh chance to rest better.';
  return 'Nice, today is logged.';
}

/**
 * Time-of-day greeting for the landing page hero (hour: 0..23).
 * @param {number} hour
 * @param {string | null} [name]
 * @returns {string}
 */
export function homeGreeting(hour, name = '') {
  const trimmed = String(name || '').trim();
  const who = trimmed ? `, ${trimmed}` : '';
  if (hour < 4) return `It's late${who} — time to get some sleep`;
  if (hour < 10) return `Good morning${who} — rise and shine`;
  if (hour < 12) return `Almost noon${who} — hope your morning is going well`;
  if (hour < 18) return `Good afternoon${who} — hope your day is going well`;
  if (hour < 22) return `Good evening${who} — time to unwind from the day`;
  return `Good night${who} — time to wind down for sleep`;
}
