// HTTP behaviour outside the main sync flow: static files, body limits, CORS preflights, the event stream,
// daily backups and the entries query parameters.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { jsonRequest, startTestServer } from '../helpers/server.mjs';

/**
 * Sends a request with the path exactly as given. fetch() would normalize `..` and `%2e%2e` before sending.
 * @returns {Promise<{ status: number, headers: http.IncomingHttpHeaders, body: string }>}
 */
function rawGet(baseUrl, rawPath) {
  const { hostname, port } = new URL(baseUrl);
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname, port, path: rawPath, method: 'GET' }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => (body += chunk));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

/** Polls `check` until it returns true, or fails after `timeoutMs`. */
async function waitFor(check, message, timeoutMs = 2000) {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeoutMs) assert.fail(message);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

// ---------------- Static files ----------------

test('Static files are served with the right MIME type and cache policy', async () => {
  const srv = await startTestServer();
  try {
    const cases = [
      ['/', 'text/html; charset=utf-8', 'no-store'],
      ['/index.html', 'text/html; charset=utf-8', 'no-store'],
      ['/js/app.js', 'text/javascript; charset=utf-8', 'no-store'],
      ['/app.css', 'text/css; charset=utf-8', 'no-store'],
      ['/manifest.webmanifest', 'application/manifest+json', 'no-store'],
      ['/icon.svg', 'image/svg+xml', 'no-store'],
      // The service worker must be revalidated so updates are picked up.
      ['/sw.js', 'text/javascript; charset=utf-8', 'no-cache'],
    ];
    for (const [url, type, cache] of cases) {
      const res = await fetch(`${srv.baseUrl}${url}`);
      assert.equal(res.status, 200, url);
      assert.equal(res.headers.get('content-type'), type, url);
      assert.equal(res.headers.get('cache-control'), cache, url);
      await res.arrayBuffer();
    }
  } finally {
    await srv.cleanup();
  }
});

test('Missing static files give 404, and other methods than GET or HEAD give 405', async () => {
  const srv = await startTestServer();
  try {
    const missing = await fetch(`${srv.baseUrl}/js/does-not-exist.js`);
    assert.equal(missing.status, 404);
    assert.equal(await missing.text(), 'Not found');

    const head = await fetch(`${srv.baseUrl}/index.html`, { method: 'HEAD' });
    assert.equal(head.status, 200);
    assert.equal(await head.text(), '');

    const post = await fetch(`${srv.baseUrl}/index.html`, { method: 'POST', body: 'x' });
    assert.equal(post.status, 405);
  } finally {
    await srv.cleanup();
  }
});

test('Path traversal attempts never return files from outside public/', async () => {
  const srv = await startTestServer();
  try {
    const attempts = [
      '/../package.json',
      '/%2e%2e/package.json',
      '/..%5cpackage.json',
      '/%2e%2e%2fpackage.json',
      '/js/..%2f..%2fpackage.json',
      '/..%2f..%2fsrc%2fserver%2fconfig.js',
    ];
    for (const attempt of attempts) {
      const res = await rawGet(srv.baseUrl, attempt);
      assert.ok([400, 403, 404].includes(res.status), `${attempt} gave ${res.status}`);
      assert.doesNotMatch(res.body, /"name": "lifestyle-assistant"|createConfig/, attempt);
    }

    const badEncoding = await rawGet(srv.baseUrl, '/%E0%A4%A');
    assert.equal(badEncoding.status, 400);
  } finally {
    await srv.cleanup();
  }
});

// ---------------- Request bodies ----------------

test('A body larger than maxBodyBytes is refused with 413 and changes nothing', async () => {
  const srv = await startTestServer({ maxBodyBytes: 1024 });
  try {
    const big = { fields: { sleepNote: 'x'.repeat(4096) } };
    const res = await fetch(`${srv.baseUrl}/api/v1/entries/2026-06-01`, jsonRequest('PATCH', big));
    assert.equal(res.status, 413);
    assert.deepEqual(await res.json(), { error: 'Payload too large' });

    // Much larger than the limit: still a 413, not a dropped connection.
    const huge = { fields: { sleepNote: 'x'.repeat(2_000_000) } };
    const hugeRes = await fetch(`${srv.baseUrl}/api/v1/entries/2026-06-01`, jsonRequest('PATCH', huge));
    assert.equal(hugeRes.status, 413);
    await hugeRes.arrayBuffer();

    const small = await fetch(`${srv.baseUrl}/api/v1/entries/2026-06-01`, jsonRequest('PATCH', { wake: '07:00' }));
    assert.equal(small.status, 200);
    const entries = await (await fetch(`${srv.baseUrl}/api/v1/entries`)).json();
    assert.deepEqual(
      entries.entries.map((e) => e.data),
      [{ wake: '07:00' }],
    );
  } finally {
    await srv.cleanup();
  }
});

