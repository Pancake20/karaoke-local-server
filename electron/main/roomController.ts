import type { ConnectionStatus, RealtimeStatus, RoomSnapshot } from '../shared/ipc';
import type { RoomState, SessionWarning, StoredDevice } from '../shared/types';
import { playbackAgeSeconds, playbackAwaitingConfirmation } from '../shared/playback';
import { normalizeRoomState, normalizeSessionWarning } from '../shared/roomState';
import { BackendClient, BackendError, deriveRealtimeWsUrl, describeBackendError, type RealtimeConfig } from './backendClient';
import { brandingLogoVersion, type BrandingLogoProvider } from './brandingLogo';
import { RealtimeClient } from './realtimeClient';

type TimerHandle = ReturnType<typeof setTimeout>;

export interface RealtimeLike {
  start(): void;
  stop(): void;
  getStatus(): RealtimeStatus;
}

export interface RealtimeHooks {
  channelName: string;
  authorize: (socketId: string, channelName: string) => Promise<string>;
  onEvent: (event: string, data: unknown) => void;
  onStatus: (status: RealtimeStatus) => void;
  onRejected: (code: number) => void;
  onConnected: () => void;
}

export interface PlayerPlaybackReport {
  videoId: string;
  status: 'playing' | 'paused';
  positionSeconds: number;
}

export interface RoomControllerOptions {
  client: BackendClient;
  device: StoredDevice;
  onSnapshot: (snapshot: RoomSnapshot) => void;
  onConnection: (status: ConnectionStatus, error: string | null) => void;
  onRealtime: (status: RealtimeStatus) => void;
  onWarning: (warning: SessionWarning) => void;
  pollIntervalMs?: number;
  retryBaseMs?: number;
  retryMaxMs?: number;
  authRetryMs?: number;
  heartbeatIntervalMs?: number;
  getPlayerReport?: () => PlayerPlaybackReport | null;
  onLog?: (message: string) => void;
  now?: () => number;
  setTimeoutFn?: (fn: () => void, ms: number) => TimerHandle;
  clearTimeoutFn?: (handle: TimerHandle) => void;
  resolveRealtimeConfig?: () => Promise<RealtimeConfig | null>;
  createRealtime?: (config: RealtimeConfig, hooks: RealtimeHooks) => RealtimeLike;
  brandingLogo?: BrandingLogoProvider;
}

export interface HeartbeatReport {
  status: string;
  positionSeconds: number;
  videoId?: string;
}

export const DEFAULT_HEARTBEAT_INTERVAL_MS = 10_000;

/**
 * KARAOKE_HEARTBEAT_SECONDS: tidak diisi/kosong → default 10 dtk; `0` atau
 * nilai tidak valid → nonaktif; nilai positif dibulatkan ke bawah, minimal 10 dtk.
 */
export function parseHeartbeatInterval(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === '') return DEFAULT_HEARTBEAT_INTERVAL_MS;
  const seconds = Number(raw);
  if (!Number.isFinite(seconds) || seconds <= 0) return 0;
  return Math.max(10, Math.floor(seconds)) * 1000;
}

export function computeHeartbeatReport(
  state: RoomState,
  snapshotAtMs: number,
  nowMs: number,
): HeartbeatReport | null {
  const playback = state.playback;
  const item = playback.current_item;
  if (!item || !item.youtube_video_id) return null;
  if (playback.status !== 'playing' && playback.status !== 'paused') return null;
  const base = Math.max(0, Math.floor(playback.position_seconds));
  // Audio belum dikonfirmasi mulai: jangan ekstrapolasi posisi.
  if (playbackAwaitingConfirmation(playback)) {
    return {
      status: 'paused',
      positionSeconds: base,
      videoId: item.youtube_video_id,
    };
  }
  let position = playback.position_seconds;
  if (playback.status === 'playing') {
    // confirmed_at (bila ada) adalah jangkar; updated_at hanya fallback server lama.
    position += playbackAgeSeconds(playback.confirmed_at ?? playback.updated_at, state.server_time);
    position += Math.max(0, (nowMs - snapshotAtMs) / 1000);
  }
  return {
    status: playback.status,
    positionSeconds: Math.max(0, Math.floor(position)),
    videoId: item.youtube_video_id,
  };
}

