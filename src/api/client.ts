import { appConfig } from '@/config/app-config';
import { selectToken, signedOut } from '@/store/slices/auth-slice';
import { store } from '@/store/store';

import { ApiError } from './errors';

/** Error `code`s the backend uses for a missing, expired or invalid token. Key off these, never message text. */
const AUTH_ERROR_CODES = new Set(['UNAUTHENTICATED', 'TOKEN_EXPIRED', 'TOKEN_INVALID']);

/**
 * How long a call may take before it is given up. Native fetch has no timeout of its own, so on a dead mobile
 * connection a button would spin forever. Cloud Run's cold start fits inside these; a file upload gets longer.
 */
const TIMEOUT_MS = 20_000;
const UPLOAD_TIMEOUT_MS = 60_000;

/** Backend envelope: `{ success, message, data }`; errors are `{ success: false, message, code? }`. */
export type Envelope<T> = { success: boolean; message: string; data: T };

type RequestOptions = {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  /** JSON-serialised, except FormData (a file upload), which is sent as is. */
  body?: unknown;
  params?: Record<string, string | undefined>;
  signal?: AbortSignal;
};

/**
 * Sends the request with a timeout. The caller's `signal` (TanStack Query cancelling a query) still aborts it
 * and rethrows the AbortError; the timeout and a failed connection become an ApiError with status 0.
 */
async function send(url: string, init: RequestInit, signal: AbortSignal | undefined, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const cancel = () => controller.abort();
  if (signal?.aborted) controller.abort();
  signal?.addEventListener('abort', cancel);

  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (e) {
    if (timedOut) throw new ApiError(0, undefined, 'TIMEOUT');
    if (signal?.aborted) throw e;
    throw new ApiError(0);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
  }
}

/**
 * The one place that talks to localMart-BE: adds the bearer token, parses JSON and throws an ApiError on
 * failure. An auth-expiry error code signs the driver out. Query functions and mutations call this.
 */
export async function apiRequest<T>(path: string, { method = 'GET', body, params, signal }: RequestOptions = {}): Promise<T> {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params ?? {})) if (value !== undefined) query.set(key, value);
  const queryString = query.toString();
  const url = `${appConfig.apiUrl}${path}${queryString ? `?${queryString}` : ''}`;

  const headers: Record<string, string> = { Accept: 'application/json' };
  const token = selectToken(store.getState());
  if (token) headers.Authorization = `Bearer ${token}`;
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
  if (body !== undefined && !isForm) headers['Content-Type'] = 'application/json';

  const response = await send(
    url,
    { method, headers, body: body === undefined ? undefined : isForm ? (body as FormData) : JSON.stringify(body) },
    signal,
    isForm ? UPLOAD_TIMEOUT_MS : TIMEOUT_MS,
  );

  let json: unknown = null;
  try {
    json = await response.json();
  } catch {
    // An empty or non-JSON body (a gateway or Cloud Run error page): handled below by status.
  }

  if (!response.ok) {
    const failure = json as { message?: string; code?: string; requestId?: string } | null;
    if (failure?.code && AUTH_ERROR_CODES.has(failure.code)) store.dispatch(signedOut());
    // The request id finds this call in the Cloud Run logs.
    if (response.status >= 500) console.warn(`[api] ${method} ${path} -> ${response.status}`, failure?.requestId ?? '');
    throw new ApiError(response.status, failure?.message, failure?.code);
  }
  // A 2xx that isn't the JSON envelope (a captive Wi-Fi page, say) would otherwise crash later on `.data`.
  if (json === null && response.status !== 204) throw new ApiError(502, undefined, 'BAD_RESPONSE');
  return json as T;
}
