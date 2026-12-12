// @ts-check
// Pure sleep statistics / scoring logic. No DOM access so it can be unit-tested with `node --test`.

/** @import { EntriesByDate, Entry, Objectives, Settings, StoredSettings, Tier } from './types.js' */

/**
 * Sleep metric values of one day or night. Clock times are minutes since midnight (bedtimes after midnight are
 * 1440 or more); durations are hours (`sleepHours`) or minutes. `null` when not logged.
 * @typedef {object} SleepMetrics
 * @property {number | null} sleepHours
 * @property {number | null} bedtime
 * @property {number | null} wake
 * @property {number | null} outOfBed
 * @property {number | null} screenInBed
 */

/**
 * Sleep score of one night: the weighted average of the metric scores (0..100), and each metric's own score.
 * @typedef {object} DayScore
 * @property {number | null} score `null` when no scored metric was logged.
 * @property {Record<string, number>} parts Score per metric name, for the metrics that were logged.
 */

/**
 * Averages of a period, from `periodSummary()`. Metric averages are `null` when nothing was logged.
 * @typedef {object} PeriodSummary
 * @property {number} days Days in the period.
 * @property {number} logged Days with sleep data.
 * @property {number | null} sleepHours
 * @property {number | null} bedtime
 * @property {number | null} wake
 * @property {number | null} outOfBed
 * @property {number | null} screenInBed
 * @property {number} screenNights Nights with screen time in bed.
 * @property {number} disruptedNights
 * @property {number | null} score Average sleep score.
 */

/** @type {Omit<Objectives, 'steps'>} */
export const DEFAULT_SLEEP_OBJECTIVES = {
  sleepHours: { ideal: 8, goal: 7, critical: 4 },
  sleepNeed: 7,
  bedtime: { ideal: '22:30', goal: '23:00', critical: '01:00' },
  wake: { ideal: '05:30', goal: '07:00', critical: '10:00' },
  outOfBed: { ideal: 1, goal: 5, critical: 30 },
  screenInBed: { ideal: 0, goal: 15, critical: 90 },
};

/** @type {Pick<Objectives, 'steps'>} */
export const DEFAULT_ACTIVITY_OBJECTIVES = {
  steps: {
    goal: 7000,
    ideal: 10000,
    weeklySteps: 49000,
    activeDaysPerWeek: 5,
    showDistance: true,
    distanceUnit: 'km',
    strideCm: 76,
  },
};

/** @type {Objectives} */
export const DEFAULT_OBJECTIVES = {
  ...DEFAULT_SLEEP_OBJECTIVES,
  ...DEFAULT_ACTIVITY_OBJECTIVES,
};

/** @type {Settings} */
export const DEFAULT_SETTINGS = {
  profile: { name: '' },
  objectives: DEFAULT_OBJECTIVES,
};

export const NIGHT_FIELDS = ['bedtime', 'screenInBedMin', 'screenNote'];
const NIGHT_META_FIELDS = ['screenInBedPending'];
export const MORNING_FIELDS = ['wake', 'outOfBed', 'napMin', 'disrupted', 'disruptedMin', 'sleepNote'];
/** Entry fields managed by the sleep log. Any other field in an entry is preserved untouched. */
export const SLEEP_FIELDS = [...MORNING_FIELDS, ...NIGHT_FIELDS];
const LEGACY_SLEEP_FIELDS = ['napHours'];
const MORNING_AND_LEGACY = [...MORNING_FIELDS, ...LEGACY_SLEEP_FIELDS];
const NIGHT_AND_META = [...NIGHT_FIELDS, ...NIGHT_META_FIELDS];

// Metrics where a lower value is better.
const LOWER_IS_BETTER = new Set(['bedtime', 'wake', 'outOfBed', 'screenInBed']);

export const SCORE_WEIGHTS = {
  sleepHours: 40,
  bedtime: 20,
  wake: 15,
  screenInBed: 15,
  outOfBed: 10,
};

/**
 * Fills in the default for every missing objective and profile field. Null, empty or unreadable threshold values
 * (such as a bedtime of 'abc') fall back to their default too, so one bad stored value cannot break the scores.
 * @param {StoredSettings} [settings]
 * @returns {Settings}
 */
