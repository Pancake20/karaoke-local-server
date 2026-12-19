import type { PairingInput, RendererReadyReport } from './ipc';

const VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;
const PAIRING_CODE_PATTERN = /^\d{6}$/;

export type ValidationResult<T> = { ok: true; value: T } | { ok: false; message: string };

export function normalizeServerUrl(input: unknown): ValidationResult<string> {
  if (typeof input !== 'string') {
    return { ok: false, message: 'URL Local Server tidak valid.' };
  }
  let raw = input.trim();
  if (!raw) {
    return { ok: false, message: 'URL Local Server wajib diisi.' };
  }
  if (raw.length > 512) {
    return { ok: false, message: 'URL Local Server terlalu panjang.' };
  }
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(raw)) {
    raw = `http://${raw}`;
  }
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return { ok: false, message: 'Format URL Local Server tidak valid.' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, message: 'URL Local Server harus memakai http:// atau https://.' };
  }
  if (!parsed.hostname) {
    return { ok: false, message: 'Host Local Server tidak ditemukan.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, message: 'URL Local Server tidak boleh memuat kredensial.' };
  }
  const pathname = parsed.pathname.replace(/\/+$/, '');
  return { ok: true, value: `${parsed.protocol}//${parsed.host}${pathname}` };
}

export function normalizePairingCode(input: unknown): ValidationResult<string> {
  if (typeof input !== 'string') {
    return { ok: false, message: 'Kode pairing harus berupa 6 digit angka.' };
  }
  const code = input.replace(/\s+/g, '');
  if (!PAIRING_CODE_PATTERN.test(code)) {
    return { ok: false, message: 'Kode pairing harus 6 digit angka.' };
  }
  return { ok: true, value: code };
}

export function validatePairingSubmit(input: unknown): ValidationResult<PairingInput> {
  if (!input || typeof input !== 'object') {
    return { ok: false, message: 'Data pairing tidak valid.' };
  }
  const record = input as Record<string, unknown>;
  const url = normalizeServerUrl(record.serverUrl);
  if (!url.ok) return url;
  const code = normalizePairingCode(record.pairingCode);
  if (!code.ok) return code;
  return { ok: true, value: { serverUrl: url.value, pairingCode: code.value } };
}

export function isValidVideoId(value: unknown): value is string {
  return typeof value === 'string' && VIDEO_ID_PATTERN.test(value);
}

export function sanitizePairingCodeInput(raw: string): string {
  return raw.replace(/\D+/g, '').slice(0, 6);
}

export function validateRendererReady(input: unknown): ValidationResult<RendererReadyReport> {
  if (!input || typeof input !== 'object') {
    return { ok: false, message: 'Laporan renderer tidak valid.' };
  }
  const mode = (input as Record<string, unknown>).mode;
  if (mode !== 'pairing' && mode !== 'room') {
    return { ok: false, message: 'Mode renderer tidak dikenal.' };
  }
  return { ok: true, value: { mode } };
}
