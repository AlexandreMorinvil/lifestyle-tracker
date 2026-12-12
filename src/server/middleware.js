import crypto from 'node:crypto';

/**
 * Strict allowlist: an origin is allowed only if it is listed exactly in `corsOrigins` (the Capacitor app origins
 * plus CORS_ORIGINS), or if CORS_ALLOW_ANY=1 was set explicitly. Same-origin requests from the web client served by
 * Node need no CORS headers, so they are unaffected.
 */
export function isAllowedOrigin(origin, { corsOrigins = [], corsAllowAny = false } = {}) {
  if (!origin) return false;
  if (corsAllowAny) return true;
  return corsOrigins.includes(origin);
}

export function applyCorsHeaders(req, res, config) {
  const origin = req.headers.origin;
  if (!origin || !isAllowedOrigin(origin, config)) return;
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Client-Id');
  res.setHeader('Access-Control-Max-Age', '86400');
}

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

export function sendJson(res, status, payload, extraHeaders = {}) {
  const body = typeof payload === 'string' || Buffer.isBuffer(payload) ? payload : JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

export function sendText(res, status, text, type = 'text/plain; charset=utf-8') {
  res.writeHead(status, {
    'Content-Type': type,
    'Cache-Control': 'no-store',
  });
  res.end(text);
}

export function readJsonBody(req, maxBytes = 20 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    let aborted = false;

    req.on('data', (chunk) => {
      if (aborted) return;
      size += chunk.length;
      if (size > maxBytes) {
        aborted = true;
        const err = new Error('Payload too large');
        err.statusCode = 413;
        reject(err);
        req.destroy();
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
        const err = new Error('Invalid JSON');
        err.statusCode = 400;
        reject(err);
      }
    });

    req.on('error', (err) => {
      if (!aborted) reject(err);
    });
  });
}
