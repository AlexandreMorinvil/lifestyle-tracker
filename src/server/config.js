import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SERVER_DIR = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(SERVER_DIR, '..', '..');

// Origins of the Capacitor Android app (androidScheme: https) and local development. Every other cross-origin
// caller must be listed in CORS_ORIGINS. The web client served by Node is same-origin and needs no CORS at all.
const DEFAULT_CORS_ORIGINS = [
  'https://localhost',
  'http://localhost',
  'capacitor://localhost',
  'ionic://localhost',
];

function isFlagSet(value) {
  return value === true || value === '1' || value === 'true';
}

export function createConfig(overrides = {}) {
  const env = overrides.env || process.env;
  const dataDir = overrides.dataDir ?? env.DATA_DIR ?? path.join(ROOT, 'data');
  const corsRaw = overrides.corsOrigins ?? env.CORS_ORIGINS;
  const extraOrigins = Array.isArray(corsRaw)
    ? corsRaw
    : typeof corsRaw === 'string' && corsRaw.trim()
      ? corsRaw.split(',').map((s) => s.trim()).filter(Boolean)
      : [];

  const dbFile = overrides.dbFile ?? env.DB_FILE ?? path.join(dataDir, 'lifestyle.db');
  const legacyDbFile = overrides.legacyDbFile !== undefined
    ? overrides.legacyDbFile
    : env.LEGACY_DB_FILE ?? (dbFile === ':memory:' ? null : path.join(dataDir, 'habits.db'));

  return {
    appVersion: '2.0.0',
    port: Number(overrides.port ?? env.PORT) || 4321,
    host: overrides.host ?? env.HOST ?? '127.0.0.1',
    rootDir: ROOT,
    publicDir: overrides.publicDir ?? path.join(ROOT, 'public'),
    dataDir,
    dbFile,
    legacyDbFile,
    legacyDataFile: overrides.legacyDataFile ?? path.join(dataDir, 'data.json'),
    backupDir: overrides.backupDir ?? path.join(dataDir, 'backups'),
    keepBackups: Number(overrides.keepBackups ?? env.KEEP_BACKUPS) || 30,
    maxBodyBytes: Number(overrides.maxBodyBytes ?? env.MAX_BODY) || 20 * 1024 * 1024,
    apiToken: (overrides.apiToken ?? env.API_TOKEN ?? '').trim() || null,
    // '*' is never matched literally; allowing every origin needs the explicit CORS_ALLOW_ANY=1.
    corsOrigins: [...new Set([...DEFAULT_CORS_ORIGINS, ...extraOrigins])].filter((o) => o !== '*'),
    corsAllowAny: isFlagSet(overrides.corsAllowAny ?? env.CORS_ALLOW_ANY),
    corsWildcardIgnored: extraOrigins.includes('*'),
  };
}
