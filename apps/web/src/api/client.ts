export class ApiError extends Error {
  readonly status: number;
  readonly detail: unknown;

  constructor(message: string, status: number, detail?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.detail = detail;
  }
}

export const AUTH_TOKEN_KEY = 'token';
export const AUTH_EXPIRED_EVENT = 'workbench:auth-expired';

export function getToken(): string | null {
  try {
    return localStorage.getItem(AUTH_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(AUTH_TOKEN_KEY, token);
    else localStorage.removeItem(AUTH_TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
}

/**
 * Convert any FastAPI / provider error payload into a readable message.
 * Never returns "[object Object]".
 */
export function extractErrorMessage(payload: unknown, fallback = '请求失败，请稍后重试'): string {
  if (typeof payload === 'string') {
    const trimmed = payload.trim();
    return trimmed || fallback;
  }
  if (!payload || typeof payload !== 'object') {
    return fallback;
  }
  const obj = payload as Record<string, unknown>;
  if ('detail' in obj && obj.detail != null) {
    if (typeof obj.detail === 'string') return obj.detail;
    if (Array.isArray(obj.detail)) {
      const parts = obj.detail
        .map((entry) => {
          if (typeof entry === 'string') return entry;
          if (entry && typeof entry === 'object') {
            const e = entry as Record<string, unknown>;
            const msg = typeof e.msg === 'string' ? e.msg : JSON.stringify(e);
            const loc = Array.isArray(e.loc) ? e.loc.join('.') : '';
            return loc ? `${loc}: ${msg}` : msg;
          }
          return String(entry);
        })
        .filter(Boolean);
      if (parts.length) return parts.join('；');
    }
    if (typeof obj.detail === 'object') {
      return extractErrorMessage(obj.detail, fallback);
    }
  }
  for (const key of ['message', 'error', 'reason', 'summary']) {
    const val = obj[key];
    if (typeof val === 'string' && val.trim()) return val.trim();
    if (val && typeof val === 'object') {
      const nested = extractErrorMessage(val, '');
      if (nested) return nested;
    }
  }
  try {
    const text = JSON.stringify(obj);
    return text && text !== '{}' ? text : fallback;
  } catch {
    return fallback;
  }
}

export interface RequestOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  rawBody?: BodyInit;
  skipAuthEvent?: boolean;
  /** Reads default to 15 seconds. Set 0 for long-running requests. */
  timeoutMs?: number;
}

export async function apiRequest<T = unknown>(path: string, options: RequestOptions = {}): Promise<T> {
  const read = ['GET', 'HEAD'].includes((options.method ?? 'GET').toUpperCase());
  const { timeoutMs = read ? 15_000 : 0, signal, ...request } = options;
  if (timeoutMs <= 0) return sendRequest<T>(path, { ...request, signal });

  const controller = new AbortController();
  const cancel = () => controller.abort(signal?.reason);
  if (signal?.aborted) cancel();
  else signal?.addEventListener('abort', cancel, { once: true });
  let timedOut = false;
  const timer = setTimeout(() => {
    if (controller.signal.aborted) return;
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    // Keep the deadline active while downloading the response body too.
    return await sendRequest<T>(path, { ...request, signal: controller.signal });
  } catch (error) {
    if (timedOut) throw new ApiError('请求超时，请检查网络后重试', 408);
    if (!controller.signal.aborted && error instanceof TypeError) {
      throw new ApiError('连接失败，请检查网络后重试', 0);
    }
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
  }
}

async function sendRequest<T>(path: string, options: RequestOptions): Promise<T> {
  const { body, rawBody, headers: extraHeaders, skipAuthEvent, ...rest } = options;
  const headers = new Headers(extraHeaders);
  const token = getToken();
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  let fetchBody: BodyInit | undefined = rawBody;
  if (body !== undefined && rawBody === undefined) {
    if (!headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    fetchBody = JSON.stringify(body);
  }

  const response = await fetch(path, {
    ...rest,
    headers,
    body: fetchBody,
    credentials: 'include',
  });

  if (response.status === 401 && !skipAuthEvent && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(AUTH_EXPIRED_EVENT));
  }

  if (!response.ok) {
    let payload: unknown = null;
    const ct = response.headers.get('content-type') || '';
    try {
      payload = ct.includes('application/json') ? await response.json() : await response.text();
    } catch {
      payload = null;
    }
    throw new ApiError(
      extractErrorMessage(payload, `HTTP ${response.status} ${response.statusText}`.trim()),
      response.status,
      payload,
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const ct = response.headers.get('content-type') || '';
  if (ct.includes('application/json')) {
    return (await response.json()) as T;
  }
  return (await response.text()) as unknown as T;
}

export function withAuthQuery(url: string): string {
  const token = getToken();
  if (!token) return url;
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}token=${encodeURIComponent(token)}`;
}
