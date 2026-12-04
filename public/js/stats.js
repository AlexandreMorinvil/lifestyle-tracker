// Pure statistics / scoring logic. No DOM access so it can be unit-tested with `node --test`.

export const DEFAULT_OBJECTIVES = {
  weightTarget: 165,
  bodyFatTarget: 11,
  sleepHours: { ideal: 8, goal: 7, critical: 4 },
  sleepNeed: 7,
  bedtime: { ideal: '22:30', goal: '23:00', critical: '01:00' },
  wake: { ideal: '05:30', goal: '07:00', critical: '10:00' },
  outOfBed: { ideal: 1, goal: 5, critical: 30 },
  phone: { ideal: 120, goal: 180, critical: 300 },
  screenInBed: { ideal: 0, goal: 15, critical: 90 },
  steps: { ideal: 10000, goal: 7000, critical: 2000 },
  deepWork: { ideal: 4, goal: 2, critical: 0 },
  sportPerWeek: 3,
};

export const DEFAULT_HABITS = [
  { id: 'healthy-food', name: 'Ate healthy', icon: '🥗' },
  { id: 'no-late-food', name: 'No eating late at night', icon: '🌙' },
  { id: 'learning', name: 'Learned something', icon: '📚' },
  { id: 'social', name: 'Social connection', icon: '🤝' },
];

export const DEFAULT_SETTINGS = {
  profile: { name: '', heightCm: null, weightUnit: 'lb' },
  objectives: DEFAULT_OBJECTIVES,
  habits: DEFAULT_HABITS,
};

// Metrics where a lower value is better.
const LOWER_IS_BETTER = new Set(['bedtime', 'wake', 'outOfBed', 'phone', 'screenInBed']);

export const SCORE_WEIGHTS = {
  sleepHours: 25,
  bedtime: 15,
  wake: 10,
  outOfBed: 5,
  screenInBed: 10,
  phone: 10,
  steps: 15,
  habits: 20,
};

export function mergeSettings(settings = {}) {
  const objectives = { ...DEFAULT_OBJECTIVES };
  for (const [k, v] of Object.entries(settings.objectives || {})) {
    if (v == null) continue;
    objectives[k] = typeof v === 'object' ? { ...DEFAULT_OBJECTIVES[k], ...stripNulls(v) } : v;
  }
  return {
    profile: { ...DEFAULT_SETTINGS.profile, ...(settings.profile || {}) },
    objectives,
    habits: Array.isArray(settings.habits) ? settings.habits : DEFAULT_HABITS,
  };
}

function stripNulls(o) {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v != null && v !== ''));
}

// ---------- dates & times ----------

