// Motivation layer: achievements, quotes and personalised insights (pure logic).
import {
  addDays, avg, bedtimeMinutes, compareBy, dateRange, dayMetrics, dayScore, dayXp, formatHours,
  formatMinutes, levelFromXp, nightSleepHours, periodSummary, sleepDebtSeries, streak, tierStatus, tiers,
} from './stats.js';

export const QUOTES = [
  ['We are what we repeatedly do. Excellence, then, is not an act, but a habit.', 'Will Durant'],
  ['Small daily improvements over time lead to stunning results.', 'Robin Sharma'],
  ['Motivation is what gets you started. Habit is what keeps you going.', 'Jim Ryun'],
  ['Success is the sum of small efforts, repeated day in and day out.', 'Robert Collier'],
  ['The secret of getting ahead is getting started.', 'Mark Twain'],
  ['It does not matter how slowly you go as long as you do not stop.', 'Confucius'],
  ['Sleep is the golden chain that ties health and our bodies together.', 'Thomas Dekker'],
  ['Take care of your body. It’s the only place you have to live.', 'Jim Rohn'],
  ['Discipline is choosing between what you want now and what you want most.', 'Abraham Lincoln (attributed)'],
  ['You do not rise to the level of your goals. You fall to the level of your systems.', 'James Clear'],
  ['A journey of a thousand miles begins with a single step.', 'Lao Tzu'],
  ['Don’t break the chain.', 'Jerry Seinfeld'],
  ['What gets measured gets managed.', 'Peter Drucker'],
  ['Every action you take is a vote for the type of person you wish to become.', 'James Clear'],
];

export function quoteOfTheDay(key) {
  const n = key.split('-').reduce((a, b) => a * 31 + Number(b), 7);
  return QUOTES[Math.abs(n) % QUOTES.length];
}

/** Precomputes everything the achievements / dashboard need in a single pass. */
export function buildContext(entries, settings, today) {
  const allKeys = Object.keys(entries).sort();
  const first = allKeys[0] || today;
  const keys = dateRange(first < today ? first : today, today);
  const { objectives, habits } = settings;
  const tSleep = tiers(objectives, 'sleepHours');
  const tBed = tiers(objectives, 'bedtime');
  const tSteps = tiers(objectives, 'steps');

  const scores = Object.fromEntries(keys.map((k) => [k, dayScore(entries, k, settings)?.score ?? null]));
  const xp = keys.reduce((a, k) => a + dayXp(entries, k, settings), 0);

  const has = (k) => Boolean(entries[k]);
  const sleepOk = (k) => {
    const h = nightSleepHours(entries, k);
    return h == null ? null : ['ideal', 'goal'].includes(tierStatus(h, tSleep));
  };
  const bedOk = (k) => {
    const b = bedtimeMinutes(entries[k]?.bedtime);
    return b == null ? null : ['ideal', 'goal'].includes(tierStatus(b, tBed));
  };
  const stepsOk = (k) => (entries[k]?.steps == null ? null : entries[k].steps >= tSteps.goal);
  const noScreen = (k) => (entries[k]?.screenInBedMin == null ? null : entries[k].screenInBedMin === 0);

  const streaks = {
    logging: streak(keys, (k) => has(k) || null, today),
    sleep: streak(keys, sleepOk, addDays(today, -1)),
    bedtime: streak(keys, bedOk, today),
    steps: streak(keys, stepsOk, today),
    noScreen: streak(keys, noScreen, today),
    habits: Object.fromEntries(habits.map((h) => [h.id, streak(keys, (k) => {
      const v = entries[k]?.habits?.[h.id];
      return v == null ? null : Boolean(v);
    }, today)])),
  };

  const debt = sleepDebtSeries(entries, keys, objectives.sleepNeed ?? 7);
  return {
    entries, settings, today, keys, scores, xp, level: levelFromXp(xp), streaks, debt,
    sportCount: keys.filter((k) => entries[k]?.sport).length,
    maxSteps: Math.max(0, ...keys.map((k) => entries[k]?.steps ?? 0)),
    loggedDays: allKeys.length,
  };
}

const best = (s) => s.best;