export function resolveRealtimeConfigFromEnv(
  device: StoredDevice,
  env: NodeJS.ProcessEnv = process.env,
): RealtimeConfig | null {
  const key = env.KARAOKE_REVERB_KEY?.trim();
  if (!key) return null;
  const url = env.KARAOKE_REVERB_URL?.trim();
  return {
    key,
    wsUrl: url || deriveRealtimeWsUrl(device.serverUrl),
  };
}

/** Snapshot dengan `playback.updated_at` lebih tua dari snapshot terakhir ditolak. */
export function isStaleRoomState(incoming: RoomState, previous: RoomState | null): boolean {
  if (!previous) return false;
  const incomingAt = Date.parse(incoming.playback.updated_at ?? '');
  const previousAt = Date.parse(previous.playback.updated_at ?? '');
  if (!Number.isFinite(incomingAt) || !Number.isFinite(previousAt)) return false;
  return incomingAt < previousAt;
}

export class RoomController {
  private readonly opts: RoomControllerOptions;
  private stopped = true;
  private inflight = false;
  private failures = 0;
  private pollTimer: TimerHandle | null = null;
  private realtime: RealtimeLike | null = null;
  private realtimeRestartTimer: TimerHandle | null = null;
  private realtimeRejections = 0;
  private lastState: RoomState | null = null;
  private lastSnapshotAtMs = 0;
  private lastHeartbeatAtMs = 0;
  private logoEmittedVersion: string | null = null;

  constructor(options: RoomControllerOptions) {
    this.opts = options;
  }

  private get now(): () => number {
    return this.opts.now ?? Date.now;
  }

  private get timers() {
    return {
      setTimeoutFn: this.opts.setTimeoutFn ?? setTimeout,
      clearTimeoutFn: this.opts.clearTimeoutFn ?? clearTimeout,
    };
  }

  getLastState(): RoomState | null {
    return this.lastState;
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.failures = 0;
    this.opts.onConnection('connecting', null);
    void this.startRealtime();
    void this.refresh('boot');
  }

  stop(): void {
    this.stopped = true;
    this.clearPollTimer();
    this.clearRealtimeRestartTimer();
    const rt = this.realtime;
    this.realtime = null;
    if (rt) rt.stop();
    this.opts.onRealtime('disabled');
  }

  private clearRealtimeRestartTimer(): void {
    if (this.realtimeRestartTimer) {
      this.timers.clearTimeoutFn(this.realtimeRestartTimer);
      this.realtimeRestartTimer = null;
    }
  }

  private scheduleRealtimeRestart(): void {
    if (this.stopped) return;
    this.clearRealtimeRestartTimer();
    const rt = this.realtime;
    this.realtime = null;
    if (rt) rt.stop();
    this.realtimeRejections += 1;
    const delay = Math.min(30_000, 2_000 * 2 ** Math.min(this.realtimeRejections - 1, 4));
    console.log(`[realtime] konfigurasi ditolak; ambil ulang dalam ${delay} ms`);
    const { setTimeoutFn } = this.timers;
    this.realtimeRestartTimer = setTimeoutFn(() => {
      this.realtimeRestartTimer = null;
      if (!this.stopped) void this.startRealtime();
    }, delay);
  }

  private clearPollTimer(): void {
    const { clearTimeoutFn } = this.timers;
    if (this.pollTimer) clearTimeoutFn(this.pollTimer);
    this.pollTimer = null;
  }

  private scheduleRefresh(delayMs: number): void {
    if (this.stopped) return;
    this.clearPollTimer();
    const { setTimeoutFn } = this.timers;
    this.pollTimer = setTimeoutFn(() => {
      this.pollTimer = null;
      void this.refresh('poll');
    }, Math.max(0, delayMs));
  }

