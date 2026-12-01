export const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || 'http://127.0.0.1:8000/api/v1'
).replace(/\/$/, '');

export class ApiError extends Error {
  status: number;
  code: string;
  requestId?: string;

  constructor(options: {
    message: string;
    status: number;
    code?: string;
    requestId?: string;
  }) {
    super(options.message);
    this.name = 'ApiError';
    this.status = options.status;
    this.code = options.code || `HTTP_${options.status}`;
    this.requestId = options.requestId;
  }
}

interface AuthBridge {
  getAccessToken: () => string | null;
  refreshAccessToken: () => Promise<string | null>;
  onUnauthorized: () => void;
}

let authBridge: AuthBridge = {
  getAccessToken: () => null,
  refreshAccessToken: async () => null,
  onUnauthorized: () => {},
};

let inflightRefresh: Promise<string | null> | null = null;

export function configureApiAuth(bridge: AuthBridge): void {
  authBridge = bridge;
}

function createRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `req-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

async function refreshTokenSingleFlight(): Promise<string | null> {
  if (!inflightRefresh) {
    inflightRefresh = authBridge.refreshAccessToken().finally(() => {
      inflightRefresh = null;
    });
  }
  return inflightRefresh;
}

export function buildApiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) {
    return path;
  }
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE_URL}${normalized}`;
}

export async function parseApiError(response: Response): Promise<ApiError> {
  let code = `HTTP_${response.status}`;
  let message = response.statusText || `Request failed with status ${response.status}`;
  let requestId = response.headers.get('X-Request-ID') || undefined;

  try {
    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const payload = (await response.json()) as {
        error?: { code?: string; message?: string; request_id?: string };
        detail?: string | Array<{ msg?: string }>;
        message?: string;
      };
      if (payload?.error) {
        code = payload.error.code || code;
        message = payload.error.message || message;
        requestId = payload.error.request_id || requestId;
      } else if (typeof payload?.detail === 'string') {
        message = payload.detail;
      } else if (Array.isArray(payload?.detail) && payload.detail[0]?.msg) {
        message = payload.detail[0].msg;
      } else if (typeof payload?.message === 'string') {
        message = payload.message;
      }
    } else {
      const text = await response.text();
      if (text.trim()) {
        message = text.trim();
      }
    }
  } catch {
    // Fallback to HTTP status message if error body cannot be decoded.
  }

  return new ApiError({ message, status: response.status, code, requestId });
}

export interface ApiRequestOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  timeoutMs?: number;
  skipAuth?: boolean;
  retryOnUnauthorized?: boolean;
}

function isAuthBypassPath(path: string): boolean {
  return (
    path.startsWith('/auth/login') ||
    path.startsWith('/auth/register') ||
    path.startsWith('/auth/refresh') ||
    path.startsWith('/auth/forgot-password') ||
    path.startsWith('/auth/reset-password')
  );
}

async function performFetch(
  path: string,
  options: ApiRequestOptions = {},
): Promise<Response> {
  const {
    body,
    timeoutMs = 30_000,
    skipAuth = false,
    retryOnUnauthorized = true,
    headers: customHeaders,
    signal: callerSignal,
    ...rest
  } = options;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  const onCallerAbort = () => controller.abort();
  if (callerSignal) {
    if (callerSignal.aborted) {
      controller.abort();
    } else {
      callerSignal.addEventListener('abort', onCallerAbort, { once: true });
    }
  }

  const buildHeaders = (token: string | null): Headers => {
    const headers = new Headers(customHeaders);
    if (!headers.has('Accept')) {
      headers.set('Accept', 'application/json');
    }
    if (!headers.has('X-Request-ID')) {
      headers.set('X-Request-ID', createRequestId());
    }
    const isJsonBody =
      body !== undefined &&
      !(body instanceof FormData) &&
      typeof body !== 'string';
    if (isJsonBody && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    if (!skipAuth && token && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${token}`);
    }
    return headers;
  };

  const serializedBody =
    body === undefined
      ? undefined
      : typeof body === 'string' || body instanceof FormData
        ? body
        : JSON.stringify(body);

  try {
    const url = buildApiUrl(path);
    const token = authBridge.getAccessToken();
    let response = await fetch(url, {
      ...rest,
      headers: buildHeaders(token),
      body: serializedBody,
      signal: controller.signal,
    });

    if (
      response.status === 401 &&
      !skipAuth &&
      retryOnUnauthorized &&
      !isAuthBypassPath(path)
    ) {
      const nextToken = await refreshTokenSingleFlight();
      if (nextToken) {
        response = await fetch(url, {
          ...rest,
          headers: buildHeaders(nextToken),
          body: serializedBody,
          signal: controller.signal,
        });
      } else {
        authBridge.onUnauthorized();
      }
    }

    if (!response.ok) {
      const apiError = await parseApiError(response);
      if (response.status === 401 && !skipAuth && !isAuthBypassPath(path)) {
        authBridge.onUnauthorized();
      }
      throw apiError;
    }

    return response;
  } catch (error) {
    if (error instanceof ApiError) {
      throw error;
    }
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new ApiError({
        message: callerSignal?.aborted ? 'Request cancelled' : 'Request timed out',
        status: 408,
        code: callerSignal?.aborted ? 'REQUEST_CANCELLED' : 'REQUEST_TIMEOUT',
      });
    }
    throw new ApiError({
      message: error instanceof Error ? error.message : 'Network request failed',
      status: 0,
      code: 'NETWORK_ERROR',
    });
  } finally {
    clearTimeout(timeoutId);
    if (callerSignal) {
      callerSignal.removeEventListener('abort', onCallerAbort);
    }
  }
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<T> {
  const response = await performFetch(path, options);
  if (response.status === 204) {
    return undefined as T;
  }
  const text = await response.text();
  if (!text) {
    return undefined as T;
  }
  return JSON.parse(text) as T;
}

export async function apiStreamRequest(
  path: string,
  options: ApiRequestOptions = {},
): Promise<Response> {
  const headers = new Headers(options.headers);
  if (!headers.has('Accept')) {
    headers.set('Accept', 'text/event-stream');
  }
  return performFetch(path, {
    timeoutMs: 120_000,
    ...options,
    headers,
  });
}
