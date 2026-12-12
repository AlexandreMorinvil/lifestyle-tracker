import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SERVER_DIR = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(SERVER_DIR, '..', '..');

const DEFAULT_PORT = 4321;
const MIN_TOKEN_LENGTH = 32;

// Origins of the Capacitor Android app (androidScheme: https) and local development. Every other cross-origin
// caller must be listed in CORS_ORIGINS. The web client served by Node is same-origin and needs no CORS at all.
const DEFAULT_CORS_ORIGINS = ['https://localhost', 'http://localhost', 'capacitor://localhost', 'ionic://localhost'];

function isFlagSet(value) {
  return value === true || value === '1' || value === 'true';
}

function parsePort(raw) {
  if (raw === undefined || raw === null || raw === '') return DEFAULT_PORT;
  const text = String(raw).trim();
  return /^\d+$/.test(text) ? Number(text) : NaN;
}

export function createConfig(overrides = {}) {
  const env = overrides.env || process.env;
  const dataDir = overrides.dataDir ?? env.DATA_DIR ?? path.join(ROOT, 'data');
  const corsRaw = overrides.corsOrigins ?? env.CORS_ORIGINS;
  const extraOrigins = Array.isArray(corsRaw)
    ? corsRaw
    : typeof corsRaw === 'string' && corsRaw.trim()
      ? corsRaw
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : [];

  const dbFile = overrides.dbFile ?? env.DB_FILE ?? path.join(dataDir, 'lifestyle.db');
  const legacyDbFile =
    overrides.legacyDbFile !== undefined
      ? overrides.legacyDbFile
      : (env.LEGACY_DB_FILE ?? (dbFile === ':memory:' ? null : path.join(dataDir, 'habits.db')));

  return {
    appVersion: '2.0.0',
    port: parsePort(overrides.port ?? env.PORT),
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
    allowNoToken: isFlagSet(overrides.allowNoToken ?? env.ALLOW_NO_TOKEN),
    // '*' is never matched literally; allowing every origin needs the explicit CORS_ALLOW_ANY=1.
    corsOrigins: [...new Set([...DEFAULT_CORS_ORIGINS, ...extraOrigins])].filter((o) => o !== '*'),
    corsAllowAny: isFlagSet(overrides.corsAllowAny ?? env.CORS_ALLOW_ANY),
    corsWildcardIgnored: extraOrigins.includes('*'),
  };
}

/** True for addresses that only accept connections from this machine. */
export function isLoopbackHost(host) {
  const h = String(host ?? '')
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '');
  return h === 'localhost' || h === '::1' || /^127(\.\d{1,3}){3}$/.test(h);
}

/**
 * Checks a config for settings that would make the server unsafe or silently misbehave.
 * `errors` must stop the server from starting; `warnings` are printed but allowed.
 */
export function validateConfig(config) {
  const errors = [];
  const warnings = [];

  if (!Number.isInteger(config.port) || config.port < 1 || config.port > 65535) {
    errors.push('PORT must be an integer from 1 to 65535.');
  }

  if (!isLoopbackHost(config.host) && !config.apiToken) {
    if (config.allowNoToken) {
      warnings.push(
        `HOST=${config.host} accepts connections from other machines and API_TOKEN is not set ` +
          '(allowed because ALLOW_NO_TOKEN=1). Anyone who can reach this address can read and change your data.',
      );
    } else {
      errors.push(
        `HOST=${config.host} accepts connections from other machines, so API_TOKEN is required. ` +
          'Set API_TOKEN (for example: openssl rand -hex 32), bind to 127.0.0.1, ' +
          'or set ALLOW_NO_TOKEN=1 to accept the risk.',
      );
    }
  }

  if (config.apiToken && config.apiToken.length < MIN_TOKEN_LENGTH) {
    warnings.push(`API_TOKEN is shorter than ${MIN_TOKEN_LENGTH} characters. Use a long random value.`);
  }

  if (config.corsAllowAny) {
    warnings.push('CORS_ALLOW_ANY=1: any web page you open can call the API. Only use this for debugging.');
  } else if (config.corsWildcardIgnored) {
    warnings.push('CORS_ORIGINS contains "*", which is ignored. List origins explicitly, or set CORS_ALLOW_ANY=1.');
  }

  return { errors, warnings };
}
