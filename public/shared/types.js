// @ts-check
// Shared JSDoc type definitions for the data model. This file holds types only: it exports nothing at runtime.
// Use them from another file with:  /** @import { Entry, Settings } from './types.js' */
//
// Conventions used below:
// - Date keys are local calendar days written 'YYYY-MM-DD'.
// - Clock times are 24-hour local times written 'HH:MM'.
// - Timestamps sent to or stored by the server are ISO 8601 strings ('2026-12-12T09:30:00.000Z').

/**
 * One day of tracked data, stored under its date key. Every field is optional: a day may hold only sleep fields,
 * only activity fields, or both. Fields not listed here (archived data from older versions) are kept untouched.
 *
 * Night fields describe the night that *starts* on this day; morning fields describe the morning *of* this day.
 * So the sleep of one night is split across two entries: `bedtime` on day D, `wake` on day D + 1.
 *
 * @typedef {object} Entry
 * @property {string} [bedtime] Night: time the user went to bed, 'HH:MM'. Times before noon belong to the
 *   following calendar day (01:30 means 01:30 on D + 1).
 * @property {number} [screenInBedMin] Night: minutes of screen use in bed.
 * @property {boolean} [screenInBedPending] Night: bedtime was stamped and the screen time is still to be asked.
 * @property {string} [screenNote] Night: free-text note about screen use.
 * @property {string} [wake] Morning: wake-up time, 'HH:MM'.
 * @property {string} [outOfBed] Morning: time the user got out of bed, 'HH:MM'.
 * @property {number} [napMin] Morning: nap duration of the day, in minutes.
 * @property {number} [napHours] Legacy nap duration in hours, replaced by `napMin`. Read-only.
 * @property {boolean} [disrupted] Morning: the previous night was interrupted.
 * @property {number} [disruptedMin] Morning: minutes of sleep lost to interruptions (only when `disrupted`).
 * @property {string} [sleepNote] Morning: free-text note about the night.
 * @property {number} [steps] Activity: step count for the day (0 counts as logged).
 */

/**
 * All entries, keyed by date key ('YYYY-MM-DD').
 * @typedef {Record<string, Entry>} EntriesByDate
 */

/**
 * The thresholds of one objective, as the user sets them. `T` is `number` for amounts (hours, minutes) and
 * `string` ('HH:MM') for clock times.
 * @template T
 * @typedef {object} Thresholds
 * @property {T} ideal Best value: scores 100.
 * @property {T} goal Acceptable value: scores 75.
 * @property {T} critical Worst value: scores 0.
 */

/**
 * Thresholds of one metric converted to numbers (clock times become minutes since midnight), as returned by
 * `tiers()`. Scores are interpolated between them.
 * @typedef {object} Tier
 * @property {number} ideal
 * @property {number} goal
 * @property {number} critical
 * @property {boolean} lowerIsBetter True for metrics where a smaller value is better (bedtime, screen time…).
 */

/**
 * Step goals of the Move category, as stored in settings.
 * @typedef {object} StepObjectives
 * @property {number} goal Daily step goal.
 * @property {number} ideal Daily stretch ("peak") goal.
 * @property {number} weeklySteps Weekly step target.
 * @property {number} activeDaysPerWeek Days per week that should reach the daily goal (1 to 7).
 * @property {boolean} showDistance Show the estimated walking distance.
 * @property {'km' | 'mi'} distanceUnit Unit of the estimated distance.
 * @property {number} strideCm Stride length used for the distance estimate, in centimetres.
 */

/**
 * All objectives (settings section `objectives`).
 * @typedef {object} Objectives
 * @property {Thresholds<number>} sleepHours Hours of sleep per night.
 * @property {number} sleepNeed Hours of sleep needed per night, used for the sleep debt.
 * @property {Thresholds<string>} bedtime Bedtime, 'HH:MM'.
 * @property {Thresholds<string>} wake Wake-up time, 'HH:MM'.
 * @property {Thresholds<number>} outOfBed Minutes between waking up and getting out of bed.
 * @property {Thresholds<number>} screenInBed Minutes of screen use in bed.
 * @property {StepObjectives} steps Move category goals.
 */

/**
 * @typedef {object} Profile
 * @property {string} name Display name used in greetings. May be empty.
 */

/**
 * Settings with every default filled in, as returned by `mergeSettings()`.
 * @typedef {object} Settings
 * @property {Profile} profile
 * @property {Objectives} objectives
 */

/**
 * Settings as stored or synced: any section or field may be missing, and unknown sections are kept.
 * @typedef {{ profile?: Partial<Profile>, objectives?: { [K in keyof Objectives]?: Partial<Objectives[K]> },
 *   [section: string]: unknown }} StoredSettings
 */

/**
 * One offline change queued by a client and sent to `POST /api/v1/sync`.
 * @typedef {object} SyncMutation
 * @property {string} id Client-generated UUID, so a retried mutation is applied only once.
 * @property {'entry.patch' | 'entry.delete' | 'settings.patch'} type
 * @property {string} [dateKey] Entry to change ('YYYY-MM-DD'); for `entry.*` mutations.
 * @property {Record<string, unknown>} [fields] Entry fields to set; `null` clears a field. For `entry.patch`.
 * @property {Record<string, unknown>} [sections] Settings sections to merge. For `settings.patch`.
 * @property {string} clientUpdatedAt When the change was made on the client (ISO 8601). Used for last-write-wins.
 * @property {number} [createdAt] Client outbox only (epoch milliseconds, for ordering); never sent to the server.
 */

/**
 * @typedef {object} SyncRequest
 * @property {string} [clientId] Identifies the sending device, so it can ignore its own change notifications.
 * @property {number} [lastSyncedRev] Highest server revision the client already has; 0 for a full pull.
 * @property {SyncMutation[]} [mutations]
 */

/**
 * An entry as sent by the server.
 * @typedef {object} EntryRecord
 * @property {string} dateKey 'YYYY-MM-DD'.
 * @property {Entry} data Empty when the entry was deleted.
 * @property {number} rev Server revision of the last change.
 * @property {string} updatedAt ISO 8601.
 * @property {string | null} deletedAt ISO 8601 when the entry no longer holds any field, otherwise null.
 */

/**
 * A settings section as sent by the server.
 * @typedef {object} SettingsRecord
 * @property {string} section Section name, for example `profile` or `objectives`.
 * @property {unknown} value
 * @property {number} rev
 * @property {string} updatedAt ISO 8601.
 */

/**
 * Response of `POST /api/v1/sync`.
 * @typedef {object} SyncResponse
 * @property {number} serverRev Current server revision; the client's next `lastSyncedRev`.
 * @property {string[]} appliedMutationIds Mutations applied now or earlier; remove them from the outbox.
 * @property {{ id: string | null, error: string }[]} rejectedMutations Mutations refused, with the reason.
 * @property {{ entries: EntryRecord[], settings: SettingsRecord[] }} changes Everything newer than `lastSyncedRev`.
 */

/**
 * Full data export (`GET /api/v1/export`), also accepted by `POST /api/v1/import`.
 * @typedef {object} ExportDocument
 * @property {number} version Format version, currently 1.
 * @property {number} rev Server revision at export time.
 * @property {string} updatedAt ISO 8601 time of the most recent change.
 * @property {StoredSettings} settings
 * @property {EntriesByDate} entries
 */

export {};