export function toKey(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function fromKey(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(key, n) {
  const d = fromKey(key);
  d.setDate(d.getDate() + n);
  return toKey(d);
}

export function daysBetween(a, b) {
  return Math.round((fromKey(b) - fromKey(a)) / 86400000);
}

export function dateRange(start, end) {
  const out = [];
  for (let k = start; k <= end; k = addDays(k, 1)) out.push(k);
  return out;
}

/** "HH:MM" -> minutes since midnight, or null. */
export function toMinutes(hhmm) {
  if (typeof hhmm !== 'string') return null;
  const m = hhmm.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

/** Bedtimes before noon belong to the following night (e.g. 01:30 -> 25:30). */
export function bedtimeMinutes(hhmm) {
  const m = toMinutes(hhmm);
  if (m == null) return null;
  return m < 12 * 60 ? m + 1440 : m;
}

export function formatMinutes(min) {
  if (min == null || Number.isNaN(min)) return '—';
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

export function formatHours(h) {
  if (h == null || Number.isNaN(h)) return '—';
  const sign = h < 0 ? '-' : '';
  const total = Math.round(Math.abs(h) * 60);
  const hh = Math.floor(total / 60);
  const mm = total % 60;
  return `${sign}${hh}h${mm ? String(mm).padStart(2, '0') : ''}`;
}

// ---------- per-day derived metrics ----------

/**
 * Hours slept during the night that starts on `key`: bedtime of `key` until wake time of the next day.
 * Mirrors the original workbook formula ((1 + wake[D+1]) - bedtime[D]) * 24.
 */
export function nightSleepHours(entries, key) {
  const bed = bedtimeMinutes(entries[key]?.bedtime);
  const wake = toMinutes(entries[addDays(key, 1)]?.wake);
  if (bed == null || wake == null) return null;
  const hours = (wake + 1440 - bed) / 60;
  return hours > 0 && hours < 20 ? hours : null;
}

export function outOfBedMinutes(entry) {
  const w = toMinutes(entry?.wake);
  const o = toMinutes(entry?.outOfBed);
  if (w == null || o == null) return null;
  const diff = o - w;
  return diff >= 0 ? diff : diff + 1440;
}

export function deepWorkHours(entry) {
  if (entry?.workHours == null) return null;
  return Math.max(0, entry.workHours - (entry.shallowHours || 0));
}

/** All raw metric values attributed to a day (sleep = the night that ended this morning). */
export function dayMetrics(entries, key) {
  const e = entries[key] || {};
  const wake = toMinutes(e.wake);
  return {
    sleepHours: nightSleepHours(entries, addDays(key, -1)),
    bedtime: bedtimeMinutes(e.bedtime),
    wake,
    outOfBed: outOfBedMinutes(e),
    screenInBed: e.screenInBedMin ?? null,
    phone: e.phoneMin ?? null,
    steps: e.steps ?? null,
    deepWork: deepWorkHours(e),
    workHours: e.workHours ?? null,
    weight: e.weight ?? null,
    bodyFat: e.bodyFat ?? null,
    sport: Boolean(e.sport),
  };
}

// ---------- objective tiers ----------

function tierValue(metric, v) {
  if (metric === 'bedtime') return bedtimeMinutes(v);
  if (metric === 'wake') return toMinutes(v);
  return typeof v === 'number' ? v : Number(v);
}

export function tiers(objectives, metric) {
  const t = objectives[metric];
  if (!t) return null;
  return {
    ideal: tierValue(metric, t.ideal),
    goal: tierValue(metric, t.goal),
    critical: tierValue(metric, t.critical),
    lowerIsBetter: LOWER_IS_BETTER.has(metric),
  };
}

/** 0..100 score of a value against ideal / goal / critical thresholds. */
export function tierScore(value, t) {
  if (value == null || !t) return null;
  const s = t.lowerIsBetter ? -1 : 1;
  const v = s * value, ideal = s * t.ideal, goal = s * t.goal, critical = s * t.critical;
  if (v >= ideal) return 100;
  if (v >= goal) return ideal === goal ? 100 : 75 + (25 * (v - goal)) / (ideal - goal);
  if (v <= critical) return 0;
  return goal === critical ? 0 : (75 * (v - critical)) / (goal - critical);
}

/** 'ideal' | 'goal' | 'warning' | 'critical' | null */
export function tierStatus(value, t) {
  if (value == null || !t) return null;
  const s = t.lowerIsBetter ? -1 : 1;
  const v = s * value;
  if (v >= s * t.ideal) return 'ideal';
  if (v >= s * t.goal) return 'goal';
  if (v > s * t.critical) return 'warning';
  return 'critical';
}

// ---------- daily score / XP ----------

export function habitCompletion(entry, habits) {
  if (!entry?.habits || !habits.length) return null;
  const tracked = habits.filter((h) => h.id in entry.habits);
  if (!tracked.length) return null;
  return tracked.filter((h) => entry.habits[h.id]).length / tracked.length;
}

export function dayScore(entries, key, settings) {
  if (!entries[key]) return null;
  const { objectives, habits } = settings;
  const m = dayMetrics(entries, key);
  const parts = {};
  for (const metric of ['sleepHours', 'bedtime', 'wake', 'outOfBed', 'screenInBed', 'phone', 'steps']) {
    const s = tierScore(m[metric], tiers(objectives, metric));
    if (s != null) parts[metric] = s;
  }
  const hc = habitCompletion(entries[key], habits);
  if (hc != null) parts.habits = hc * 100;

  let total = 0, weight = 0;
  for (const [k, s] of Object.entries(parts)) {
    total += s * SCORE_WEIGHTS[k];
    weight += SCORE_WEIGHTS[k];
  }
  if (!weight) return { score: null, parts };
  return { score: Math.round(total / weight), parts };
}

export function dayXp(entries, key, settings) {
  const e = entries[key];
  if (!e) return 0;
  const s = dayScore(entries, key, settings)?.score ?? 0;
  const habitsDone = Object.values(e.habits || {}).filter(Boolean).length;
  return 10 + s + (e.sport ? 30 : 0) + habitsDone * 5;
}

export function levelFromXp(xp) {
  // Level n requires 150 * n * (n - 1) / 2 total XP: each level costs 150 more than the previous.
  let level = 1;
  while (150 * ((level + 1) * level) / 2 <= xp) level++;
  const base = (150 * level * (level - 1)) / 2;
  const next = (150 * (level + 1) * level) / 2;
  return { level, xp, into: xp - base, needed: next - base, progress: (xp - base) / (next - base) };
}

export const LEVEL_TITLES = [
  'Beginner', 'Starter', 'Committed', 'Consistent', 'Disciplined', 'Focused',
  'Resilient', 'Unstoppable', 'Master of Habits', 'Legend',
];

export function levelTitle(level) {
  return LEVEL_TITLES[Math.min(level - 1, LEVEL_TITLES.length - 1)];
}

// ---------- streaks ----------

/**
 * Current and best streak of consecutive days satisfying `predicate(key)`.
 * predicate returns true / false / null (null = no data). Today with no data does not break the current streak.
 */
export function streak(keys, predicate, today) {
  let best = 0, run = 0;
  for (const k of keys) {
    if (predicate(k) === true) {
      run++;
      best = Math.max(best, run);
    } else run = 0;
  }
  let current = 0;
  let k = today;
  if (predicate(k) !== true) k = addDays(k, -1);
  while (keys.length && k >= keys[0] && predicate(k) === true) {
    current++;
    k = addDays(k, -1);
  }
  return { current, best };
}

/** Running sleep debt (hours, <= 0). Surplus sleep pays off debt but is not banked beyond zero. */
export function sleepDebtSeries(entries, keys, need) {
  let debt = 0;
  return keys.map((k) => {
    const h = nightSleepHours(entries, k);
    if (h != null) debt = Math.min(0, debt + h - need);
    return { key: k, hours: h, debt };
  });
}

// ---------- aggregates ----------

export function avg(values) {
  const v = values.filter((x) => x != null && !Number.isNaN(x));
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}

export function sum(values) {
  return values.filter((x) => x != null).reduce((a, b) => a + b, 0);
}

export function periodSummary(entries, keys, settings) {
  const metrics = keys.map((k) => dayMetrics(entries, k));
  const pick = (f) => metrics.map((m) => m[f]);
  return {
    days: keys.length,
    logged: keys.filter((k) => entries[k]).length,
    sleepHours: avg(pick('sleepHours')),
    bedtime: avg(pick('bedtime')),
    wake: avg(pick('wake')),
    outOfBed: avg(pick('outOfBed')),
    screenInBed: avg(pick('screenInBed')),
    screenNights: pick('screenInBed').filter((v) => v > 0).length,
    phone: avg(pick('phone')),
    steps: avg(pick('steps')),
    totalSteps: sum(pick('steps')),
    deepWork: avg(pick('deepWork')),
    workHours: sum(pick('workHours')),
    sportDays: metrics.filter((m) => m.sport).length,
    weight: avg(pick('weight')),
    bodyFat: avg(pick('bodyFat')),
    score: avg(keys.map((k) => dayScore(entries, k, settings)?.score ?? null)),
  };
}

/** Monday-based weeks. */
export function weekStart(key) {
  const d = fromKey(key);
  const dow = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - dow);
  return toKey(d);
}

export function weeklySummaries(entries, settings, start, end) {
  const weeks = [];
  for (let w = weekStart(start); w <= end; w = addDays(w, 7)) {
    const keys = dateRange(w, addDays(w, 6)).filter((k) => k >= start && k <= end);
    weeks.push({ week: w, ...periodSummary(entries, keys, settings) });
  }
  return weeks;
}

/** Linear-regression slope per day for numeric series of {x: dayIndex, y}. */
export function trendSlope(points) {
  const p = points.filter((q) => q.y != null);
  if (p.length < 3) return null;
  const mx = avg(p.map((q) => q.x));
  const my = avg(p.map((q) => q.y));
  let num = 0, den = 0;
  for (const q of p) {
    num += (q.x - mx) * (q.y - my);
    den += (q.x - mx) ** 2;
  }
  return den ? num / den : null;
}

/** Days needed to reach `target` given recent trend, or null if moving away / unknown. */
export function projectGoal(entries, field, target, today, windowDays = 30) {
  const keys = dateRange(addDays(today, -windowDays + 1), today);
  const points = keys.map((k, i) => ({ x: i, y: entries[k]?.[field] ?? null }));
  const slope = trendSlope(points);
  const last = [...points].reverse().find((p) => p.y != null);
  if (slope == null || !last) return { slope, days: null, current: last?.y ?? null };
  const remaining = target - last.y;
  if (Math.abs(remaining) < 1e-9) return { slope, days: 0, current: last.y };
  if (Math.sign(remaining) !== Math.sign(slope) || slope === 0) return { slope, days: null, current: last.y };
  return { slope, days: Math.ceil(remaining / slope), current: last.y };
}

// ---------- insights ----------

/** Compare a numeric outcome for days where `condition` is true vs false. */
export function compareBy(keys, condition, outcome) {
  const yes = [], no = [];
  for (const k of keys) {
    const c = condition(k);
    const o = outcome(k);
    if (c == null || o == null) continue;
    (c ? yes : no).push(o);
  }
  return { yes: avg(yes), no: avg(no), nYes: yes.length, nNo: no.length };
}
