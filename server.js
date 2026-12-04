// Habit Tracker local server – no dependencies. Run: node server.js
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.env.PORT) || 4321;
const HOST = process.env.HOST || '127.0.0.1';
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const DATA_FILE = path.join(DATA_DIR, 'data.json');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const MAX_BODY = 20 * 1024 * 1024;
const KEEP_BACKUPS = 30;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};

function readData() {
  if (!fs.existsSync(DATA_FILE)) return { version: 1, settings: {}, entries: {} };
  return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
}

function backupOncePerDay() {
  if (!fs.existsSync(DATA_FILE)) return;
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const day = new Date().toISOString().slice(0, 10);
  const target = path.join(BACKUP_DIR, `data-${day}.json`);
  if (!fs.existsSync(target)) fs.copyFileSync(DATA_FILE, target);
  const files = fs.readdirSync(BACKUP_DIR).filter((f) => /^data-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
  for (const f of files.slice(0, Math.max(0, files.length - KEEP_BACKUPS))) fs.unlinkSync(path.join(BACKUP_DIR, f));
}

function writeData(doc) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  backupOncePerDay();
  const tmp = `${DATA_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(doc, null, 2));
  fs.renameSync(tmp, DATA_FILE);
}

function isValidDoc(doc) {
  return doc && typeof doc === 'object' && !Array.isArray(doc)
    && doc.entries && typeof doc.entries === 'object' && !Array.isArray(doc.entries)
    && Object.keys(doc.entries).every((k) => /^\d{4}-\d{2}-\d{2}$/.test(k));
}

function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

function handleApi(req, res) {
  if (req.method === 'GET') {
    try {
      return send(res, 200, readData());
    } catch (e) {
      return send(res, 500, { error: `Could not read data file: ${e.message}` });
    }
  }
  if (req.method === 'PUT') {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        send(res, 413, { error: 'Payload too large' });
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      if (res.writableEnded) return;
      let doc;
      try {
        doc = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch {
        return send(res, 400, { error: 'Invalid JSON' });
      }
      if (!isValidDoc(doc)) return send(res, 400, { error: 'Invalid data document' });
      try {
        doc.updatedAt = new Date().toISOString();
        writeData(doc);
        send(res, 200, { ok: true, updatedAt: doc.updatedAt });
      } catch (e) {
        send(res, 500, { error: `Could not save: ${e.message}` });
      }
    });
    return;
  }
  send(res, 405, { error: 'Method not allowed' });
}

function serveStatic(req, res) {
  const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const file = path.normalize(path.join(PUBLIC_DIR, urlPath === '/' ? 'index.html' : urlPath));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) return send(res, 403, 'Forbidden', 'text/plain');
  fs.readFile(file, (err, buf) => {
    if (err) return send(res, 404, 'Not found', 'text/plain');
    send(res, 200, buf, MIME[path.extname(file).toLowerCase()] || 'application/octet-stream');
  });
}

const server = http.createServer((req, res) => {
  if (req.url.startsWith('/api/data')) return handleApi(req, res);
  if (req.method !== 'GET') return send(res, 405, 'Method not allowed', 'text/plain');
  serveStatic(req, res);
});

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  server.listen(PORT, HOST, () => {
    console.log(`Habit Tracker running at http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
    console.log(`Data file: ${DATA_FILE}`);
  });
}

export { server, isValidDoc };
