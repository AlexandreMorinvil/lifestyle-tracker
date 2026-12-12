// @ts-check
/** @import { IncomingMessage, ServerResponse } from 'node:http' */

/** @typedef {ReturnType<typeof createEventHub>} EventHub */

/**
 * Lightweight Server-Sent Events (SSE) hub for broadcasting revision updates
 * to all connected web browsers and Capacitor tablet clients.
 * @param {{ heartbeatMs?: number }} [options] `heartbeatMs`: interval of the keep-alive comments.
 */
export function createEventHub({ heartbeatMs = 25_000 } = {}) {
  /** @type {Set<{ res: ServerResponse, clientId: string | string[] | null }>} */
  const clients = new Set();

  const timer = setInterval(() => {
    for (const client of clients) {
      try {
        client.res.write(': keepalive\n\n');
      } catch {
        clients.delete(client);
      }
    }
  }, heartbeatMs);
  timer.unref?.();

  /**
   * Turns the response into an event stream and sends a `ready` event with the current revision.
   * @param {IncomingMessage} req
   * @param {ServerResponse} res
   * @param {{ clientId?: string | string[] | null, currentRev?: number }} [options]
   */
  function subscribe(req, res, { clientId = null, currentRev = 0 } = {}) {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });

    const client = { res, clientId };
    clients.add(client);

    res.write(`event: ready\ndata: ${JSON.stringify({ rev: currentRev })}\n\n`);

    const cleanup = () => {
      clients.delete(client);
    };
    req.on('close', cleanup);
    res.on('close', cleanup);
    res.on('error', cleanup);
  }

  /**
   * Tells every client that the data changed, so they pull.
   * @param {number} rev New server revision.
   * @param {string | null} [sourceClientId] Client that made the change; it can skip its own notification.
   */
  function broadcastSync(rev, sourceClientId = null) {
    const payload = `event: sync\ndata: ${JSON.stringify({ rev, sourceClientId })}\n\n`;
    for (const client of clients) {
      try {
        client.res.write(payload);
      } catch {
        clients.delete(client);
      }
    }
  }

  function closeAll() {
    clearInterval(timer);
    for (const client of clients) {
      try {
        client.res.end();
      } catch {
        // Ignore
      }
    }
    clients.clear();
  }

  return {
    subscribe,
    broadcastSync,
    closeAll,
    get clientCount() {
      return clients.size;
    },
  };
}
