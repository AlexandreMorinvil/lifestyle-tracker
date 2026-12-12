// @ts-check
import { isValidDateKey } from './storage/repository.js';
import { ValidationError } from './errors.js';

/** @import { Repository } from './storage/repository.js' */
/** @import { SyncResponse } from '../../public/shared/types.js' */

/**
 * Atomically applies a batch of client outbox mutations (idempotently via mutation.id)
 * and returns all entry & settings changes strictly newer than `lastSyncedRev`.
 * @param {Repository} repo
 * @param {Record<string, any>} [payload] Parsed request body (see SyncRequest); validated here.
 * @returns {SyncResponse & { anyChange: boolean }} `anyChange` tells whether any mutation changed data.
 */
export function processSync(repo, payload = {}) {
  const clientId =
    typeof payload.clientId === 'string' && payload.clientId.trim()
      ? payload.clientId.trim().slice(0, 128)
      : 'anonymous';
  const lastSyncedRev =
    Number.isFinite(Number(payload.lastSyncedRev)) && Number(payload.lastSyncedRev) >= 0
      ? Math.floor(Number(payload.lastSyncedRev))
      : 0;
  const mutations = Array.isArray(payload.mutations) ? payload.mutations : [];

  return repo.transaction(() => {
    /** @type {SyncResponse['appliedMutationIds']} */
    const appliedMutationIds = [];
    /** @type {SyncResponse['rejectedMutations']} */
    const rejectedMutations = [];
    let anyChange = false;

    for (const m of mutations) {
      if (!m || typeof m !== 'object' || typeof m.id !== 'string' || !m.id.trim()) {
        rejectedMutations.push({ id: m?.id ?? null, error: 'Missing mutation id' });
        continue;
      }

      if (repo.hasMutation(m.id)) {
        appliedMutationIds.push(m.id);
        continue;
      }

      try {
        let result;
        if (m.type === 'entry.patch') {
          if (!isValidDateKey(m.dateKey)) {
            throw new ValidationError(`Invalid dateKey: ${m.dateKey}`);
          }
          result = repo.patchEntryFields(m.dateKey, m.fields || {}, m.clientUpdatedAt);
        } else if (m.type === 'entry.delete') {
          if (!isValidDateKey(m.dateKey)) {
            throw new ValidationError(`Invalid dateKey: ${m.dateKey}`);
          }
          result = repo.deleteEntrySleepFields(m.dateKey, m.clientUpdatedAt);
        } else if (m.type === 'settings.patch') {
          result = repo.patchSettings(m.sections || {}, m.clientUpdatedAt);
        } else {
          throw new ValidationError(`Unknown mutation type: ${m.type}`);
        }

        if (result?.changed) anyChange = true;
        repo.recordMutation(m.id, clientId);
        appliedMutationIds.push(m.id);
      } catch (err) {
        if (err instanceof ValidationError) {
          rejectedMutations.push({ id: m.id, error: err.message });
        } else {
          console.error(`Sync mutation ${m.id} failed:`, err);
          rejectedMutations.push({ id: m.id, error: 'Internal server error' });
        }
      }
    }

    const serverRev = repo.getCurrentRev();
    const entries = repo.listEntries({ sinceRev: lastSyncedRev }).map((e) => ({
      dateKey: e.dateKey,
      data: e.data,
      rev: e.rev,
      updatedAt: e.updatedAt,
      deletedAt: e.deletedAt,
    }));
    const settings = repo.listSettings({ sinceRev: lastSyncedRev }).map((s) => ({
      section: s.section,
      value: s.value,
      rev: s.rev,
      updatedAt: s.updatedAt,
    }));

    return {
      serverRev,
      anyChange,
      appliedMutationIds,
      rejectedMutations,
      changes: { entries, settings },
    };
  });
}
