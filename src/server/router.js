// @ts-check
import { isValidDateKey } from './storage/repository.js';
import { backupBeforeReplace, backupOncePerDay } from './storage/backup.js';
import { HttpError, ValidationError } from './errors.js';
import { processSync } from './sync.js';
import { readJsonBody, sendJson, verifyBearerToken } from './middleware.js';

/** @import { IncomingMessage, ServerResponse } from 'node:http' */
/** @import { Config } from './config.js' */
/** @import { EventHub } from './events.js' */
/** @import { Repository } from './storage/repository.js' */

/** @type {Set<string | undefined>} */
const BODY_METHODS = new Set(['POST', 'PUT', 'PATCH']);

/**
 * True for an object whose `entries` is an object keyed by valid date keys (an export or legacy data.json document).
 * @param {any} doc
 * @returns {boolean}
 */
export function isValidLegacyDoc(doc) {
  return (
    Boolean(doc) &&
    typeof doc === 'object' &&
    !Array.isArray(doc) &&
    Boolean(doc.entries) &&
    typeof doc.entries === 'object' &&
    !Array.isArray(doc.entries) &&
    Object.keys(doc.entries).every(isValidDateKey)
  );
}

/**
 * Requiring `application/json` on writes means a browser can only send them cross-origin after a
 * successful CORS preflight. Without it, any web page could fire a "simple" `text/plain` POST at the
 * server (e.g. a replace-mode import that wipes all data) when no API_TOKEN is configured.
 * @param {IncomingMessage} req
 * @returns {boolean}
 */
