import type { ApiErrorEnvelope } from '@karaoke/shared';

const STATUS_CODES: Record<number, string> = {
  400: 'bad_request',
  401: 'unauthenticated',
  403: 'forbidden',
  404: 'not_found',
  405: 'method_not_allowed',
  409: 'conflict',
  422: 'validation_error',
  429: 'too_many_requests',
  500: 'server_error',
  502: 'bad_gateway',
  503: 'service_unavailable',
};

const STATUS_MESSAGES: Record<number, string> = {
  0: 'Tidak dapat terhubung ke server.',
  400: 'Permintaan tidak valid.',
  401: 'Sesi tidak valid atau telah berakhir. Silakan masuk kembali.',
  403: 'Akses ditolak.',
  404: 'Data tidak ditemukan.',
  405: 'Metode tidak diizinkan.',
  409: 'Operasi ditolak karena konflik data.',
  422: 'Data yang dikirim tidak valid.',
  429: 'Terlalu banyak permintaan. Coba lagi sebentar.',
  500: 'Terjadi kesalahan pada server.',
  502: 'Layanan upstream gagal merespons.',
  503: 'Layanan sedang tidak tersedia.',
};

export function defaultCodeForStatus(status: number): string {
  return STATUS_CODES[status] ?? 'request_failed';
}

export function defaultMessageForStatus(status: number): string {
  return STATUS_MESSAGES[status] ?? `Permintaan gagal (HTTP ${status}).`;
}

function normalizeErrors(value: unknown): Record<string, string[]> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const result: Record<string, string[]> = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (Array.isArray(raw)) {
      result[key] = raw.map((item) => String(item));
    } else if (typeof raw === 'string') {
      result[key] = [raw];
    } else if (raw !== null && raw !== undefined) {
      result[key] = [String(raw)];
    }
  }
  return result;
}

export const DEFAULT_RETRY_AFTER_SECONDS = 30;

export type ResponseHeadersLike = Headers | Record<string, string | string[] | null | undefined>;

function readHeader(headers: ResponseHeadersLike | null | undefined, name: string): string | null {
  if (!headers) return null;
  if (typeof (headers as Headers).get === 'function') {
    const value = (headers as Headers).get(name);
    return value === null || value === undefined ? null : String(value);
  }
  const lower = name.toLowerCase();
  for (const [key, value] of Object.entries(headers as Record<string, unknown>)) {
    if (key.toLowerCase() !== lower) continue;
    if (Array.isArray(value)) return value.length > 0 ? String(value[0]) : null;
    if (value === null || value === undefined) return null;
    return String(value);
  }
  return null;
}

function parseRetryAfterSeconds(value: unknown): number | null {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0) return null;
    return Math.max(1, Math.ceil(value));
  }
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (trimmed === '') return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return Math.max(1, Math.ceil(parsed));
}

export interface ApiErrorInit {
  status: number;
  message: string;
  code?: string;
  errors?: Record<string, string[]>;
  requestId?: string;
  retryAfter?: number;
  body?: unknown;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly errors: Record<string, string[]>;
  readonly requestId?: string;
  readonly retryAfter?: number;
  readonly body?: unknown;

  constructor(init: ApiErrorInit) {
    super(init.message);
    this.name = 'ApiError';
    this.status = init.status;
    this.code = init.code ?? defaultCodeForStatus(init.status);
    this.errors = init.errors ?? {};
    this.requestId = init.requestId;
    this.retryAfter = init.retryAfter;
    this.body = init.body;
    Object.setPrototypeOf(this, ApiError.prototype);
  }

  get isUnauthenticated(): boolean {
    return this.status === 401;
  }

  get isForbidden(): boolean {
    return this.status === 403;
  }

  get isNotFound(): boolean {
    return this.status === 404;
  }

  get isNetworkError(): boolean {
    return this.status === 0;
  }

  /** First field error message, if any. */
  firstFieldError(): string | null {
    for (const messages of Object.values(this.errors)) {
      if (messages.length > 0) return messages[0];
    }
    return null;
  }

  /** Best single message to show in a toast/alert. */
  displayMessage(): string {
    const fieldError = this.firstFieldError();
    if (fieldError && (this.code === 'validation_error' || this.code === 'operation_rejected')) {
      return `${this.message} (${fieldError})`;
    }
    return this.message;
  }
}

export function parseApiError(
  status: number,
  body: unknown,
  headerRequestIdOrHeaders?: string | ResponseHeadersLike | null,
  maybeHeaders?: ResponseHeadersLike | null,
): ApiError {
  let message = defaultMessageForStatus(status);
  let code = defaultCodeForStatus(status);
  let errors: Record<string, string[]> = {};
  let headerRequestId: string | undefined;
  let headers: ResponseHeadersLike | undefined;

  if (typeof headerRequestIdOrHeaders === 'string') {
    headerRequestId = headerRequestIdOrHeaders;
    headers = maybeHeaders ?? undefined;
  } else if (headerRequestIdOrHeaders && typeof headerRequestIdOrHeaders === 'object') {
    headers = headerRequestIdOrHeaders;
  }

  let requestId =
    headerRequestId ??
    readHeader(headers, 'X-Request-Id') ??
    undefined;
  let retryAfter = parseRetryAfterSeconds(readHeader(headers, 'Retry-After'));
  const bodyRetryAfter: unknown[] = [];

  if (typeof body === 'string' && body.trim()) {
    message = body.trim();
  } else if (body && typeof body === 'object') {
    const envelope = body as Partial<ApiErrorEnvelope> & {
      error?: {
        code?: string;
        message?: string;
        details?: Record<string, string[]>;
        retry_after?: unknown;
      };
      errors?: Record<string, string[]>;
      message?: string;
      code?: string;
      retry_after?: unknown;
      meta?: { request_id?: string; retry_after?: unknown };
    };
    if (typeof envelope.message === 'string' && envelope.message.trim()) {
      message = envelope.message;
    } else if (typeof envelope.error?.message === 'string' && envelope.error.message.trim()) {
      message = envelope.error.message;
    }
    if (typeof envelope.code === 'string' && envelope.code.trim()) {
      code = envelope.code;
    } else if (typeof envelope.error?.code === 'string' && envelope.error.code.trim()) {
      code = envelope.error.code;
    }
    errors = normalizeErrors(envelope.errors ?? envelope.error?.details);
    if (typeof envelope.meta?.request_id === 'string') {
      requestId = envelope.meta.request_id;
    }
    bodyRetryAfter.push(
      envelope.retry_after,
      envelope.error?.retry_after,
      envelope.meta?.retry_after,
      (envelope.errors as Record<string, unknown> | undefined)?.retry_after,
    );
  }

  if (retryAfter === null) {
    for (const candidate of bodyRetryAfter) {
      const parsed = parseRetryAfterSeconds(candidate);
      if (parsed !== null) {
        retryAfter = parsed;
        break;
      }
    }
  }

  if (retryAfter === null && status === 429) {
    retryAfter = DEFAULT_RETRY_AFTER_SECONDS;
  }

  return new ApiError({
    status,
    code,
    message,
    errors,
    requestId,
    retryAfter: retryAfter ?? undefined,
    body,
  });
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.displayMessage();
  if (error instanceof Error) return error.message;
  return 'Terjadi kesalahan yang tidak diketahui.';
}
