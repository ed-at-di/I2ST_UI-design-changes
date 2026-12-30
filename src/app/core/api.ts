import { API_BASE } from './constants';
import { AnyRecord } from './models';

let authenticatedUserId = '';
let csrfTokenPromise: Promise<string> | null = null;

const CSRF_COOKIE_NAME = 'I2ST-XSRF-TOKEN';
const CSRF_HEADER_NAME = 'X-I2ST-XSRF-TOKEN';
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function setAuthenticatedApiUserId(userId: string | number | null | undefined): void {
  authenticatedUserId = String(userId ?? '').trim();
}

function userApiBase(base: string): string {
  if (!authenticatedUserId) {
    throw new Error('The authenticated Imitate user ID is unavailable. Sign in again and retry.');
  }
  return `${base}/user/${encodeURIComponent(authenticatedUserId)}`;
}

export function clearCsrfToken(): void {
  csrfTokenPromise = null;
  if (typeof document !== 'undefined') {
    document.cookie = `${CSRF_COOKIE_NAME}=; Max-Age=0; path=/; SameSite=Strict`;
  }
}

export async function ensureCsrfToken(): Promise<string> {
  const existingToken = csrfTokenFromCookie();
  if (existingToken) return existingToken;
  return refreshCsrfToken();
}

export async function refreshCsrfToken(): Promise<string> {
  if (!csrfTokenPromise) {
    csrfTokenPromise = fetch(`${userApiBase(API_BASE)}/csrf-token`, {
      credentials: 'include',
      headers: { Accept: 'application/json' },
    })
      .then(async (response) => {
        const data = await response.json().catch(() => ({} as AnyRecord));
        if (!response.ok) {
          throw new Error(messageFromErrorPayload(data, `CSRF token request failed with status ${response.status}`));
        }
        const token = typeof data['csrfToken'] === 'string' ? data['csrfToken'] : csrfTokenFromCookie();
        if (!token) throw new Error('The scenario service did not return a CSRF token.');
        return token;
      })
      .finally(() => {
        csrfTokenPromise = null;
      });
  }
  return csrfTokenPromise;
}

async function requestHeaders(options: RequestInit): Promise<Headers> {
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  if (isStateChanging(options.method) && !headers.has(CSRF_HEADER_NAME)) {
    headers.set(CSRF_HEADER_NAME, await ensureCsrfToken());
  }
  return headers;
}

function csrfTokenFromCookie(): string {
  if (typeof document === 'undefined') return '';
  const prefix = `${CSRF_COOKIE_NAME}=`;
  const cookie = document.cookie
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix));
  return cookie ? decodeURIComponent(cookie.slice(prefix.length)) : '';
}

function isStateChanging(method: string | undefined): boolean {
  return !SAFE_METHODS.has((method || 'GET').toUpperCase());
}

/**
 * Backend errors may send `detail` as a plain string (older/simple routes) or as a
 * structured object like `{ error, message, request_id, ... }` (routes with expanded
 * error handling, e.g. /chatbot/sessions). Normalize both shapes into one readable
 * message so the UI never shows a bare "[object Object]" and still surfaces the
 * request_id for cross-referencing server logs.
 */
function messageFromErrorPayload(data: AnyRecord, fallback: string): string {
  const detail = data['detail'];
  if (typeof detail === 'string' && detail.trim()) {
    return detail;
  }
  const structured = (typeof detail === 'object' && detail) || data['error'] || {};
  const message =
    (typeof structured === 'object' && (structured['message'] || structured['error'])) ||
    (typeof structured === 'string' ? structured : '') ||
    data['message'];
  const requestId = (typeof detail === 'object' && detail && detail['request_id']) || data['request_id'];
  if (message) {
    return requestId ? `${message} (ref: ${requestId})` : String(message);
  }
  return fallback;
}

export async function api(path: string, options: RequestInit = {}): Promise<AnyRecord> {
  const headers = await requestHeaders(options);
  const response = await fetch(path === '/health' ? `${API_BASE}${path}` : `${userApiBase(API_BASE)}${path}`, {
    ...options,
    credentials: 'include',
    headers,
  });
  const text = await response.text();
  let data: AnyRecord = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      const looksLikeHtml = /^\s*(?:<!doctype\s+html|<html\b)/i.test(text);
      data = {
        detail: looksLikeHtml
          ? `The scenario service returned an HTML gateway error (status ${response.status}). Retry after confirming the v5 backend connection.`
          : text,
      };
    }
  }
  if (!response.ok) {
    const error = new Error(messageFromErrorPayload(data, `Request failed with status ${response.status}`));
    const detail = data['detail'];
    const code = typeof detail === 'object' && detail ? detail['error'] : data['error'];
    Object.assign(error, { status: response.status, code, data });
    throw error;
  }
  return data;
}

export async function uiApi(path: string, options: RequestInit = {}): Promise<AnyRecord> {
  const headers = await requestHeaders(options);
  const response = await fetch(`${userApiBase('/ui-api')}${path}`, {
    ...options,
    credentials: 'include',
    headers,
  });
  const data: AnyRecord = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(messageFromErrorPayload(data, `Request failed with status ${response.status}`));
    const detail = data['detail'];
    const code = typeof detail === 'object' && detail ? detail['error'] : data['error'];
    Object.assign(error, { status: response.status, code, data });
    throw error;
  }
  return data;
}