  private async startRealtime(): Promise<void> {
    const device = this.opts.device;
    let config: RealtimeConfig | null = null;
    try {
      if (this.opts.resolveRealtimeConfig) {
        config = await this.opts.resolveRealtimeConfig();
      } else {
        config = resolveRealtimeConfigFromEnv(device);
        if (!config) {
          config = await this.opts.client.fetchRealtimeConfig(device.deviceToken);
        }
      }
    } catch {
      config = null;
    }
    if (this.stopped) return;
    if (!config) {
      this.opts.onRealtime('disabled');
      return;
    }
    const hooks: RealtimeHooks = {
      channelName: `private-room.${device.roomId}`,
      authorize: async (socketId, channel) => {
        const result = await this.opts.client.broadcastingAuth(
          device.deviceToken,
          socketId,
          channel,
        );
        return result.auth;
      },
      onEvent: (event, data) => this.handleRealtimeEvent(event, data),
      onStatus: (status) => this.opts.onRealtime(status),
      onRejected: (code) => {
        if (code === 4001) this.scheduleRealtimeRestart();
      },
      onConnected: () => {
        this.realtimeRejections = 0;
        void this.refresh('realtime');
      },
    };
    const rt = this.opts.createRealtime
      ? this.opts.createRealtime(config, hooks)
      : new RealtimeClient({
          wsUrl: config.wsUrl,
          key: config.key,
          channelName: hooks.channelName,
          authorize: hooks.authorize,
          onEvent: hooks.onEvent,
          onStatus: hooks.onStatus,
          onRejected: hooks.onRejected,
          onConnected: hooks.onConnected,
        });
    this.realtime = rt;
    rt.start();
  }

  private handleRealtimeEvent(event: string, data: unknown): void {
    if (this.stopped) return;
    if (event === 'room.state') {
      const candidate =
        data && typeof data === 'object' && !Array.isArray(data) && 'state' in (data as Record<string, unknown>)
          ? (data as Record<string, unknown>).state
          : data;
      const state = normalizeRoomState(candidate);
      if (state) this.acceptState(state, 'realtime');
      return;
    }
    if (event === 'session.warning') {
      const warning = normalizeSessionWarning(data);
      if (warning) this.opts.onWarning(warning);
    }
  }

  /** Exposed for tests and for wiring a realtime client created externally. */
  handleRealtimeEventForTest(event: string, data: unknown): void {
    this.handleRealtimeEvent(event, data);
  }

  private acceptState(state: RoomState, source: RoomSnapshot['source']): void {
    const timestamp = this.now();
    this.failures = 0;
    this.opts.onConnection('online', null);
    if (isStaleRoomState(state, this.lastState)) return;
    this.lastState = state;
    this.lastSnapshotAtMs = timestamp;
    const logoUrl = state.branding?.logo_url ?? null;
    const version = brandingLogoVersion(logoUrl);
    const logo = this.opts.brandingLogo?.get(logoUrl) ?? null;
    this.logoEmittedVersion = version && logo?.version === version ? version : null;
    const snapshot: RoomSnapshot = { state, receivedAt: timestamp, source };
    if (this.opts.brandingLogo) snapshot.brandingLogo = logo;
    this.opts.onSnapshot(snapshot);
    this.maybeSendHeartbeat(state, timestamp);
    void this.refreshBrandingLogo(logoUrl, source);
  }

  private async refreshBrandingLogo(
    logoUrl: string | null,
    source: RoomSnapshot['source'],
  ): Promise<void> {
    const provider = this.opts.brandingLogo;
    if (!provider) return;
    const version = brandingLogoVersion(logoUrl);
    if (!version) {
      await provider.ensure(null);
      return;
    }
    if (this.logoEmittedVersion === version) return;
    if (provider.get(logoUrl)?.version === version) return;
    const logo = await provider.ensure(logoUrl);
    if (this.stopped || !logo || logo.version !== version) return;
    if (this.logoEmittedVersion === version) return;
    const latest = this.lastState;
    if (!latest) return;
    if (brandingLogoVersion(latest.branding?.logo_url) !== version) return;
    this.logoEmittedVersion = version;
    this.opts.onSnapshot({
      state: latest,
      receivedAt: this.now(),
      source,
      brandingLogo: logo,
    });
  }