export function mergeSettings(settings = {}) {
  const objectives = { ...DEFAULT_OBJECTIVES };
  for (const k of Object.keys(DEFAULT_OBJECTIVES)) {
    const v = settings.objectives?.[k];
    if (v == null) continue;
    objectives[k] = typeof v === 'object' ? { ...DEFAULT_OBJECTIVES[k], ...validThresholds(k, v) } : v;
  }
  return {
    profile: { ...DEFAULT_SETTINGS.profile, ...(settings.profile || {}) },
    objectives,
  };
}

const THRESHOLD_KEYS = new Set(['ideal', 'goal', 'critical']);

/**
 * The stored fields of one objective without null or empty values, and without `ideal` / `goal` / `critical`
 * thresholds that are not a clock time (bedtime, wake) or a finite number (every other metric).
 * @param {string} metric
 * @param {object} o
 * @returns {Record<string, unknown>}
 */
function validThresholds(metric, o) {
  const isClock = metric === 'bedtime' || metric === 'wake';
  return Object.fromEntries(
    Object.entries(o).filter(([key, v]) => {
      if (v == null || v === '') return false;
      if (!THRESHOLD_KEYS.has(key)) return true;
      if (isClock) return toMinutes(v) != null;
      return (typeof v === 'number' || typeof v === 'string') && Number.isFinite(Number(v));
    }),
  );
}

// ---------- dates & times ----------

/**
 * Local calendar day of a date, as 'YYYY-MM-DD'.
 * @param {Date} date
 * @returns {string}
 */
