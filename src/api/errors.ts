export const NETWORK_MESSAGE = 'Cannot reach the server. Check your connection and try again.';
export const TIMEOUT_MESSAGE = 'The server is taking too long to answer. Check your connection and try again.';

/**
 * What to say when the server sent no message of its own: a gateway or Cloud Run error page, a body that
 * isn't JSON, or a dropped connection. Keyed by status; `status` 0 means the server was never reached.
 */
function messageForStatus(status: number, code?: string): string {
  if (code === 'TIMEOUT') return TIMEOUT_MESSAGE;
  if (status === 0) return NETWORK_MESSAGE;
  if (status === 401) return 'Your session has ended. Sign in again.';
  if (status === 403) return 'Your account cannot do this.';
  if (status === 404) return 'That is no longer available. Pull to refresh.';
  if (status === 413) return 'That file is too large.';
  if (status === 429) return 'Too many tries. Wait a minute and try again.';
  if (status >= 500) return 'Local Mart is having trouble right now. Try again in a moment.';
  return 'Something went wrong. Try again.';
}

/**
 * A failed API call. `status` is 0 when the server could not be reached at all. `message` is always safe to
 * show: the server's own message (localMart-BE never puts internals in one), or one picked from the status.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;
  /** The server's own message, if it sent one. */
  readonly serverMessage?: string;

  constructor(status: number, serverMessage?: string, code?: string) {
    super(serverMessage || messageForStatus(status, code));
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.serverMessage = serverMessage;
  }

  /** Worth trying again unchanged: no connection, a timeout, or a server-side failure. A 4xx will not change. */
  get transient() {
    return this.status === 0 || this.status >= 500;
  }
}

/** The message for a failed call, safe to show. Anything that isn't an ApiError (a bug) gets the fallback. */
export function errorMessage(error: unknown, fallback = 'Something went wrong. Try again.'): string {
  return error instanceof ApiError ? error.message : fallback;
}

/**
 * Awaits a data-layer call for a screen. An ApiError passes through (its message is already safe and its
 * status and code stay readable); anything else becomes an Error with the fallback, so a screen can show
 * `e.message` without ever leaking a JavaScript error.
 */
export async function safely<T>(promise: Promise<T>, fallback?: string): Promise<T> {
  try {
    return await promise;
  } catch (e) {
    if (e instanceof ApiError) throw e;
    console.warn('[driver] unexpected error', e);
    throw new Error(errorMessage(e, fallback));
  }
}