function isJsonRequest(req) {
  const type = String(req.headers['content-type'] || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  return type === 'application/json';
}

/**
 * Builds the handler for every `/api/` request. It throws HttpError for expected failures; the caller turns
 * errors into responses.
 * @param {{ repo: Repository, events: EventHub, config: Config }} deps
 * @returns {(req: IncomingMessage, res: ServerResponse, url: URL) => Promise<void>}
 */
export function createApiRouter({ repo, events, config }) {
  /**
   * Runs after a committed write: takes the daily backup and notifies connected clients.
   * @param {number} rev
   * @param {IncomingMessage} req
   */
  function afterWrite(rev, req) {
    try {
      backupOncePerDay(repo, { backupDir: config.backupDir, keepBackups: config.keepBackups });
    } catch {
      // Backup failure should never fail a committed SQLite write
    }
    const sourceClientId = typeof req.headers['x-client-id'] === 'string' ? req.headers['x-client-id'] : null;
    events.broadcastSync(rev, sourceClientId);
  }

  return async function handleApiRequest(req, res, url) {
    const pathname = url.pathname;
    const method = req.method;

    if (method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    // Health endpoint is always reachable so clients can detect auth requirements
    if (pathname === '/api/v1/health' && method === 'GET') {
      const authenticated = verifyBearerToken(req, config.apiToken);
      return sendJson(res, 200, {
        ok: true,
        version: config.appVersion,
        authRequired: Boolean(config.apiToken),
        authenticated,
        ...(authenticated ? { serverRev: repo.getCurrentRev() } : {}),
      });
    }

    if (!verifyBearerToken(req, config.apiToken)) {
      return sendJson(res, 401, { error: 'Unauthorized: valid Bearer token required' });
    }

    if (BODY_METHODS.has(method) && !isJsonRequest(req)) {
      return sendJson(res, 415, { error: 'Content-Type must be application/json' });
    }

    // --- Live SSE Events ---
    if (pathname === '/api/v1/events' && method === 'GET') {
      const clientId = url.searchParams.get('clientId') || req.headers['x-client-id'] || null;
      events.subscribe(req, res, { clientId, currentRev: repo.getCurrentRev() });
      return;
    }

    // --- Atomic Multi-Device Sync ---
    if (pathname === '/api/v1/sync' && method === 'POST') {
      const body = await readJsonBody(req, config.maxBodyBytes);
      const result = processSync(repo, body);
      if (result.anyChange) {
        afterWrite(result.serverRev, req);
      }
      return sendJson(res, 200, {
        serverRev: result.serverRev,
        appliedMutationIds: result.appliedMutationIds,
        rejectedMutations: result.rejectedMutations,
        changes: result.changes,
      });
    }

    // --- Entries collection ---
    if (pathname === '/api/v1/entries' && method === 'GET') {
      const sinceParam = url.searchParams.get('sinceRev');
      const sinceRev = sinceParam != null && sinceParam !== '' ? Number(sinceParam) : null;
      if (sinceRev != null && (!Number.isFinite(sinceRev) || sinceRev < 0)) {
        return sendJson(res, 400, { error: 'Invalid sinceRev parameter' });
      }
      const from = url.searchParams.get('from');
      const to = url.searchParams.get('to');
      const includeDeleted = url.searchParams.get('includeDeleted') === 'true' || sinceRev != null;
      const entries = repo.listEntries({ sinceRev, from, to, includeDeleted }).map((e) => ({
        dateKey: e.dateKey,
        data: e.data,
        rev: e.rev,
        updatedAt: e.updatedAt,
        deletedAt: e.deletedAt,
      }));
      return sendJson(res, 200, { serverRev: repo.getCurrentRev(), entries });
    }

    // --- Single entry ---
    const entryMatch = pathname.match(/^\/api\/v1\/entries\/(\d{4}-\d{2}-\d{2})$/);
    if (entryMatch) {
      const dateKey = entryMatch[1];
      if (!isValidDateKey(dateKey)) {
        throw new ValidationError(`Invalid date: ${dateKey}`);
      }
      if (method === 'GET') {
        const entry = repo.getEntry(dateKey);
        if (!entry || entry.deletedAt) return sendJson(res, 404, { error: 'Entry not found' });
        return sendJson(res, 200, {
          dateKey: entry.dateKey,
          data: entry.data,
          rev: entry.rev,
          updatedAt: entry.updatedAt,
          deletedAt: entry.deletedAt,
        });
      }
      if (method === 'PATCH') {
        const body = await readJsonBody(req, config.maxBodyBytes);
        const fields =
          body.fields && typeof body.fields === 'object' && !Array.isArray(body.fields) ? body.fields : body;
        const result = repo.patchEntryFields(dateKey, fields, body.clientUpdatedAt);
        if (result.changed && result.entry) afterWrite(result.entry.rev, req);
        return sendJson(res, 200, {
          ok: true,
          changed: result.changed,
          serverRev: repo.getCurrentRev(),
          entry: result.entry
            ? {
                dateKey: result.entry.dateKey,
                data: result.entry.data,
                rev: result.entry.rev,
                updatedAt: result.entry.updatedAt,
                deletedAt: result.entry.deletedAt,
              }
            : null,
        });
      }
      if (method === 'DELETE') {
        const clientUpdatedAt = url.searchParams.get('clientUpdatedAt') || undefined;
        const result = repo.deleteEntrySleepFields(dateKey, clientUpdatedAt);
        if (result.changed && result.entry) afterWrite(result.entry.rev, req);
        return sendJson(res, 200, {
          ok: true,
          changed: result.changed,
          serverRev: repo.getCurrentRev(),
          entry: result.entry
            ? {
                dateKey: result.entry.dateKey,
                data: result.entry.data,
                rev: result.entry.rev,
                updatedAt: result.entry.updatedAt,
                deletedAt: result.entry.deletedAt,
              }
            : null,
        });
      }
      return sendJson(res, 405, { error: 'Method not allowed' });
    }

    // --- Settings ---
    if (pathname === '/api/v1/settings') {
      if (method === 'GET') {
        return sendJson(res, 200, {
          serverRev: repo.getCurrentRev(),
          settings: repo.getFullSettingsObject(),
        });
      }
      if (method === 'PATCH') {
        const body = await readJsonBody(req, config.maxBodyBytes);
        const sections =
          body.sections && typeof body.sections === 'object' && !Array.isArray(body.sections) ? body.sections : body;
        const result = repo.patchSettings(sections, body.clientUpdatedAt);
        if (result.changed) afterWrite(result.rev, req);
        return sendJson(res, 200, {
          ok: true,
          changed: result.changed,
          serverRev: repo.getCurrentRev(),
          settings: repo.getFullSettingsObject(),
        });
      }
      return sendJson(res, 405, { error: 'Method not allowed' });
    }

    // --- Full JSON Export / Import ---
    if (pathname === '/api/v1/export' && method === 'GET') {
      return sendJson(res, 200, repo.getFullDocument());
    }

    if (pathname === '/api/v1/import' && method === 'POST') {
      const body = await readJsonBody(req, config.maxBodyBytes);
      const doc = body.document && typeof body.document === 'object' ? body.document : body;
      const mode = body.mode === 'replace' ? 'replace' : 'merge';
      const importSettings = body.importSettings !== false;
      if (!isValidLegacyDoc(doc)) {
        throw new ValidationError('Invalid data document');
      }
      /** @type {string | null} */
      let backup = null;
      if (mode === 'replace') {
        try {
          backup = backupBeforeReplace(repo, { backupDir: config.backupDir });
        } catch (err) {
          console.error('Pre-import backup failed:', err);
          throw new HttpError(500, 'Could not back up the current data, so the import was cancelled');
        }
      }
      const result = repo.importDocument(doc, { mode, importSettings });
      afterWrite(result.rev, req);
      return sendJson(res, 200, {
        ok: true,
        serverRev: result.rev,
        updatedAt: result.updatedAt,
        importedEntries: result.importedEntries,
        ...(backup ? { backup } : {}),
      });
    }

    return sendJson(res, 404, { error: 'API endpoint not found' });
  };
}
