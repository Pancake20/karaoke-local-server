import type { RoomState } from '../shared/types';
import { normalizeRoomState } from '../shared/roomState';
import { isValidVideoId, normalizeServerUrl } from '../shared/validation';

export type BackendErrorKind = 'network' | 'timeout' | 'http' | 'parse' | 'validation' | 'auth';

export class BackendError extends Error {
  readonly kind: BackendErrorKind;
  readonly status: number | null;
  readonly code: string | null;

  constructor(kind: BackendErrorKind, message: string, status: number | null = null, code: string | null = null) {
    super(message);
    this.name = 'BackendError';
    this.kind = kind;
    this.status = status;
    this.code = code;
  }
}

export interface PairResponse {
  deviceToken: string;
  roomId: string;
  roomName: string;
  siteName: string;
}

export interface BroadcastingAuthResponse {
  auth: string;
}

export interface RealtimeConfig {
  key: string;
  wsUrl: string;
}

export interface PlaybackStateReport {
  status: string;
  positionSeconds: number;
  videoId?: string;
}

export interface PlaybackCommandRequest {
  action: 'play' | 'pause' | 'skip' | 'volume';
  volume?: number;
  positionSeconds?: number;
  videoId?: string;
}

export interface PlaybackSourceResponse {
  provider: string;
  /** URL absolut stream MP4 lokal (relatif terhadap origin Local Server). */
  streamUrl: string;
  mimeType: string;
  expiresAt: string | null;
}

export interface BackendClientOptions {
  baseUrl: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  sourceTimeoutMs?: number;
}

/** Batas waktu resolve sumber (sidecar + unduh + mux) — di bawah timeout nginx 240 dtk. */
export const DEFAULT_SOURCE_TIMEOUT_MS = 200_000;

/** Batas ukuran byte logo yang diterima Room Client (unggahan server maks 1 MB). */
export const MAX_BRANDING_LOGO_BYTES = 1_500_000;

const BRANDING_LOGO_PATH = '/api/local/branding/logo';
const BRANDING_LOGO_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

export interface BrandingLogoImage {
  mimeType: string;
  dataUrl: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function extractErrorMessage(body: unknown): string | null {
  if (!isRecord(body)) return null;
  if (typeof body.message === 'string' && body.message.trim()) return body.message.trim();
  if (isRecord(body.error) && typeof body.error.message === 'string' && body.error.message.trim()) {
    return body.error.message.trim();
  }
  if (isRecord(body.errors)) {
    for (const value of Object.values(body.errors)) {
      if (Array.isArray(value) && typeof value[0] === 'string') return value[0];
      if (typeof value === 'string') return value;
    }
  }
  return null;
}

function extractErrorCode(body: unknown): string | null {
  if (!isRecord(body)) return null;
  if (typeof body.code === 'string') return body.code;
  if (isRecord(body.error) && typeof body.error.code === 'string') return body.error.code;
  return null;
}

export class BackendClient {
  readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly sourceTimeoutMs: number;

  constructor(options: BackendClientOptions) {
    const normalized = normalizeServerUrl(options.baseUrl);
    if (!normalized.ok) throw new BackendError('validation', normalized.message);
    this.baseUrl = normalized.value;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 10_000;
    this.sourceTimeoutMs = options.sourceTimeoutMs ?? DEFAULT_SOURCE_TIMEOUT_MS;
  }