export const ACHIEVEMENTS = [
  { id: 'first-log', icon: '🌱', name: 'First step', desc: 'Log your first day', target: 1, value: (c) => c.loggedDays },
  { id: 'log-7', icon: '📅', name: 'One week strong', desc: 'Log 7 days in a row', target: 7, value: (c) => best(c.streaks.logging) },
  { id: 'log-30', icon: '🗓️', name: 'Monthly ritual', desc: 'Log 30 days in a row', target: 30, value: (c) => best(c.streaks.logging) },
  { id: 'log-100', icon: '💯', name: 'Centurion', desc: 'Log 100 days in total', target: 100, value: (c) => c.loggedDays },
  { id: 'sleep-7', icon: '😴', name: 'Well rested', desc: '7 nights in a row at your sleep goal', target: 7, value: (c) => best(c.streaks.sleep) },
  { id: 'bed-5', icon: '🛏️', name: 'Early bird in training', desc: 'Go to bed on time 5 nights in a row', target: 5, value: (c) => best(c.streaks.bedtime) },
  { id: 'no-screen-7', icon: '📵', name: 'Screen-free nights', desc: '7 nights in a row without screens in bed', target: 7, value: (c) => best(c.streaks.noScreen) },
  { id: 'steps-goal-7', icon: '🚶', name: 'On the move', desc: 'Reach your steps goal 7 days in a row', target: 7, value: (c) => best(c.streaks.steps) },
  { id: 'steps-15k', icon: '🥾', name: 'Explorer', desc: 'Walk 15,000 steps in a single day', target: 15000, value: (c) => c.maxSteps },
  { id: 'sport-5', icon: '🏋️', name: 'Getting stronger', desc: 'Complete 5 workouts', target: 5, value: (c) => c.sportCount },
  { id: 'sport-25', icon: '💪', name: 'Athlete', desc: 'Complete 25 workouts', target: 25, value: (c) => c.sportCount },
  { id: 'perfect-day', icon: '⭐', name: 'Perfect day', desc: 'Score 90+ on a day', target: 1, value: (c) => Object.values(c.scores).filter((s) => s >= 90).length },
  { id: 'great-week', icon: '🏆', name: 'Great week', desc: '7 days in a row scoring 70+', target: 7, value: (c) => best(streak(c.keys, (k) => (c.scores[k] == null ? null : c.scores[k] >= 70), c.today)) },
  { id: 'debt-free', icon: '🔋', name: 'Fully recharged', desc: 'Pay off your sleep debt after accumulating 5h+', target: 1, value: (c) => {
    let peak = 0;
    for (const d of c.debt) {
      peak = Math.min(peak, d.debt);
      if (peak <= -5 && d.debt === 0) return 1;
    }
    return 0;
  } },
  { id: 'level-5', icon: '🚀', name: 'Level 5', desc: 'Reach level 5', target: 5, value: (c) => c.level.level },
  { id: 'level-10', icon: '👑', name: 'Level 10', desc: 'Reach level 10', target: 10, value: (c) => c.level.level },
  { id: 'weight-goal', icon: '🎯', name: 'Target weight', desc: 'Reach your weight objective', target: 1, value: (c) => {
    const t = c.settings.objectives.weightTarget;
    const w = c.keys.map((k) => c.entries[k]?.weight).filter((x) => x != null);
    return t != null && w.length > 1 && (w[0] >= t ? w.at(-1) <= t : w.at(-1) >= t) ? 1 : 0;
  } },
];

export function evaluateAchievements(ctx) {
  return ACHIEVEMENTS.map((a) => {
    const value = a.value(ctx);
    return { ...a, current: value, unlocked: value >= a.target, progress: Math.min(1, value / a.target) };
  });
}

const METRIC_LABELS = {
  sleepHours: 'sleep duration', bedtime: 'bedtime', wake: 'wake-up time', outOfBed: 'getting out of bed',
  screenInBed: 'screens in bed', phone: 'phone time', steps: 'daily steps', habits: 'your habits',
};

const FOCUS_TIPS = {
  sleepHours: 'Protect a fixed 8-hour sleep window and set a wind-down alarm 45 minutes before bed.',
  bedtime: 'Move your bedtime 15 minutes earlier each week instead of jumping straight to the target.',
  wake: 'Wake up at the same time every day, weekends included, and get daylight right away.',
  outOfBed: 'Put your alarm across the room so getting up is part of switching it off.',
  screenInBed: 'Charge your phone/tablet outside the bedroom; keep a paper book by the bed.',
  phone: 'Use app timers and keep notifications off for everything non-essential.',
  steps: 'Add a 20-minute walk after lunch or take calls on foot – it is about 2,500 steps.',
  habits: 'Pick the easiest habit and attach it to something you already do every day.',
};

/** The metric with the lowest average score in the last 7 days – the thing to focus on this week. */
export function weeklyFocus(entries, settings, today) {
  const keys = dateRange(addDays(today, -6), today);
  const totals = {};
  for (const k of keys) {
    const parts = dayScore(entries, k, settings)?.parts || {};
    for (const [m, s] of Object.entries(parts)) (totals[m] ||= []).push(s);
  }
  const ranked = Object.entries(totals).map(([m, s]) => [m, avg(s)]).sort((a, b) => a[1] - b[1]);
  if (!ranked.length) return null;
  const [metric, score] = ranked[0];
  return { metric, label: METRIC_LABELS[metric], score: Math.round(score), tip: FOCUS_TIPS[metric] };
}

