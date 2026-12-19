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

export interface ApiErrorInit {
  status: number;
  message: string;
  code?: string;
  errors?: Record<string, string[]>;
  requestId?: string;
  body?: unknown;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly errors: Record<string, string[]>;
  readonly requestId?: string;
  readonly body?: unknown;

  constructor(init: ApiErrorInit) {
    super(init.message);
    this.name = 'ApiError';
    this.status = init.status;
    this.code = init.code ?? defaultCodeForStatus(init.status);
    this.errors = init.errors ?? {};
    this.requestId = init.requestId;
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

export function parseApiError(status: number, body: unknown, headerRequestId?: string): ApiError {
  let message = defaultMessageForStatus(status);
  let code = defaultCodeForStatus(status);
  let errors: Record<string, string[]> = {};
  let requestId = headerRequestId;

  if (typeof body === 'string' && body.trim()) {
    message = body.trim();
  } else if (body && typeof body === 'object') {
    const envelope = body as Partial<ApiErrorEnvelope> & {
      error?: { code?: string; message?: string; details?: Record<string, string[]> };
      errors?: Record<string, string[]>;
      message?: string;
      code?: string;
      meta?: { request_id?: string };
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
  }

  return new ApiError({ status, code, message, errors, requestId, body });
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.displayMessage();
  if (error instanceof Error) return error.message;
  return 'Terjadi kesalahan yang tidak diketahui.';
}