  private async request(
    pathName: string,
    init: RequestInit,
    timeoutMs = this.timeoutMs,
  ): Promise<{ status: number; body: unknown; text: string }> {
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}${pathName}`, {
        ...init,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const isTimeout =
        error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
      if (isTimeout) {
        throw new BackendError('timeout', 'Local Server tidak merespons tepat waktu.');
      }
      const message = error instanceof Error ? error.message : 'unknown';
      throw new BackendError('network', `Tidak dapat terhubung ke Local Server (${message}).`);
    }
    const text = await response.text();
    let body: unknown = null;
    if (text) {
      try {
        body = JSON.parse(text);
      } catch {
        body = null;
      }
    }
    return { status: response.status, body, text };
  }

  async pair(pairingCode: string): Promise<PairResponse> {
    const { status, body } = await this.request('/api/local/devices/pair', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ pairing_code: pairingCode, device_type: 'room_client' }),
    });
    if (status < 200 || status >= 300) {
      const message = extractErrorMessage(body);
      const code = extractErrorCode(body);
      if (status === 422) {
        throw new BackendError(
          'http',
          message ?? 'Kode pairing tidak valid atau sudah kedaluwarsa.',
          status,
          code,
        );
      }
      if (status === 429) {
        throw new BackendError(
          'http',
          'Terlalu banyak percobaan pairing. Coba lagi sebentar lagi.',
          status,
          code,
        );
      }
      throw new BackendError('http', message ?? `Local Server menolak pairing (HTTP ${status}).`, status, code);
    }
    if (!isRecord(body)) {
      throw new BackendError('parse', 'Respons pairing dari Local Server tidak valid.');
    }
    const token = body.device_token;
    const roomId = body.room_id;
    if (typeof token !== 'string' || token.length < 8 || typeof roomId !== 'string' || !roomId) {
      throw new BackendError('parse', 'Respons pairing tidak memuat device_token atau room_id.');
    }
    return {
      deviceToken: token,
      roomId,
      roomName: typeof body.room_name === 'string' ? body.room_name : '',
      siteName: typeof body.site_name === 'string' ? body.site_name : '',
    };
  }

  async getRoomState(deviceToken: string): Promise<RoomState> {
    const { status, body } = await this.request('/api/local/room/state', {
      method: 'GET',
      headers: { Authorization: `Bearer ${deviceToken}`, Accept: 'application/json' },
    });
    if (status === 401 || status === 403) {
      throw new BackendError('auth', 'Token perangkat ditolak Local Server.', status, extractErrorCode(body));
    }
    if (status < 200 || status >= 300) {
      throw new BackendError(
        'http',
        extractErrorMessage(body) ?? `Gagal mengambil state ruangan (HTTP ${status}).`,
        status,
        extractErrorCode(body),
      );
    }
    const state = normalizeRoomState(body);
    if (!state) {
      throw new BackendError('parse', 'State ruangan dari Local Server tidak valid.');
    }
    return state;
  }

  /**
   * Mengambil byte logo branding site dari endpoint publik, memakai path+query
   * `logo_url` pada `baseUrl` terpasang. Mengembalikan `null` (tanpa throw) untuk
   * URL tidak valid, non-gambar, terlalu besar, HTTP gagal, timeout, atau error jaringan.
   */
  async fetchBrandingLogo(logoUrl: string): Promise<BrandingLogoImage | null> {
    const trimmed = typeof logoUrl === 'string' ? logoUrl.trim() : '';
    if (!trimmed) return null;
    let parsed: URL;
    try {
      parsed = new URL(trimmed, `${this.baseUrl}/`);
    } catch {
      return null;
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (parsed.pathname !== BRANDING_LOGO_PATH) return null;
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}${parsed.pathname}${parsed.search}`, {
        method: 'GET',
        headers: { Accept: 'image/png, image/jpeg, image/webp' },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch {
      return null;
    }
    if (response.status < 200 || response.status >= 300) return null;
    const mimeType = (response.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
    if (!BRANDING_LOGO_MIME_TYPES.has(mimeType)) return null;
    const contentLength = response.headers.get('content-length');
    if (contentLength !== null) {
      const declared = Number(contentLength);
      if (Number.isFinite(declared) && declared > MAX_BRANDING_LOGO_BYTES) return null;
    }
    let buffer: ArrayBuffer;
    try {
      buffer = await response.arrayBuffer();
    } catch {
      return null;
    }
    if (buffer.byteLength === 0 || buffer.byteLength > MAX_BRANDING_LOGO_BYTES) return null;
    const base64 = Buffer.from(buffer).toString('base64');
    return { mimeType, dataUrl: `data:${mimeType};base64,${base64}` };
  }

  async broadcastingAuth(
    deviceToken: string,
    socketId: string,
    channelName: string,
  ): Promise<BroadcastingAuthResponse> {
    const form = new URLSearchParams({ socket_id: socketId, channel_name: channelName });
    const { status, body } = await this.request('/broadcasting/auth', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${deviceToken}`,
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form.toString(),
    });
    if (status === 401 || status === 403) {
      throw new BackendError('auth', 'Otorisasi channel realtime ditolak.', status, extractErrorCode(body));
    }
    if (status < 200 || status >= 300) {
      throw new BackendError('http', `Otorisasi realtime gagal (HTTP ${status}).`, status, extractErrorCode(body));
    }
    if (!isRecord(body) || typeof body.auth !== 'string' || !body.auth) {
      throw new BackendError('parse', 'Respons otorisasi realtime tidak valid.');
    }
    return { auth: body.auth };
  }

  async fetchRealtimeConfig(deviceToken: string): Promise<RealtimeConfig | null> {
    let result: { status: number; body: unknown };
    try {
      result = await this.request(
        '/api/local/realtime/config',
        {
          method: 'GET',
          headers: { Authorization: `Bearer ${deviceToken}`, Accept: 'application/json' },
        },
        5_000,
      );
    } catch {
      return null;
    }
    if (result.status < 200 || result.status >= 300) return null;
    return parseRealtimeConfig(result.body, this.baseUrl);
  }

  /**
   * Meminta Local Server menyiapkan sumber MP4 lokal untuk video tertentu.
   * Respons `stream_url` relatif di-resolve terhadap origin `baseUrl`.
   */
  async fetchPlaybackSource(deviceToken: string, videoId: string): Promise<PlaybackSourceResponse> {
    if (!isValidVideoId(videoId)) {
      throw new BackendError('validation', 'Video ID tidak valid.');
    }
    const { status, body } = await this.request(
      `/api/local/room/playback/source/${encodeURIComponent(videoId)}`,
      {
        method: 'GET',
        headers: { Authorization: `Bearer ${deviceToken}`, Accept: 'application/json' },
      },
      this.sourceTimeoutMs,
    );
    if (status === 401 || status === 403) {
      throw new BackendError(
        'auth',
        extractErrorMessage(body) ?? 'Token perangkat ditolak Local Server.',
        status,
        extractErrorCode(body),
      );
    }
    if (status < 200 || status >= 300) {
      throw new BackendError(
        'http',
        extractErrorMessage(body) ?? `Gagal menyiapkan sumber video (HTTP ${status}).`,
        status,
        extractErrorCode(body),
      );
    }
    if (!isRecord(body) || typeof body.stream_url !== 'string' || !body.stream_url.trim()) {
      throw new BackendError('parse', 'Respons sumber video dari Local Server tidak valid.');
    }
    if (typeof body.mime_type !== 'string' || !body.mime_type.trim()) {
      throw new BackendError('parse', 'Respons sumber video tidak memuat mime_type.');
    }
    let resolved: URL;
    try {
      resolved = new URL(body.stream_url.trim(), `${this.baseUrl}/`);
    } catch {
      throw new BackendError('parse', 'URL sumber video tidak valid.');
    }
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') {
      throw new BackendError('parse', 'URL sumber video tidak valid.');
    }
    const origin = new URL(this.baseUrl).origin;
    if (resolved.origin !== origin) {
      throw new BackendError('parse', 'URL sumber video berasal dari origin yang tidak dikenal.');
    }
    const expiresAt =
      typeof body.expires_at === 'string' && body.expires_at.trim() ? body.expires_at.trim() : null;
    return {
      provider: typeof body.provider === 'string' ? body.provider : 'youtubejs',
      streamUrl: resolved.toString(),
      mimeType: body.mime_type.trim(),
      expiresAt,
    };
  }

  async sendPlaybackCommand(
    deviceToken: string,
    command: PlaybackCommandRequest,
  ): Promise<void> {
    const body: Record<string, unknown> = { action: command.action };
    if (command.volume !== undefined) {
      body.volume = Math.min(100, Math.max(0, Math.round(command.volume)));
    }
    if (command.positionSeconds !== undefined) {
      body.position_seconds = Math.max(0, Math.floor(command.positionSeconds));
    }
    if (command.videoId) body.video_id = command.videoId;
    const { status, body: responseBody } = await this.request('/api/local/room/playback', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${deviceToken}`,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    if (status < 200 || status >= 300) {
      throw new BackendError(
        'http',
        extractErrorMessage(responseBody) ?? `Perintah playback ditolak (HTTP ${status}).`,
        status,
        extractErrorCode(responseBody),
      );
    }
  }

  async reportPlaybackState(deviceToken: string, report: PlaybackStateReport): Promise<void> {
    const body: Record<string, unknown> = {
      status: report.status,
      position_seconds: report.positionSeconds,
    };
    if (report.videoId) body.video_id = report.videoId;
    const { status } = await this.request('/api/local/room/playback/state', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${deviceToken}`,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    if (status < 200 || status >= 300) {
      throw new BackendError('http', `Gagal mengirim heartbeat playback (HTTP ${status}).`, status);
    }
  }
}

export function deriveRealtimeWsUrl(serverUrl: string, port = 8083): string {
  const parsed = new URL(serverUrl);
  const scheme = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${scheme}//${parsed.hostname}:${port}`;
}

export function parseRealtimeConfig(raw: unknown, serverUrl: string): RealtimeConfig | null {
  if (!isRecord(raw)) return null;
  const nested = isRecord(raw.data) ? raw.data : raw;
  const keyCandidate =
    nested.key ??
    nested.app_key ??
    nested.appKey ??
    nested.reverb_key ??
    nested.reverbKey ??
    nested.reverb_app_key ??
    nested.reverbAppKey;
  if (typeof keyCandidate !== 'string' || !keyCandidate.trim()) return null;
  const key = keyCandidate.trim();

  const urlCandidate =
    nested.ws_url ??
    nested.wsUrl ??
    nested.url ??
    nested.reverb_url ??
    nested.reverbUrl ??
    nested.reverb_ws_url ??
    nested.reverbWsUrl;
  let wsUrl: string | null = null;
  if (typeof urlCandidate === 'string' && urlCandidate.trim()) {
    const trimmed = urlCandidate.trim().replace(/\/+$/, '');
    if (/^wss?:\/\//i.test(trimmed)) {
      wsUrl = trimmed;
    } else if (/^https?:\/\//i.test(trimmed)) {
      wsUrl = trimmed.replace(/^http/i, 'ws');
    }
  }
  if (!wsUrl) {
    const portCandidate =
      nested.port ?? nested.ws_port ?? nested.wsPort ?? nested.reverb_port ?? nested.reverbPort;
    const port =
      typeof portCandidate === 'number' && Number.isFinite(portCandidate)
        ? portCandidate
        : typeof portCandidate === 'string' && /^\d+$/.test(portCandidate)
          ? Number(portCandidate)
          : 8083;
    const hostCandidate =
      nested.host ?? nested.ws_host ?? nested.wsHost ?? nested.reverb_host ?? nested.reverbHost;
    if (typeof hostCandidate === 'string' && hostCandidate.trim()) {
      const scheme = serverUrl.startsWith('https:') ? 'wss' : 'ws';
      wsUrl = `${scheme}://${hostCandidate.trim()}:${port}`;
    } else {
      wsUrl = deriveRealtimeWsUrl(serverUrl, port);
    }
  }
  return { key, wsUrl };
}

export function describeBackendError(error: unknown): string {
  if (error instanceof BackendError) return error.message;
  if (error instanceof Error) return error.message;
  return 'Terjadi kesalahan tidak dikenal.';
}