test('Invalid JSON is refused with 400, and an empty body counts as an empty object', async () => {
  const srv = await startTestServer();
  try {
    const invalid = await fetch(`${srv.baseUrl}/api/v1/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"clientId": "c1", ',
    });
    assert.equal(invalid.status, 400);
    assert.deepEqual(await invalid.json(), { error: 'Invalid JSON' });

    const empty = await fetch(`${srv.baseUrl}/api/v1/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    assert.equal(empty.status, 200);
    const body = await empty.json();
    assert.equal(body.serverRev, 0);
    assert.deepEqual(body.appliedMutationIds, []);

    const noType = await fetch(`${srv.baseUrl}/api/v1/settings`, { method: 'PATCH', body: '{}' });
    assert.equal(noType.status, 415);
  } finally {
    await srv.cleanup();
  }
});

// ---------------- CORS and OPTIONS ----------------

test('OPTIONS is answered with 204 on API and static paths, with CORS headers only for allowed origins', async () => {
  const srv = await startTestServer({ corsOrigins: 'https://app.example' });
  try {
    for (const url of ['/api/v1/sync', '/api/v1/entries/2026-06-01', '/index.html', '/']) {
      const allowed = await fetch(`${srv.baseUrl}${url}`, {
        method: 'OPTIONS',
        headers: { Origin: 'https://app.example', 'Access-Control-Request-Method': 'PATCH' },
      });
      assert.equal(allowed.status, 204, url);
      assert.equal(allowed.headers.get('access-control-allow-origin'), 'https://app.example', url);
      assert.match(allowed.headers.get('access-control-allow-methods') || '', /PATCH/, url);
      assert.equal(allowed.headers.get('vary'), 'Origin', url);

      const denied = await fetch(`${srv.baseUrl}${url}`, {
        method: 'OPTIONS',
        headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'PATCH' },
      });
      assert.equal(denied.status, 204, url);
      assert.equal(denied.headers.get('access-control-allow-origin'), null, url);
    }
  } finally {
    await srv.cleanup();
  }
});

test('OPTIONS preflights pass without the API token, so the browser can then send it', async () => {
  const srv = await startTestServer({ apiToken: 'a'.repeat(32) });
  try {
    const res = await fetch(`${srv.baseUrl}/api/v1/sync`, {
      method: 'OPTIONS',
      headers: { Origin: 'capacitor://localhost', 'Access-Control-Request-Headers': 'authorization' },
    });
    assert.equal(res.status, 204);
    assert.equal(res.headers.get('access-control-allow-origin'), 'capacitor://localhost');
  } finally {
    await srv.cleanup();
  }
});

// ---------------- Server-sent events ----------------

test('An event-stream client that disconnects is removed from the hub', async () => {
  const srv = await startTestServer();
  try {
    const ac = new AbortController();
    const res = await fetch(`${srv.baseUrl}/api/v1/events?clientId=tab-1`, { signal: ac.signal });
    const reader = /** @type {ReadableStream<Uint8Array>} */ (res.body).getReader();
    await reader.read(); // the "ready" event
    assert.equal(srv.app.events.clientCount, 1);

    ac.abort();
    await reader.cancel().catch(() => {});
    await waitFor(() => srv.app.events.clientCount === 0, 'the closed stream was not removed');
  } finally {
    await srv.cleanup();
  }
});

test('The event stream sends keep-alive comments every heartbeatMs', async () => {
  const srv = await startTestServer({ heartbeatMs: 30 });
  const ac = new AbortController();
  try {
    const res = await fetch(`${srv.baseUrl}/api/v1/events`, { signal: ac.signal });
    const reader = /** @type {ReadableStream<Uint8Array>} */ (res.body).getReader();
    const decoder = new TextDecoder();
    let text = '';
    while (!text.includes(': keepalive')) {
      const { value, done } = await reader.read();
      if (done) break;
      text += decoder.decode(value, { stream: true });
    }
    assert.match(text, /^event: ready\ndata: \{"rev":0\}\n\n/);
    assert.match(text, /: keepalive\n\n/);
    ac.abort();
    await reader.cancel().catch(() => {});
  } finally {
    ac.abort();
    await srv.cleanup();
  }
});