  private maybeSendHeartbeat(state: RoomState, snapshotAtMs: number): void {
    const interval = this.opts.heartbeatIntervalMs ?? DEFAULT_HEARTBEAT_INTERVAL_MS;
    if (interval <= 0) return;
    const nowMs = this.now();
    if (nowMs - this.lastHeartbeatAtMs < interval) return;
    const built = this.buildHeartbeatReport(state, snapshotAtMs, nowMs);
    if (!built) return;
    this.lastHeartbeatAtMs = nowMs;
    this.opts.onLog?.(
      `heartbeat kirim status=${built.report.status} pos=${built.report.positionSeconds} video=${built.report.videoId ?? '-'} sumber=${built.source}`,
    );
    void this.opts.client
      .reportPlaybackState(this.opts.device.deviceToken, built.report)
      .catch((error: unknown) => {
        const message = `heartbeat gagal: ${describeBackendError(error)}`;
        console.log(`[heartbeat] ${message}`);
        this.opts.onLog?.(message);
      });
  }

  /**
   * Kirim laporan pemutar segera (audio mulai, seek selesai, pemulihan)
   * tanpa menunggu interval heartbeat; heartbeat berikutnya dihitung ulang.
   */
  reportPlaybackNow(report: PlayerPlaybackReport | null): void {
    if (this.stopped || !report) return;
    const interval = this.opts.heartbeatIntervalMs ?? DEFAULT_HEARTBEAT_INTERVAL_MS;
    if (interval <= 0) return;
    if (!report.videoId || !Number.isFinite(report.positionSeconds)) return;
    const nowMs = this.now();
    this.lastHeartbeatAtMs = nowMs;
    const payload: PlayerPlaybackReport = {
      status: report.status,
      positionSeconds: Math.max(0, Math.floor(report.positionSeconds)),
      videoId: report.videoId,
    };
    this.opts.onLog?.(
      `laporan segera kirim status=${payload.status} pos=${payload.positionSeconds} video=${payload.videoId}`,
    );
    void this.opts.client
      .reportPlaybackState(this.opts.device.deviceToken, payload)
      .catch((error: unknown) => {
        const message = `laporan segera gagal: ${describeBackendError(error)}`;
        console.log(`[heartbeat] ${message}`);
        this.opts.onLog?.(message);
      });
  }

  private buildHeartbeatReport(
    state: RoomState,
    snapshotAtMs: number,
    nowMs: number,
  ): { report: HeartbeatReport; source: 'player' | 'state' } | null {
    const report = computeHeartbeatReport(state, snapshotAtMs, nowMs);
    if (!report) return null;
    if (!report.videoId) return { report, source: 'state' };
    const actual = this.opts.getPlayerReport?.() ?? null;
    if (
      !actual ||
      actual.videoId !== report.videoId ||
      !Number.isFinite(actual.positionSeconds)
    ) {
      return { report, source: 'state' };
    }
    return {
      report: {
        status: actual.status,
        positionSeconds: Math.max(0, Math.floor(actual.positionSeconds)),
        videoId: report.videoId,
      },
      source: 'player',
    };
  }

  async refresh(source: RoomSnapshot['source'] = 'manual'): Promise<void> {
    if (this.stopped) return;
    if (this.inflight) return;
    this.inflight = true;
    const token = this.opts.device.deviceToken;
    const pollInterval = this.opts.pollIntervalMs ?? 15_000;
    const retryBase = this.opts.retryBaseMs ?? 2_000;
    const retryMax = this.opts.retryMaxMs ?? 30_000;
    const authRetry = this.opts.authRetryMs ?? 30_000;
    try {
      const state = await this.opts.client.getRoomState(token);
      if (this.stopped) return;
      this.acceptState(state, source);
      this.scheduleRefresh(pollInterval);
    } catch (error) {
      if (this.stopped) return;
      const message = describeBackendError(error);
      if (error instanceof BackendError && error.kind === 'auth') {
        this.opts.onConnection('auth_error', message);
        this.scheduleRefresh(authRetry);
      } else {
        this.failures += 1;
        this.opts.onConnection('offline', message);
        const delay = Math.min(retryMax, retryBase * 2 ** Math.min(this.failures - 1, 6));
        this.scheduleRefresh(delay);
      }
    } finally {
      this.inflight = false;
    }
  }
}
