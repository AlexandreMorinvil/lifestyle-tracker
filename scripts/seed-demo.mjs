// Generates a fictional but realistic data set: sleep and steps for "Alex", ending on a fixed reference date.
// The same seed and options always give the same document, so tests, screenshots and demos are reproducible.
//
// Usage:
//   node scripts/seed-demo.mjs --out tests/fixtures/demo.json      write an export-format JSON file
//   node scripts/seed-demo.mjs --data-dir ./demo-data               import into that data folder (replaces its data)
// Options: --seed <n> (default 42), --end <YYYY-MM-DD> (default 2026-06-30), --days <n> (default 120)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

export const DEMO_DEFAULTS = Object.freeze({ seed: 42, endDate: '2026-06-30', days: 120 });

/**
 * Small, fast, seeded pseudo-random generator (mulberry32). Returns numbers in [0, 1).
 * @param {number} seed
 * @returns {() => number}
 */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 'YYYY-MM-DD' of the day `n` days after `key` (n may be negative). Works in UTC, so it never depends on the TZ. */
function addDays(key, n) {
  const d = new Date(`${key}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Day of the week of a date key: 0 = Sunday … 6 = Saturday. */
function weekday(key) {
  return new Date(`${key}T00:00:00Z`).getUTCDay();
}

/** Minutes since the evening's midnight (may exceed 1440) as 'HH:MM'. */
function hhmm(minutes) {
  const m = ((Math.round(minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

const SLEEP_NOTES = ['Woke up thirsty', 'Neighbour’s dog barking', 'Thunderstorm', 'Too warm', 'Late coffee'];
const SCREEN_NOTES = ['Reading on the tablet', 'Checked messages', 'Watched a video'];

/**
 * Builds the demo document.
 *
 * The data covers `days` nights ending the night before `endDate`: the last entry is the morning of `endDate - 1`,
 * so on `endDate` last night is still to be logged (what the browser tests do). Steps are logged up to
 * `endDate - 1` as well.
 * @param {{ seed?: number, endDate?: string, days?: number }} [options]
 * @returns {{ version: 1, settings: Record<string, unknown>, entries: Record<string, Record<string, unknown>> }}
 */
export function generateDemoDocument({ seed, endDate, days } = {}) {
  const opts = {
    ...DEMO_DEFAULTS,
    ...Object.fromEntries(Object.entries({ seed, endDate, days }).filter(([, v]) => v != null)),
  };
  const rand = mulberry32(opts.seed);
  const between = (min, max) => min + rand() * (max - min);
  const chance = (p) => rand() < p;
  const pick = (list) => list[Math.floor(rand() * list.length)];

  /** @type {Record<string, Record<string, unknown>>} */
  const entries = {};
  const entry = (key) => (entries[key] ??= {});

  const lastMorning = addDays(opts.endDate, -1);
  const firstNight = addDays(lastMorning, -opts.days);

  for (let i = 0; i < opts.days; i += 1) {
    const night = addDays(firstNight, i);
    const morning = addDays(night, 1);
    const weekendNight = [5, 6].includes(weekday(night)); // Friday and Saturday nights
    if (chance(0.04)) continue; // a forgotten night now and then

    // Bedtime around 22:50 on weeknights, later at the weekend; minutes since the evening's midnight.
    const bed = (weekendNight ? 23 * 60 + 40 : 22 * 60 + 50) + between(-35, 45) + (chance(0.06) ? between(60, 120) : 0);
    const sleepHours = (weekendNight ? 8.1 : 7.2) + between(-0.8, 0.7);
    let wake = bed + sleepHours * 60;

    const nightEntry = entry(night);
    nightEntry.bedtime = hhmm(bed);
    if (chance(0.55)) {
      nightEntry.screenInBedMin = 0;
    } else {
      nightEntry.screenInBedMin = Math.round(between(5, weekendNight ? 75 : 45) / 5) * 5;
      if (chance(0.25)) nightEntry.screenNote = pick(SCREEN_NOTES);
    }

    const morningEntry = entry(morning);
    if (chance(0.1)) {
      const lost = Math.round(between(10, 60) / 5) * 5;
      morningEntry.disrupted = true;
      morningEntry.disruptedMin = lost;
      wake += lost / 2;
      if (chance(0.6)) morningEntry.sleepNote = pick(SLEEP_NOTES);
    } else {
      morningEntry.disrupted = false;
    }
    morningEntry.wake = hhmm(wake);
    morningEntry.outOfBed = hhmm(wake + Math.round(between(2, chance(0.15) ? 40 : 15)));
    if (chance(0.08)) morningEntry.napMin = Math.round(between(15, 45) / 5) * 5;
  }

  // Steps: a weekly rhythm (busy weekdays, a long Saturday walk, a quiet Sunday) with a few unlogged days.
  for (let i = 0; i <= opts.days; i += 1) {
    const key = addDays(firstNight, i);
    if (key > lastMorning || chance(0.05)) continue;
    const day = weekday(key);
    const base = day === 6 ? 12_500 : day === 0 ? 5_000 : 8_000;
    entry(key).steps = Math.max(300, Math.round((base + between(-2_500, 2_500)) / 10) * 10);
  }

  const sorted = Object.fromEntries(Object.entries(entries).sort(([a], [b]) => a.localeCompare(b)));
  return {
    version: 1,
    settings: { profile: { name: 'Alex' } },
    entries: sorted,
  };
}

/**
 * Imports the demo document into a data folder, replacing what is there. The entries are timestamped at noon UTC of
 * the last demo day, so any edit made "today" (the reference date) wins over them.
 * @param {string} dataDir
 * @param {{ seed?: number, endDate?: string, days?: number }} [options]
 * @returns {Promise<{ rev: number, importedEntries: number }>}
 */
export async function seedDataDir(dataDir, options = {}) {
  const { createApp } = await import('../src/server/index.js');
  const doc = generateDemoDocument(options);
  fs.mkdirSync(dataDir, { recursive: true });
  const app = createApp({ dataDir, env: {} });
  try {
    const lastDay = addDays(options.endDate ?? DEMO_DEFAULTS.endDate, -1);
    const result = app.repo.importDocument(doc, { mode: 'replace', updatedAt: `${lastDay}T12:00:00.000Z` });
    return { rev: result.rev, importedEntries: result.importedEntries };
  } finally {
    app.events.closeAll();
    app.db.close();
  }
}

async function main() {
  const { values } = parseArgs({
    options: {
      out: { type: 'string' },
      'data-dir': { type: 'string' },
      seed: { type: 'string' },
      end: { type: 'string' },
      days: { type: 'string' },
    },
  });
  const options = {
    seed: values.seed != null ? Number(values.seed) : undefined,
    endDate: values.end,
    days: values.days != null ? Number(values.days) : undefined,
  };
  if (!values.out && !values['data-dir']) {
    console.error(
      'Usage: node scripts/seed-demo.mjs (--out <file.json> | --data-dir <folder>) [--seed n] [--end YYYY-MM-DD] [--days n]',
    );
    process.exit(2);
  }
  if (values.out) {
    const doc = generateDemoDocument(options);
    fs.mkdirSync(path.dirname(path.resolve(values.out)), { recursive: true });
    fs.writeFileSync(values.out, `${JSON.stringify(doc, null, 2)}\n`);
    console.log(`Wrote ${Object.keys(doc.entries).length} demo days to ${values.out}`);
  }
  if (values['data-dir']) {
    const result = await seedDataDir(values['data-dir'], options);
    console.log(`Imported ${result.importedEntries} demo days into ${values['data-dir']} (rev ${result.rev})`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