function pct(a, b) {
  return b ? Math.round(((a - b) / Math.abs(b)) * 100) : null;
}

/** Human readable insights comparing this week to last week and correlations in the data. */
export function insights(entries, settings, today) {
  const out = [];
  const thisWeek = dateRange(addDays(today, -6), today);
  const lastWeek = dateRange(addDays(today, -13), addDays(today, -7));
  const a = periodSummary(entries, thisWeek, settings);
  const b = periodSummary(entries, lastWeek, settings);

  if (a.steps != null && b.steps != null) {
    const d = pct(a.steps, b.steps);
    if (d) out.push({ good: d > 0, text: `Steps are ${d > 0 ? 'up' : 'down'} ${Math.abs(d)}% vs last week (${Math.round(a.steps).toLocaleString()}/day).` });
  }
  if (a.sleepHours != null && b.sleepHours != null) {
    const d = a.sleepHours - b.sleepHours;
    if (Math.abs(d) >= 0.25) out.push({ good: d > 0, text: `You slept ${formatHours(Math.abs(d))} ${d > 0 ? 'more' : 'less'} per night than last week.` });
  }
  if (a.bedtime != null && b.bedtime != null) {
    const d = a.bedtime - b.bedtime;
    if (Math.abs(d) >= 15) out.push({ good: d < 0, text: `Your bedtime moved ${Math.round(Math.abs(d))} min ${d < 0 ? 'earlier' : 'later'} (avg ${formatMinutes(a.bedtime)}).` });
  }
  if (a.score != null && b.score != null) {
    const d = Math.round(a.score - b.score);
    if (d) out.push({ good: d > 0, text: `Average daily score ${d > 0 ? 'improved' : 'dropped'} by ${Math.abs(d)} points.` });
  }

  const all = Object.keys(entries).sort();
  const screen = compareBy(all, (k) => (entries[k]?.screenInBedMin == null ? null : entries[k].screenInBedMin > 0), (k) => nightSleepHours(entries, k));
  if (screen.nYes >= 3 && screen.nNo >= 3 && Math.abs(screen.yes - screen.no) >= 0.2) {
    out.push({ good: screen.no > screen.yes, insight: true, text: `On nights without screens in bed you sleep ${formatHours(Math.abs(screen.no - screen.yes))} ${screen.no > screen.yes ? 'more' : 'less'} (${formatHours(screen.no)} vs ${formatHours(screen.yes)}).` });
  }
  const sport = compareBy(all, (k) => Boolean(entries[k]?.sport), (k) => nightSleepHours(entries, k));
  if (sport.nYes >= 3 && sport.nNo >= 3 && Math.abs(sport.yes - sport.no) >= 0.2) {
    out.push({ good: sport.yes > sport.no, insight: true, text: `After a workout day you sleep ${formatHours(Math.abs(sport.yes - sport.no))} ${sport.yes > sport.no ? 'more' : 'less'} on average.` });
  }
  const lateBed = compareBy(all, (k) => {
    const bm = bedtimeMinutes(entries[k]?.bedtime);
    return bm == null ? null : bm > 24 * 60;
  }, (k) => dayMetrics(entries, addDays(k, 1)).outOfBed);
  if (lateBed.nYes >= 3 && lateBed.nNo >= 3 && Math.abs(lateBed.yes - lateBed.no) >= 5) {
    out.push({ good: lateBed.no < lateBed.yes, insight: true, text: `After going to bed past midnight, it takes you ${Math.round(lateBed.yes)} min to get out of bed vs ${Math.round(lateBed.no)} min otherwise.` });
  }
  return out;
}

/** Short encouraging message based on today's situation. */
export function motivationMessage(ctx) {
  const { streaks, entries, today } = ctx;
  if (!ctx.loggedDays) return 'Welcome! Log your first day to start building momentum.';
  if (!entries[today] && streaks.logging.current > 0) return `🔥 ${streaks.logging.current}-day logging streak – log today to keep it alive!`;
  if (!entries[today]) {
    const last = Object.keys(entries).sort().at(-1);
    return `Welcome back! Your last log was on ${last}. Every comeback starts with one day – log today.`;
  }
  const s = ctx.scores[today];
  if (s >= 90) return '⭐ Outstanding day! This is exactly who you are becoming.';
  if (s >= 70) return '💪 Solid day. Consistency like this compounds.';
  if (s != null) return 'Every logged day counts. Tomorrow is a fresh chance to beat today’s score.';
  return 'Nice, today is logged. Keep the chain going!';
}
