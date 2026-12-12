// @ts-check
import crypto from 'node:crypto';
import { HttpError } from './errors.js';

/** @import { IncomingMessage, ServerResponse } from 'node:http' */

/**
 * Strict allowlist: an origin is allowed only if it is listed exactly in `corsOrigins` (the Capacitor app origins
 * plus CORS_ORIGINS), or if CORS_ALLOW_ANY=1 was set explicitly. Same-origin requests from the web client served by
 * Node need no CORS headers, so they are unaffected.
 * @param {string | undefined} origin
 * @param {{ corsOrigins?: string[], corsAllowAny?: boolean }} [policy]
 * @returns {boolean}
 */
export function isAllowedOrigin(origin, { corsOrigins = [], corsAllowAny = false } = {}) {
  if (!origin) return false;
  if (corsAllowAny) return true;
  return corsOrigins.includes(origin);
}

/**
 * Adds the CORS response headers when the request's origin is allowed; does nothing otherwise.
 * @param {IncomingMessage} req
 * @param {ServerResponse} res
 * @param {{ corsOrigins?: string[], corsAllowAny?: boolean }} config
 */
export function applyCorsHeaders(req, res, config) {
  const origin = req.headers.origin;
  if (!origin || !isAllowedOrigin(origin, config)) return;
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Client-Id');
  res.setHeader('Access-Control-Max-Age', '86400');
}

/**
 * True when no token is configured, or the request carries `Authorization: Bearer <apiToken>`.
 * Compares in constant time.
 * @param {IncomingMessage} req
 * @param {string | null} apiToken
 * @returns {boolean}
 */
export function verifyBearerToken(req, apiToken) {
  if (!apiToken) return true;
  const header = req.headers.authorization;
  if (typeof header !== 'string' || !header.startsWith('Bearer ')) return false;
  const candidate = header.slice(7).trim();
  const a = Buffer.from(candidate, 'utf8');
  const b = Buffer.from(apiToken, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * @param {ServerResponse} res
 * @param {number} status
 * @param {unknown} payload Serialized with JSON.stringify unless it is already a string or Buffer.
 * @param {Record<string, string>} [extraHeaders]
 */
export function sendJson(res, status, payload, extraHeaders = {}) {
  const body = typeof payload === 'string' || Buffer.isBuffer(payload) ? payload : JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

/**
 * @param {ServerResponse} res
 * @param {number} status
 * @param {string} text
 * @param {string} [type] Content-Type.
 */
export function sendText(res, status, text, type = 'text/plain; charset=utf-8') {
  res.writeHead(status, {
    'Content-Type': type,
    'Cache-Control': 'no-store',
  });
  res.end(text);
}

/**
 * Reads and parses a JSON request body. An empty body gives `{}`.
 * Rejects with HttpError 413 when the body is larger than `maxBytes`, and 400 when it is not valid JSON.
 * @param {IncomingMessage} req
 * @param {number} [maxBytes]
 * @returns {Promise<any>} The parsed value, not yet validated.
 */
export function readJsonBody(req, maxBytes = 20 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    /** @type {Buffer[]} */
    const chunks = [];
    let aborted = false;

    req.on('data', (chunk) => {
      if (aborted) return;
      size += chunk.length;
      if (size > maxBytes) {
        // Stop buffering but keep the socket: destroying the request here would also drop the 413 response, and
        // the client would only see a network error. The rest of the body is read and discarded.
        aborted = true;
        chunks.length = 0;
        reject(new HttpError(413, 'Payload too large'));
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (aborted) return;
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new HttpError(400, 'Invalid JSON'));
      }
    });

    req.on('error', (err) => {
      if (!aborted) reject(err);
    });
  });
}
