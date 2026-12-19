import { ApiError, parseApiError } from './errors';

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export type QueryValue = string | number | boolean | undefined | null;

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface HttpClientOptions {
  baseUrl?: string;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
  defaultHeaders?: Record<string, string>;
}

export interface RequestOptions {
  method?: HttpMethod;
  path: string;
  query?: Record<string, QueryValue>;
  body?: unknown;
  form?: Record<string, string>;
  token?: string | null;
  headers?: Record<string, string>;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface HttpResponse<T> {
  data: T;
  status: number;
  requestId: string;
  serverTime: string | null;
  headers: Headers;
}

const DEFAULT_TIMEOUT_MS = 15000;

export function createRequestId(): string {
  const cryptoApi = globalThis.crypto;
  if (cryptoApi && typeof cryptoApi.randomUUID === 'function') {
    return cryptoApi.randomUUID();
  }
  return `req-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function buildQueryString(query?: Record<string, QueryValue>): string {
  if (!query) return '';
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue;
    params.append(key, String(value));
  }
  const encoded = params.toString();
  return encoded ? `?${encoded}` : '';
}

export function joinUrl(baseUrl: string, path: string): string {
  const base = (baseUrl ?? '').replace(/\/+$/, '');
  const suffix = path.startsWith('/') ? path : `/${path}`;
  if (!base) return suffix;
  return `${base}${suffix}`;
}

export class HttpClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: FetchLike;
  private readonly timeoutMs: number;
  private readonly defaultHeaders: Record<string, string>;

  constructor(options: HttpClientOptions = {}) {
    this.baseUrl = options.baseUrl ?? '';
    this.fetchImpl = options.fetchImpl ?? ((input, init) => globalThis.fetch(input, init));
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.defaultHeaders = options.defaultHeaders ?? {};
  }

  getBaseUrl(): string {
    return this.baseUrl;
  }

  buildUrl(path: string, query?: Record<string, QueryValue>): string {
    return `${joinUrl(this.baseUrl, path)}${buildQueryString(query)}`;
  }

  async request<T>(options: RequestOptions): Promise<T> {
    const response = await this.requestWithMeta<T>(options);
    return response.data;
  }

  async requestWithMeta<T>(options: RequestOptions): Promise<HttpResponse<T>> {
    const method = options.method ?? 'GET';
    const url = this.buildUrl(options.path, options.query);
    const requestId = createRequestId();
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'X-Request-Id': requestId,
      ...this.defaultHeaders,
      ...options.headers,
    };

    if (options.token) {
      headers.Authorization = `Bearer ${options.token}`;
    }

    let requestBody: string | FormData | undefined;
    if (options.form) {
      headers['Content-Type'] = 'application/x-www-form-urlencoded';
      requestBody = new URLSearchParams(options.form).toString();
    } else if (typeof FormData !== 'undefined' && options.body instanceof FormData) {
      // fetch sets the multipart boundary itself; setting Content-Type here breaks uploads.
      requestBody = options.body;
    } else if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      requestBody = JSON.stringify(options.body);
    }

    const controller = new AbortController();
    let timedOut = false;
    const timeoutMs = options.timeoutMs ?? this.timeoutMs;
    const timer =
      timeoutMs > 0
        ? setTimeout(() => {
            timedOut = true;
            controller.abort();
          }, timeoutMs)
        : null;

    const externalSignal = options.signal;
    const onExternalAbort = () => controller.abort();
    if (externalSignal) {
      if (externalSignal.aborted) controller.abort();
      else externalSignal.addEventListener('abort', onExternalAbort);
    }

    try {
      const response = await this.fetchImpl(url, {
        method,
        headers,
        body: requestBody,
        signal: controller.signal,
      });

      const headerRequestId = response.headers?.get('X-Request-Id') ?? requestId;
      const serverTime = response.headers?.get('X-Server-Time') ?? null;
      const text = await response.text();
      let parsed: unknown = null;
      if (text.length > 0) {
        try {
          parsed = JSON.parse(text);
        } catch {
          if (response.ok) {
            throw new ApiError({
              status: response.status,
              code: 'invalid_response',
              message: 'Respons server tidak dapat dibaca.',
              requestId: headerRequestId,
              body: text,
            });
          }
          parsed = text;
        }
      }

      if (!response.ok) {
        throw parseApiError(response.status, parsed, headerRequestId, response.headers);
      }

      return {
        data: parsed as T,
        status: response.status,
        requestId: headerRequestId,
        serverTime,
        headers: response.headers,
      };
    } catch (error) {
      if (error instanceof ApiError) throw error;
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw new ApiError({
          status: 0,
          code: timedOut ? 'request_timeout' : 'request_aborted',
          message: timedOut ? 'Permintaan melebihi batas waktu.' : 'Permintaan dibatalkan.',
          requestId,
        });
      }
      if (error instanceof Error && error.name === 'AbortError') {
        throw new ApiError({
          status: 0,
          code: timedOut ? 'request_timeout' : 'request_aborted',
          message: timedOut ? 'Permintaan melebihi batas waktu.' : 'Permintaan dibatalkan.',
          requestId,
        });
      }
      throw new ApiError({
        status: 0,
        code: 'network_error',
        message: 'Tidak dapat terhubung ke server.',
        requestId,
        body: error instanceof Error ? error.message : undefined,
      });
    } finally {
      if (timer) clearTimeout(timer);
      if (externalSignal) externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}
