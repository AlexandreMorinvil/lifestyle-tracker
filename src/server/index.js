// @ts-check
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createConfig } from './config.js';
import { openDatabase } from './storage/db.js';
import { createRepository } from './storage/repository.js';
import { migrateFromJsonIfNeeded, migrateFromLegacyDbIfNeeded } from './storage/migrate.js';
import { createEventHub } from './events.js';
import { applyCorsHeaders, sendJson, sendText } from './middleware.js';
import { HttpError } from './errors.js';
import { createApiRouter, isValidLegacyDoc } from './router.js';

/** @import { IncomingMessage, ServerResponse } from 'node:http' */
/** @import { ConfigOverrides } from './config.js' */

/** @type {Record<string, string>} */
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};

/**
 * Sent with every page and file served by Node. `'unsafe-inline'` for styles is needed because templates use
 * `style="…"` attributes; scripts must come from this origin. Capacitor serves the files itself on Android, so these
 * headers never reach the app there.
 */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const STATIC_SECURITY_HEADERS = {
  'Content-Security-Policy': CONTENT_SECURITY_POLICY,
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
};

/**
 * Serves a file from `publicDir` with the security headers. Refuses paths that escape the folder.
 * @param {IncomingMessage} req
 * @param {ServerResponse} res
 * @param {URL} url
 * @param {string} publicDir
 */
function serveStatic(req, res, url, publicDir) {
  for (const [name, value] of Object.entries(STATIC_SECURITY_HEADERS)) res.setHeader(name, value);

  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    return sendText(res, 400, 'Bad request');
  }

  const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const resolvedPublic = path.resolve(publicDir);
  const file = path.resolve(resolvedPublic, relative);
  if (file !== resolvedPublic && !file.startsWith(resolvedPublic + path.sep)) {
    return sendText(res, 403, 'Forbidden');
  }

  fs.readFile(file, (err, buf) => {
    if (err) return sendText(res, 404, 'Not found');
    const ext = path.extname(file).toLowerCase();
    const cache = relative === 'sw.js' ? 'no-cache' : 'no-store';
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': cache,
    });
    res.end(buf);
  });
}

/**
 * Expected failures keep their status and message; anything else is logged and masked as a generic 500.
 * @param {ServerResponse} res
 * @param {unknown} err
 */
function sendApiError(res, err) {
  const expected = err instanceof HttpError;
  if (!expected) console.error(err);
  if (res.headersSent) {
    res.destroy();
    return;
  }
  if (expected) sendJson(res, err.status, { error: err.message });
  else sendJson(res, 500, { error: 'Internal server error' });
}

/**
 * Opens the database, runs the start-up migrations and creates the HTTP server, without listening yet.
 * @param {ConfigOverrides & { heartbeatMs?: number }} [overrides] `heartbeatMs`: SSE keep-alive interval.
 */
export function createApp(overrides = {}) {
  const config = createConfig(overrides);
  const db = openDatabase(config.dbFile);
  const repo = createRepository(db);
  const legacyDbMigration = migrateFromLegacyDbIfNeeded(repo, {
    legacyDbFile: config.legacyDbFile,
    dbFile: config.dbFile,
  });
  const migration = migrateFromJsonIfNeeded(repo, {
    legacyDataFile: config.legacyDataFile,
    backupDir: config.backupDir,
  });
  const events = createEventHub({ heartbeatMs: overrides.heartbeatMs });
  const handleApi = createApiRouter({ repo, events, config });

  const server = http.createServer(async (req, res) => {
    applyCorsHeaders(req, res, config);

    let url;
    try {
      // req.url is always set on requests received by an http.Server.
      url = new URL(/** @type {string} */ (req.url), `http://${req.headers.host || 'localhost'}`);
    } catch {
      return sendJson(res, 400, { error: 'Malformed URL' });
    }

    if (url.pathname.startsWith('/api/')) {
      try {
        await handleApi(req, res, url);
      } catch (err) {
        sendApiError(res, err);
      }
      return;
    }

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return sendText(res, 405, 'Method not allowed');
    }

    serveStatic(req, res, url, config.publicDir);
  });

  /**
   * Closes client event streams, the server and the database.
   * @returns {Promise<void>}
   */
  function close() {
    events.closeAll();
    return new Promise((resolve) => {
      server.close(() => {
        try {
          db.close();
        } catch {
          // Ignore already closed
        }
        resolve();
      });
    });
  }

  return { server, db, repo, config, events, legacyDbMigration, migration, close };
}

export { isValidLegacyDoc };