// ---------------- Daily backups ----------------

test('Writes create one daily backup per day and prune old ones to keepBackups', async () => {
  const srv = await startTestServer({ keepBackups: 3 });
  try {
    fs.mkdirSync(srv.backupDir, { recursive: true });
    for (const day of ['2020-01-01', '2020-01-02', '2020-01-03', '2020-01-04']) {
      fs.writeFileSync(path.join(srv.backupDir, `data-${day}.json`), '{}');
    }
    // A pre-import backup is a different kind of file and is never pruned by the daily rotation.
    fs.writeFileSync(path.join(srv.backupDir, 'pre-import-2020-01-01T00-00-00.000Z.json'), '{}');

    for (const wake of ['07:00', '07:10', '07:20']) {
      const res = await fetch(`${srv.baseUrl}/api/v1/entries/2026-06-01`, jsonRequest('PATCH', { wake }));
      assert.equal(res.status, 200);
    }

    const today = new Date().toISOString().slice(0, 10);
    const files = fs.readdirSync(srv.backupDir).sort();
    assert.deepEqual(files, [
      'data-2020-01-03.json',
      'data-2020-01-04.json',
      `data-${today}.json`,
      'pre-import-2020-01-01T00-00-00.000Z.json',
    ]);
    // Taken after the first write of the day only.
    const backup = JSON.parse(fs.readFileSync(path.join(srv.backupDir, `data-${today}.json`), 'utf8'));
    assert.equal(backup.entries['2026-06-01'].wake, '07:00');
  } finally {
    await srv.cleanup();
  }
});

test('A write that changes nothing takes no backup', async () => {
  const srv = await startTestServer();
  try {
    const res = await fetch(`${srv.baseUrl}/api/v1/sync`, jsonRequest('POST', { clientId: 'c1', mutations: [] }));
    assert.equal(res.status, 200);
    assert.equal(fs.existsSync(srv.backupDir), false);
  } finally {
    await srv.cleanup();
  }
});

// ---------------- Entries query parameters ----------------

test('GET /api/v1/entries filters by from, to and sinceRev, and rejects an invalid sinceRev', async () => {
  const srv = await startTestServer();
  try {
    for (const [day, wake] of [
      ['2026-06-01', '07:00'],
      ['2026-06-02', '07:10'],
      ['2026-06-03', '07:20'],
      ['2026-06-04', '07:30'],
    ]) {
      await fetch(`${srv.baseUrl}/api/v1/entries/${day}`, jsonRequest('PATCH', { wake }));
    }
    // Clearing every field of a day soft-deletes it (rev 5).
    await fetch(`${srv.baseUrl}/api/v1/entries/2026-06-04`, { method: 'DELETE' });

    const get = async (query) => {
      const res = await fetch(`${srv.baseUrl}/api/v1/entries${query}`);
      return { status: res.status, body: await res.json() };
    };
    const days = (r) => r.body.entries.map((e) => e.dateKey);

    const all = await get('');
    assert.equal(all.body.serverRev, 5);
    assert.deepEqual(days(all), ['2026-06-01', '2026-06-02', '2026-06-03']);

    assert.deepEqual(days(await get('?from=2026-06-02')), ['2026-06-02', '2026-06-03']);
    assert.deepEqual(days(await get('?to=2026-06-02')), ['2026-06-01', '2026-06-02']);
    assert.deepEqual(days(await get('?from=2026-06-02&to=2026-06-02')), ['2026-06-02']);

    // sinceRev returns changes after that revision, deletions included, so a client can catch up.
    const since = await get('?sinceRev=2');
    assert.deepEqual(days(since), ['2026-06-03', '2026-06-04']);
    assert.ok(since.body.entries.find((e) => e.dateKey === '2026-06-04').deletedAt);
    assert.deepEqual(days(await get('?sinceRev=')), days(all), 'an empty sinceRev is ignored');

    for (const bad of ['-1', 'abc', 'Infinity']) {
      const res = await get(`?sinceRev=${bad}`);
      assert.equal(res.status, 400, bad);
      assert.deepEqual(res.body, { error: 'Invalid sinceRev parameter' });
    }

    const deleted = await fetch(`${srv.baseUrl}/api/v1/entries/2026-06-04`);
    assert.equal(deleted.status, 404);
  } finally {
    await srv.cleanup();
  }
});