export function toKey(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Local midnight of a 'YYYY-MM-DD' day.
 * @param {string} key
 * @returns {Date}
 */
export function fromKey(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

/**
 * @param {string} key 'YYYY-MM-DD'.
 * @param {number} n Days to add; negative to go back.
 * @returns {string}
 */
export function addDays(key, n) {
  const d = fromKey(key);
  d.setDate(d.getDate() + n);
  return toKey(d);
}

/**
 * Every date key from `start` to `end`, both included. Empty when `end` is before `start`.
 * @param {string} start
 * @param {string} end
 * @returns {string[]}
 */
export function dateRange(start, end) {
  const out = [];
  for (let k = start; k <= end; k = addDays(k, 1)) out.push(k);
  return out;
}

/**
 * Returns a shallow copy of `entries` containing only dates on or before `maxKey`.
 * @param {EntriesByDate | null | undefined} entries
 * @param {string | null} [maxKey] No limit when empty.
 * @returns {EntriesByDate}
 */
export function entriesUpTo(entries, maxKey) {
  if (!maxKey) return { ...(entries || {}) };
  const out = {};
  for (const [k, v] of Object.entries(entries || {})) {
    if (k <= maxKey) out[k] = v;
  }
  return out;
}

/**
 * "HH:MM" -> minutes since midnight, or null.
 * @param {unknown} hhmm
 * @returns {number | null}
 */
export function toMinutes(hhmm) {
  if (typeof hhmm !== 'string') return null;
  const m = hhmm.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

/**
 * Bedtimes before noon belong to the following night (e.g. 01:30 -> 25:30).
 * @param {unknown} hhmm
 * @returns {number | null} Minutes since the start of the evening's day.
 */
export function bedtimeMinutes(hhmm) {
  const m = toMinutes(hhmm);
  if (m == null) return null;
  return m < 12 * 60 ? m + 1440 : m;
}

/**
 * Minutes since midnight as 'HH:MM' (wraps around 24 h), or '—' when missing.
 * @param {number | null | undefined} min
 * @returns {string}
 */
export function formatMinutes(min) {
  if (min == null || Number.isNaN(min)) return '—';
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/**
 * Formats a bedtime (minutes from start of day; >= 1440 means next day, marked with "⁺¹").
 * @param {number | null | undefined} min
 * @returns {string}
 */
export function formatBedtime(min) {
  if (min == null || Number.isNaN(min)) return '—';
  const base = formatMinutes(min);
  return Math.round(min) >= 1440 ? `${base}⁺¹` : base;
}

/**
 * Hours as '7h30' ('-1h15' when negative), or '—' when missing.
 * @param {number | null | undefined} h
 * @returns {string}
 */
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
 * True when an entry holds at least one sleep field (entries may also carry archived non-sleep fields).
 * @param {Entry | null | undefined} entry
 * @returns {boolean}
 */
export function hasSleepData(entry) {
  return !!entry && [...SLEEP_FIELDS, ...LEGACY_SLEEP_FIELDS].some((f) => entry[f] != null && entry[f] !== '');
}

/**
 * @param {Entry | null | undefined} entry
 * @param {string[]} fields
 * @returns {Entry}
 */
function omitFields(entry, fields) {
  return Object.fromEntries(Object.entries(entry || {}).filter(([k]) => !fields.includes(k)));
}

/**
 * True when the sleep log for the night ending on `key` (`key - 1` night + `key` morning) has any data.
 * @param {EntriesByDate} entries
 * @param {string} key
 * @returns {boolean}
 */
export function hasNightLog(entries, key) {
  const prev = entries[addDays(key, -1)];
  const cur = entries[key];
  return (
    (Boolean(prev) && NIGHT_FIELDS.some((f) => prev[f] != null && prev[f] !== '')) ||
    (Boolean(cur) && MORNING_AND_LEGACY.some((f) => cur[f] != null && cur[f] !== ''))
  );
}

/**
 * Sorted list of morning dates `k` that have any logged night (`k - 1`) or morning (`k`) sleep data.
 * Ensures every logged night field appears on the morning row it belongs to, and no sleep data is omitted.
 * @param {EntriesByDate | null | undefined} entries
 * @returns {string[]}
 */
export function nightLogKeys(entries) {
  const keys = new Set();
  for (const [k, e] of Object.entries(entries || {})) {
    if (!e) continue;
    if (MORNING_AND_LEGACY.some((f) => e[f] != null && e[f] !== '')) keys.add(k);
    if (NIGHT_FIELDS.some((f) => e[f] != null && e[f] !== '')) keys.add(addDays(k, 1));
  }
  return [...keys].sort();
}

/**
 * Returns updated entry objects (or null when empty) for `prevKey` (`key - 1`) and `key`
 * after applying `night` fields to `prevKey`, `morning` fields to `key`, and optionally
 * `tonight` fields to `key` (preserving all unrelated fields such as `prevKey`'s morning,
 * `key`'s night when `tonight` is omitted, and archived non-sleep fields).
 * @param {EntriesByDate} entries
 * @param {string} key Morning date.
 * @param {{ night?: Entry, morning?: Entry, tonight?: Entry }} [parts]
 * @returns {{ prevKey: string, prevEntry: Entry | null, curEntry: Entry | null }}
 */
export function mergeNightLog(entries, key, { night = {}, morning = {}, tonight } = {}) {
  const prevKey = addDays(key, -1);
  const keepPrevPending =
    Boolean(entries[prevKey]?.screenInBedPending) && night.screenInBedMin == null && Object.keys(night).length > 0;
  const nextPrev = {
    ...omitFields(entries[prevKey], NIGHT_AND_META),
    ...night,
    ...(keepPrevPending ? { screenInBedPending: true } : {}),
  };
  const curOmit = tonight !== undefined ? [...MORNING_AND_LEGACY, ...NIGHT_AND_META] : MORNING_AND_LEGACY;
  const keepTonightPending =
    tonight !== undefined &&
    Boolean(entries[key]?.screenInBedPending) &&
    tonight.screenInBedMin == null &&
    Object.keys(tonight).length > 0;
  const nextCur = {
    ...omitFields(entries[key], curOmit),
    ...morning,
    ...(tonight || {}),
    ...(keepTonightPending ? { screenInBedPending: true } : {}),
  };
  return {
    prevKey,
    prevEntry: Object.keys(nextPrev).length ? nextPrev : null,
    curEntry: Object.keys(nextCur).length ? nextCur : null,
  };
}

/**
 * Nap duration in minutes (supports both `napMin` and legacy `napHours`).
 * @param {Entry | null | undefined} entry
 * @returns {number | null}
 */
export function napMinutes(entry) {
  if (entry?.napMin != null) return entry.napMin;
  if (entry?.napHours != null) return Math.round(entry.napHours * 60);
  return null;
}

/**
 * Hours slept during the night that starts on `key`: bedtime of `key` until wake time of the next day,
 * minus any sleep lost to a disrupted night (`disruptedMin` on `key + 1` when `disrupted` is true).
 * @param {EntriesByDate} entries
 * @param {string} key
 * @returns {number | null} `null` when bedtime or wake time is missing, or the result is not plausible.
 */
export function nightSleepHours(entries, key) {
  const bed = bedtimeMinutes(entries[key]?.bedtime);
  const morning = entries[addDays(key, 1)];
  const wake = toMinutes(morning?.wake);
  if (bed == null || wake == null) return null;
  const lostMin = morning?.disrupted ? morning.disruptedMin : null;
  const lost = lostMin != null && lostMin > 0 ? lostMin : 0;
  const hours = (wake + 1440 - bed - lost) / 60;
  return hours > 0 && hours < 20 ? hours : null;
}

/**
 * Minutes between waking up and getting out of bed.
 * @param {Entry | null | undefined} entry
 * @returns {number | null}
 */
export function outOfBedMinutes(entry) {
  const w = toMinutes(entry?.wake);
  const o = toMinutes(entry?.outOfBed);
  if (w == null || o == null) return null;
  const diff = o - w;
  return diff >= 0 ? diff : diff + 1440;
}

/**
 * All sleep metric values attributed to a day (sleep = the night that ended this morning).
 * @param {EntriesByDate} entries
 * @param {string} key
 * @returns {SleepMetrics}
 */
export function dayMetrics(entries, key) {
  const e = entries[key] || {};
  return {
    sleepHours: nightSleepHours(entries, addDays(key, -1)),
    bedtime: bedtimeMinutes(e.bedtime),
    wake: toMinutes(e.wake),
    outOfBed: outOfBedMinutes(e),
    screenInBed: e.screenInBedMin ?? null,
  };
}

/**
 * Sleep metric values for the night ending on the morning of `key`:
 * bedtime and screen-in-bed from `key - 1`, sleep duration overnight, and wake/out-of-bed on `key`.
 * @param {EntriesByDate} entries
 * @param {string} key
 * @returns {SleepMetrics}
 */
export function nightMetrics(entries, key) {
  const prevKey = addDays(key, -1);
  const prev = entries[prevKey] || {};
  const e = entries[key] || {};
  return {
    bedtime: bedtimeMinutes(prev.bedtime),
    screenInBed: prev.screenInBedMin ?? null,
    sleepHours: nightSleepHours(entries, prevKey),
    wake: toMinutes(e.wake),
    outOfBed: outOfBedMinutes(e),
  };
}

// ---------- objective tiers ----------

/**
 * @param {string} metric
 * @param {unknown} v
 * @returns {number | null}
 */
function tierValue(metric, v) {
  if (metric === 'bedtime') return bedtimeMinutes(v);
  if (metric === 'wake') return toMinutes(v);
  return typeof v === 'number' ? v : Number(v);
}

/**
 * Numeric thresholds of one metric (clock times converted to minutes), or null when the metric has none.
 * @param {Objectives} objectives
 * @param {string} metric
 * @returns {Tier | null}
 */
export function tiers(objectives, metric) {
  const t = objectives[metric];
  if (!t) return null;
  // mergeSettings() replaces malformed stored thresholds with the defaults. Objectives that did not go through it
  // can still hold one: tierValue then gives null or NaN, and the arithmetic in tierScore and tierStatus breaks.
  return /** @type {Tier} */ ({
    ideal: tierValue(metric, t.ideal),
    goal: tierValue(metric, t.goal),
    critical: tierValue(metric, t.critical),
    lowerIsBetter: LOWER_IS_BETTER.has(metric),
  });
}

/**
 * 0..100 score of a value against ideal / goal / critical thresholds.
 * @param {number | null | undefined} value
 * @param {Tier | null | undefined} t
 * @returns {number | null}
 */
export function tierScore(value, t) {
  if (value == null || !t) return null;
  const s = t.lowerIsBetter ? -1 : 1;
  const v = s * value,
    ideal = s * t.ideal,
    goal = s * t.goal,
    critical = s * t.critical;
  if (v >= ideal) return 100;
  if (v >= goal) return ideal === goal ? 100 : 75 + (25 * (v - goal)) / (ideal - goal);
  if (v <= critical) return 0;
  return goal === critical ? 0 : (75 * (v - critical)) / (goal - critical);
}

/**
 * Which band of the thresholds a value falls in.
 * @param {number | null | undefined} value
 * @param {Tier | null | undefined} t
 * @returns {'ideal' | 'goal' | 'warning' | 'critical' | null}
 */
export function tierStatus(value, t) {
  if (value == null || !t) return null;
  const s = t.lowerIsBetter ? -1 : 1;
  const v = s * value;
  if (v >= s * t.ideal) return 'ideal';
  if (v >= s * t.goal) return 'goal';
  if (v > s * t.critical) return 'warning';
  return 'critical';
}

// ---------- daily sleep score ----------

/**
 * @param {SleepMetrics} m
 * @param {Settings} settings
 * @returns {DayScore}
 */
function scoreMetrics(m, settings) {
  const parts = {};
  for (const metric of Object.keys(SCORE_WEIGHTS)) {
    const s = tierScore(m[metric], tiers(settings.objectives, metric));
    if (s != null) parts[metric] = s;
  }
  let total = 0,
    weight = 0;
  for (const [k, s] of Object.entries(parts)) {
    total += s * SCORE_WEIGHTS[k];
    weight += SCORE_WEIGHTS[k];
  }
  if (!weight) return { score: null, parts };
  return { score: Math.round(total / weight), parts };
}

/**
 * Sleep score for the night ending on the morning of `key`:
 * bedtime and screen-in-bed from `key - 1`, overnight sleep duration, and wake/out-of-bed on `key`.
 * @param {EntriesByDate} entries
 * @param {string} key
 * @param {Settings} settings
 * @returns {DayScore | null} `null` when there is no entry for `key`.
 */
export function dayScore(entries, key, settings) {
  if (!entries[key]) return null;
  if (!hasSleepData(entries[key])) return { score: null, parts: {} };
  return scoreMetrics(nightMetrics(entries, key), settings);
}

// ---------- streaks ----------

/**
 * Current and best streak of consecutive days satisfying `predicate(key)`.
 * predicate returns true / false / null (null = no data). Today with no data does not break the current streak.
 * @param {string[]} keys Sorted date keys to scan for the best streak.
 * @param {(key: string) => boolean | null} predicate
 * @param {string} today
 * @returns {{ current: number, best: number }}
 */
export function streak(keys, predicate, today) {
  let best = 0,
    run = 0;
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

/**
 * Running sleep debt (hours, <= 0). Surplus sleep pays off debt but is not banked beyond zero.
 * @param {EntriesByDate} entries
 * @param {string[]} keys
 * @param {number} need Hours of sleep needed per night.
 * @returns {{ key: string, hours: number | null, debt: number }[]}
 */
export function sleepDebtSeries(entries, keys, need) {
  let debt = 0;
  return keys.map((k) => {
    const h = nightSleepHours(entries, k);
    if (h != null) debt = Math.min(0, debt + h - need);
    return { key: k, hours: h, debt };
  });
}

// ---------- aggregates ----------

/**
 * Mean of the values, ignoring null, undefined and NaN. `null` when no value is left.
 * @param {(number | null | undefined)[]} values
 * @returns {number | null}
 */
export function avg(values) {
  const v = values.filter(
    /**
     * @param {number | null | undefined} x
     * @returns {x is number}
     */
    (x) => x != null && !Number.isNaN(x),
  );
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}

/**
 * @param {EntriesByDate} entries
 * @param {string[]} keys Days of the period.
 * @param {Settings} settings
 * @returns {PeriodSummary}
 */
export function periodSummary(entries, keys, settings) {
  const metrics = keys.map((k) => dayMetrics(entries, k));
  const pick = (f) => metrics.map((m) => m[f]);
  return {
    days: keys.length,
    logged: keys.filter((k) => hasSleepData(entries[k])).length,
    sleepHours: avg(pick('sleepHours')),
    bedtime: avg(pick('bedtime')),
    wake: avg(pick('wake')),
    outOfBed: avg(pick('outOfBed')),
    screenInBed: avg(pick('screenInBed')),
    screenNights: pick('screenInBed').filter((v) => v > 0).length,
    disruptedNights: keys.filter((k) => entries[k]?.disrupted === true).length,
    score: avg(keys.map((k) => dayScore(entries, k, settings)?.score ?? null)),
  };
}

/**
 * Average sleep score over the past `days` days ending on `today`, plus how the most recent
 * scored day in that window affected the average ('up' | 'down' | 'flat' | null).
 * @param {EntriesByDate} entries
 * @param {Settings} settings
 * @param {string} today
 * @param {{ days?: number, flatThreshold?: number }} [options]
 * @returns {{ average: number | null, previous: number | null, delta: number | null,
 *   direction: 'up' | 'down' | 'flat' | null, lastKey: string | null, lastScore: number | null, count: number }}
 */
export function recentScoreTrend(entries, settings, today, { days = 14, flatThreshold = 0.5 } = {}) {
  const keys = dateRange(addDays(today, -(days - 1)), today);
  /** @type {{ key: string, score: number }[]} */
  const scored = [];
  for (const k of keys) {
    const score = dayScore(entries, k, settings)?.score ?? null;
    if (score != null) scored.push({ key: k, score });
  }
  if (!scored.length) {
    return { average: null, previous: null, delta: null, direction: null, lastKey: null, lastScore: null, count: 0 };
  }
  // Not null: `scored` holds at least one score here (and at least two below, for `previous`).
  const average = /** @type {number} */ (avg(scored.map((d) => d.score)));
  const last = scored[scored.length - 1];
  if (scored.length < 2) {
    return {
      average,
      previous: null,
      delta: null,
      direction: null,
      lastKey: last.key,
      lastScore: last.score,
      count: 1,
    };
  }
  const previous = /** @type {number} */ (avg(scored.slice(0, -1).map((d) => d.score)));
  const delta = average - previous;
  const eps = 1e-9;
  const direction = delta >= flatThreshold - eps ? 'up' : delta <= -(flatThreshold - eps) ? 'down' : 'flat';
  return { average, previous, delta, direction, lastKey: last.key, lastScore: last.score, count: scored.length };
}

/**
 * The Monday of the week that contains `key` (weeks start on Monday).
 * @param {string} key
 * @returns {string}
 */
export function weekStart(key) {
  const d = fromKey(key);
  const dow = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - dow);
  return toKey(d);
}

/**
 * One summary per Monday-based week from `start` to `end`; partial first and last weeks only count their days in
 * the range.
 * @param {EntriesByDate} entries
 * @param {Settings} settings
 * @param {string} start
 * @param {string} end
 * @returns {(PeriodSummary & { week: string })[]}
 */
export function weeklySummaries(entries, settings, start, end) {
  const weeks = [];
  for (let w = weekStart(start); w <= end; w = addDays(w, 7)) {
    const keys = dateRange(w, addDays(w, 6)).filter((k) => k >= start && k <= end);
    weeks.push({ week: w, ...periodSummary(entries, keys, settings) });
  }
  return weeks;
}

// ---------- insights ----------

/**
 * Compare a numeric outcome for days where `condition` is true vs false. Days where either returns null are
 * skipped.
 * @param {string[]} keys
 * @param {(key: string) => boolean | null | undefined} condition
 * @param {(key: string) => number | null | undefined} outcome
 * @returns {{ yes: number | null, no: number | null, nYes: number, nNo: number }} Averages and day counts.
 */
export function compareBy(keys, condition, outcome) {
  const yes = [],
    no = [];
  for (const k of keys) {
    const c = condition(k);
    const o = outcome(k);
    if (c == null || o == null) continue;
    (c ? yes : no).push(o);
  }
  return { yes: avg(yes), no: avg(no), nYes: yes.length, nNo: no.length };
}
