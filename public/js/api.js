// HTTP + fetch-based SSE client with configurable base URL and optional Bearer token.
import { getConnectionConfig, resolveBaseUrl } from './config.js';

export class ApiError extends Error {
  constructor(message, { status = 0, code = 'API_ERROR' } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

function buildHeaders(cfg, extra = {}) {
  const headers = {
    'X-Client-Id': cfg.clientId,
    ...extra,
  };
  if (cfg.apiToken) {
    headers.Authorization = `Bearer ${cfg.apiToken}`;
  }
  return headers;
}

export async function apiRequest(path, { method = 'GET', body, config = null, signal } = {}) {
  const cfg = config ? { ...getConnectionConfig(), ...config } : getConnectionConfig();
  const baseUrl = resolveBaseUrl(cfg);
  if (baseUrl === null) {
    throw new ApiError('Server URL not configured', { status: 0, code: 'UNCONFIGURED' });
  }

  const headers = buildHeaders(cfg, body !== undefined ? { 'Content-Type': 'application/json' } : {});
  let res;
  try {
    res = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      cache: 'no-store',
      signal,
    });
  } catch (err) {
    throw new ApiError(err.message || 'Network unreachable', { status: 0, code: 'NETWORK' });
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(data.error || `Server returned ${res.status}`, {
      status: res.status,
      code: res.status === 401 ? 'AUTH' : 'HTTP',
    });
  }
  return data;
}

export function checkHealth(overrideConfig = null) {
  return apiRequest('/api/v1/health', { config: overrideConfig });
}

export function syncBatch({ clientId, lastSyncedRev, mutations }) {
  return apiRequest('/api/v1/sync', {
    method: 'POST',
    body: { clientId, lastSyncedRev, mutations },
  });
}

export function importDocument(document, { mode = 'merge', importSettings = true } = {}) {
  return apiRequest('/api/v1/import', {
    method: 'POST',
    body: { document, mode, importSettings },
  });
}

/**
 * Opens an authenticated Server-Sent Events stream using fetch() + ReadableStream
 * so Authorization: Bearer headers work cleanly in both browsers and Capacitor WebView.
 */
export async function streamEvents({ onEvent, onOpen, signal } = {}) {
  const cfg = getConnectionConfig();
  const baseUrl = resolveBaseUrl(cfg);
  if (baseUrl === null) {
    throw new ApiError('Server URL not configured', { status: 0, code: 'UNCONFIGURED' });
  }

  const res = await fetch(`${baseUrl}/api/v1/events?clientId=${encodeURIComponent(cfg.clientId)}`, {
    method: 'GET',
    headers: buildHeaders(cfg, { Accept: 'text/event-stream' }),
    cache: 'no-store',
    signal,
  });

  if (!res.ok) {
    throw new ApiError(`Events stream returned ${res.status}`, {
      status: res.status,
      code: res.status === 401 ? 'AUTH' : 'HTTP',
    });
  }
  if (!res.body) throw new ApiError('Streaming not supported', { status: 0, code: 'STREAM' });

  onOpen?.();

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split(/\r?\n\r?\n/);
      buffer = blocks.pop() || '';

      for (const block of blocks) {
        if (!block.trim() || block.startsWith(':')) continue;
        let eventName = 'message';
        const dataLines = [];
        for (const line of block.split(/\r?\n/)) {
          if (line.startsWith('event:')) eventName = line.slice(6).trim();
          else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
        }
        if (!dataLines.length) continue;
        try {
          const parsed = JSON.parse(dataLines.join('\n'));
          onEvent?.(eventName, parsed);
        } catch {
          // Ignore malformed event payloads
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
}
