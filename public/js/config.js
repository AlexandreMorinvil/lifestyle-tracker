// Client connection & device identity configuration (works in browser, PWA, and Capacitor).

const KEYS = {
  serverUrl: 'la.serverUrl',
  apiToken: 'la.apiToken',
  clientId: 'la.clientId',
};
// Deprecated: keys used while the app was called Habit Tracker (before v2.0.0, released 2026-12-11). They are read
// once and copied to the `la.*` keys above. Remove this migration, and the CHANGELOG "Deprecated" note, after
// 2027-12-11 (one year after v2.0.0): by then every device that still had them has opened the app at least once.
const LEGACY_KEYS = {
  serverUrl: 'ht.serverUrl',
  apiToken: 'ht.apiToken',
  clientId: 'ht.clientId',
};

function readMigratedKey(name) {
  const current = localStorage.getItem(KEYS[name]);
  if (current != null && current !== '') return current;
  const legacy = localStorage.getItem(LEGACY_KEYS[name]);
  if (legacy != null && legacy !== '') {
    try {
      localStorage.setItem(KEYS[name], legacy);
    } catch {
      /* storage full or unavailable: migrate again next time */
    }
    return legacy;
  }
  return '';
}

export function isCapacitorNative() {
  try {
    return Boolean(window.Capacitor?.isNativePlatform?.());
  } catch {
    return false;
  }
}

export function normalizeServerUrl(raw) {
  const s = String(raw ?? '')
    .trim()
    .replace(/\/+$/, '');
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  return `https://${s}`;
}

export function getClientId() {
  let id = readMigratedKey('clientId');
  if (!id) {
    id =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `client-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(KEYS.clientId, id);
  }
  return id;
}

export function getConnectionConfig() {
  const savedUrl = readMigratedKey('serverUrl');
  const apiToken = readMigratedKey('apiToken');
  return {
    serverUrl: normalizeServerUrl(savedUrl),
    apiToken: apiToken.trim(),
    clientId: getClientId(),
    isNative: isCapacitorNative(),
  };
}

export function saveConnectionConfig({ serverUrl, apiToken }) {
  const normalized = normalizeServerUrl(serverUrl);
  if (normalized) localStorage.setItem(KEYS.serverUrl, normalized);
  else localStorage.removeItem(KEYS.serverUrl);
  localStorage.removeItem(LEGACY_KEYS.serverUrl);

  const token = String(apiToken ?? '').trim();
  if (token) localStorage.setItem(KEYS.apiToken, token);
  else localStorage.removeItem(KEYS.apiToken);
  localStorage.removeItem(LEGACY_KEYS.apiToken);

  return getConnectionConfig();
}

/**
 * Resolves the API base URL.
 * - In a normal browser/PWA served by Node: empty string means same-origin.
 * - In Capacitor native WebView: requires an explicitly configured remote serverUrl.
 */
export function resolveBaseUrl(cfg = getConnectionConfig()) {
  if (cfg.serverUrl) return cfg.serverUrl;
  if (cfg.isNative) return null;
  return '';
}
