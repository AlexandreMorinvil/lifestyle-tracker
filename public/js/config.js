// Client connection & device identity configuration (works in browser, PWA, and Capacitor).

const KEYS = {
  serverUrl: 'la.serverUrl',
  apiToken: 'la.apiToken',
  clientId: 'la.clientId',
};

export function isCapacitorNative() {
  try {
    return Boolean(window.Capacitor?.isNativePlatform?.());
  } catch {
    return false;
  }
}

export function normalizeServerUrl(raw) {
  const s = String(raw ?? '').trim().replace(/\/+$/, '');
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  return `https://${s}`;
}

export function getClientId() {
  let id = localStorage.getItem(KEYS.clientId);
  if (!id) {
    id = typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `client-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(KEYS.clientId, id);
  }
  return id;
}

export function getConnectionConfig() {
  const savedUrl = localStorage.getItem(KEYS.serverUrl) || '';
  const apiToken = localStorage.getItem(KEYS.apiToken) || '';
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

  const token = String(apiToken ?? '').trim();
  if (token) localStorage.setItem(KEYS.apiToken, token);
  else localStorage.removeItem(KEYS.apiToken);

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
