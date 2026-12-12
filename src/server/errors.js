/**
 * An expected failure whose status and message are safe to send to the client.
 * Anything that is not an HttpError is treated as an internal error: it is logged and the client only sees a
 * generic 500 message.
 */
export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
  }
}

/** Invalid input (bad date key, malformed patch, invalid document). Maps to 400. */
export class ValidationError extends HttpError {
  constructor(message) {
    super(400, message);
    this.name = 'ValidationError';
  }
}
