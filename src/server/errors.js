// @ts-check
/**
 * An expected failure whose status and message are safe to send to the client.
 * Anything that is not an HttpError is treated as an internal error: it is logged and the client only sees a
 * generic 500 message.
 */
export class HttpError extends Error {
  /**
   * @param {number} status HTTP status code.
   * @param {string} message Sent to the client as `{ error: message }`.
   */
  constructor(status, message) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
  }
}

/** Invalid input (bad date key, malformed patch, invalid document). Maps to 400. */
export class ValidationError extends HttpError {
  /** @param {string} message */
  constructor(message) {
    super(400, message);
    this.name = 'ValidationError';
  }
}
