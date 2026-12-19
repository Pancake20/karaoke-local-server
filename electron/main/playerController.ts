import type { PlayerErrorReport, RoomSnapshot } from '../shared/ipc';
import {
  derivePlaybackCommands,
  toPlaybackView,
  type PlaybackView,
  type PlayerCommand,
  type ResolvedPlaybackSource,
} from '../shared/playback';
import { BackendError, describeBackendError } from './backendClient';
import {
  buildCommandScript,
  buildSnapshotScript,
  mapMediaError,
  parsePlayerSnapshot,
  PLAYER_STATE,
  type PlayerBridgeCommand,
  type PlayerSnapshot,
} from './playerBridge';

export interface PlaybackPosition {
  videoId: string;
  positionSeconds: number;
}

/** Status + posisi yang dilaporkan heartbeat; `paused` juga dipakai saat error. */
export interface PlaybackStatusReport {
  videoId: string;
  status: 'playing' | 'paused';
  positionSeconds: number;
}

type CommandSource =
  | 'snapshot'
  | 'pending-volume'
  | 'pending-seek'
  | 'ended-replay'
  | 'reconcile'
  | 'source';

type PendingLoad = { type: 'load'; videoId: string; positionSeconds: number; autoplay: boolean };

export interface PlayerControllerOptions {
  /** Menjalankan skrip di halaman pemutar lokal (executeJavaScript). */
  execute: (script: string) => Promise<unknown>;
  /** Meminta Local Server menyiapkan sumber MP4 lokal untuk video tertentu. */
  resolveSource: (videoId: string) => Promise<ResolvedPlaybackSource>;
  onEnded: (videoId: string | null, positionSeconds: number) => void;
  /** Laporan segera saat audio mulai/seek selesai/pulihkan, tanpa menunggu heartbeat. */
  onPlaybackSignal?: (report: PlaybackStatusReport) => void;
  onError: (error: PlayerErrorReport | null) => void;
  onLog?: (message: string) => void;
  now?: () => number;
  correctionThrottleMs?: number;
  positionSettleMs?: number;
  errorGraceMs?: number;
  reloadSourceThrottleMs?: number;
}

/**
 * Memetakan kegagalan resolve sumber ke pesan Indonesia yang jelas. Tidak ada
 * retry otomatis; error dipertahankan sampai video berganti.
 */
export function mapSourceError(error: unknown, videoId: string | null): PlayerErrorReport {
  if (error instanceof BackendError) {
    if (error.kind === 'timeout' || error.status === 504) {
      return { code: 504, message: 'Sumber video melebihi batas waktu.', videoId };
    }
    if (error.status === 503) {
      return { code: 503, message: 'Sumber video tidak tersedia di server lokal.', videoId };
    }
    if (error.status === 404 || error.status === 410) {
      return { code: error.status, message: 'Video tidak ditemukan.', videoId };
    }
    if (error.status === 422) {
      return { code: 422, message: 'Video tidak valid.', videoId };
    }
    if (error.kind === 'network') {
      return { code: 0, message: 'Tidak dapat menghubungi Local Server.', videoId };
    }
    return { code: error.status ?? 0, message: 'Gagal menyiapkan sumber video.', videoId };
  }
  if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
    return { code: 504, message: 'Sumber video melebihi batas waktu.', videoId };
  }
  return { code: 0, message: 'Gagal menyiapkan sumber video.', videoId };
}

/** URL untuk log: hanya origin + path, tanpa query tanda tangan. */
export function sanitizeLoggedUrl(raw: string): string {
  try {
    const url = new URL(raw);
    return `${url.origin}${url.pathname}`;
  } catch {
    return '<invalid>';
  }
}

/**
 * Menjembatani state server (snapshot) ke elemen `<video>` di halaman pemutar
 * lokal dan memantau pemutar untuk ENDED, error, serta penyimpangan status.
 */
export class PlayerController {
  private readonly opts: PlayerControllerOptions;
  private prevView: PlaybackView | null = null;
  private prevObservedAtMs: number | null = null;
  private desired: PlaybackView | null = null;
  private lastApplied: { videoId: string; positionSeconds: number; appliedAtMs: number } | null =
    null;
  private pendingLoad: PendingLoad | null = null;
  private pendingVolume: number | null = null;
  private pendingSeek: number | null = null;
  private lastPlayer: PlayerSnapshot | null = null;
  private source: ResolvedPlaybackSource | null = null;
  private resolvingVideoId: string | null = null;
  private resolveToken = 0;
  private lastSourceLoadAt = Number.NEGATIVE_INFINITY;
  private lastSourceLoadVideoId: string | null = null;
  private endedReportedFor: string | null = null;
  private activeError: { key: string; source: 'source' | 'media' } | null = null;
  private pendingError: { key: string; sinceMs: number } | null = null;
  private lastCorrectionAt = 0;
  private lastSeekAtMs = Number.NEGATIVE_INFINITY;
  private pendingSeekReport = false;
  private pendingPlayReport = false;
  private lastKnownGood: PlaybackPosition | null = null;
  private lastSnapshotLogKey: string | null = null;
  private stopped = false;

  constructor(options: PlayerControllerOptions) {
    this.opts = options;
  }

  private get now(): number {
    return this.opts.now ? this.opts.now() : Date.now();
  }

  stop(): void {
    this.stopped = true;
    this.resolveToken += 1;
  }

  /** Posisi aktual pemutar untuk heartbeat server (null bila tidak aman). */
  getPlaybackPosition(): PlaybackPosition | null {
    if (this.stopped || this.activeError !== null) return null;
    // Hasil poll tepat setelah seek/load masih boleh menunjukkan posisi lama.
    if (this.now - this.lastSeekAtMs < (this.opts.positionSettleMs ?? 2_000)) return null;
    const snapshot = this.lastPlayer;
    const desired = this.desired;
    if (!snapshot || !snapshot.ready || !desired?.videoId) return null;
    if (!snapshot.videoId || snapshot.videoId !== desired.videoId) return null;
    if (snapshot.state !== PLAYER_STATE.PLAYING && snapshot.state !== PLAYER_STATE.PAUSED) {
      return null;
    }
    return { videoId: snapshot.videoId, positionSeconds: snapshot.currentTime };
  }

  /**
   * Status + posisi aktual untuk heartbeat. Selama sumber disiapkan/dimuat
   * dilaporkan `paused` pada posisi awal yang diminta (bukan ekstrapolasi).
   * Saat error terkonfirmasi, posisi sehat terakhir dipertahankan agar posisi
   * tidak terus bertambah melewati durasi.
   */
  getPlaybackReport(): PlaybackStatusReport | null {
    if (this.stopped) return null;
    const desired = this.desired;
    if (!desired?.videoId) return null;
    if (this.activeError !== null) {
      const known = this.lastKnownGood?.videoId === desired.videoId ? this.lastKnownGood : null;
      const position = known
        ? known.positionSeconds
        : this.requestedPosition(desired.videoId);
      return {
        videoId: desired.videoId,
        status: 'paused',
        positionSeconds: Math.max(0, Math.floor(position)),
      };
    }
    const position = this.getPlaybackPosition();
    if (position) {
      return {
        videoId: position.videoId,
        status: this.lastPlayer?.state === PLAYER_STATE.PAUSED ? 'paused' : 'playing',
        positionSeconds: Math.max(0, Math.floor(position.positionSeconds)),
      };
    }
    if (this.isPreparing(desired.videoId)) {
      return {
        videoId: desired.videoId,
        status: 'paused',
        positionSeconds: Math.max(0, Math.floor(this.requestedPosition(desired.videoId))),
      };
    }
    return null;
  }

  reset(): void {
    this.clearError();
    this.prevView = null;
    this.prevObservedAtMs = null;
    this.desired = null;
    this.lastApplied = null;
    this.pendingLoad = null;
    this.pendingVolume = null;
    this.pendingSeek = null;
    this.lastPlayer = null;
    this.source = null;
    this.resolvingVideoId = null;
    this.resolveToken += 1;
    this.lastSourceLoadAt = Number.NEGATIVE_INFINITY;
    this.lastSourceLoadVideoId = null;
    this.endedReportedFor = null;
    this.lastCorrectionAt = 0;
    this.lastSeekAtMs = Number.NEGATIVE_INFINITY;
    this.pendingSeekReport = false;
    this.pendingPlayReport = false;
    this.lastKnownGood = null;
    this.lastSnapshotLogKey = null;
    this.stopped = false;
  }

  /** Menerapkan snapshot room terbaru sebagai keinginan pemutaran. */
  applySnapshot(snapshot: RoomSnapshot): void {
    if (this.stopped) return;
    const next = toPlaybackView(snapshot.state.playback, snapshot.state.server_time);
    const now = this.now;
    if (next?.videoId !== this.desired?.videoId) {
      this.clearError();
      this.endedReportedFor = null;
      this.pendingLoad = null;
      this.pendingVolume = null;
      this.pendingSeek = null;
      this.pendingSeekReport = false;
      this.pendingPlayReport = false;
      this.lastKnownGood = null;
    }
    const commands = derivePlaybackCommands(this.prevView, next, {
      prevObservedAtMs: this.prevObservedAtMs ?? undefined,
      nextObservedAtMs: snapshot.receivedAt,
      lastApplied: this.lastApplied,
    });
    this.prevView = next;
    this.prevObservedAtMs = snapshot.receivedAt;
    this.desired = next;
    for (const command of commands) this.run(command, now, 'snapshot');
  }

  private run(command: PlayerCommand, now: number, source: CommandSource): void {
    if (command.type === 'clear') {
      this.pendingLoad = null;
      this.pendingVolume = null;
      this.pendingSeek = null;
      this.pendingSeekReport = false;
      this.pendingPlayReport = false;
      this.lastApplied = null;
      this.lastKnownGood = null;
      this.endedReportedFor = null;
      this.lastPlayer = null;
      this.source = null;
      this.resolvingVideoId = null;
      this.resolveToken += 1;
      this.lastSourceLoadAt = Number.NEGATIVE_INFINITY;
      this.lastSourceLoadVideoId = null;
      this.opts.onLog?.(`perintah clear sumber=${source}`);
      this.execute({ type: 'clear' }, source);
      return;
    }
    if (command.type === 'load') {
      this.startLoad(
        {
          type: 'load',
          videoId: command.videoId,
          positionSeconds: command.positionSeconds,
          autoplay: command.autoplay,
        },
        now,
        source,
      );
      return;
    }
    if (command.type === 'volume' && this.lastPlayer?.ready !== true) {
      this.pendingVolume = command.volume;
      return;
    }
    if (command.type === 'seek' && this.lastPlayer?.ready !== true) {
      this.pendingSeek = command.positionSeconds;
      return;
    }
    if (command.type === 'play' && this.desired?.videoId) {
      const last = this.lastPlayer;
      if (last && last.state === PLAYER_STATE.ENDED && last.videoId === this.desired.videoId) {
        this.endedReportedFor = null;
        this.startLoad(
          {
            type: 'load',
            videoId: this.desired.videoId,
            positionSeconds: 0,
            autoplay: true,
          },
          now,
          'ended-replay',
        );
        return;
      }
    }
    this.execute(command, source);
  }

  private startLoad(load: PendingLoad, now: number, source: CommandSource): void {
    this.lastApplied = {
      videoId: load.videoId,
      positionSeconds: load.positionSeconds,
      appliedAtMs: now,
    };
    this.pendingLoad = load;
    const cached = this.source;
    if (cached && cached.videoId === load.videoId && this.isSourceUsable(cached, now)) {
      this.resolvingVideoId = null;
      this.executeLoad(cached.url, load, source);
      return;
    }
    if (this.resolvingVideoId === load.videoId && this.activeError === null) {
      // Resolve masih berjalan; posisi/autoplay terbaru akan dipakai saat selesai.
      if (!this.pendingLoad) this.pendingLoad = load;
      return;
    }
    this.beginResolve(load.videoId, source);
  }

  private beginResolve(videoId: string, _source: CommandSource): void {
    if (!this.pendingLoad || this.pendingLoad.videoId !== videoId) {
      this.pendingLoad = {
        type: 'load',
        videoId,
        positionSeconds: this.requestedPosition(videoId),
        autoplay: this.desired?.videoId === videoId && this.desired.status === 'playing',
      };
    }
    // Hentikan video lama lebih dulu (bila ada) sebelum menunggu sumber baru.
    this.execute({ type: 'clear' }, 'source');
    this.source = null;
    this.resolvingVideoId = videoId;
    this.endedReportedFor = null;
    this.lastKnownGood = null;
    this.lastPlayer = null;
    this.resolveToken += 1;
    const token = this.resolveToken;
    this.opts.onLog?.(`[source] mulai video=${videoId}`);
    void this.opts
      .resolveSource(videoId)
      .then((resolved) => {
        if (this.stopped || token !== this.resolveToken) return;
        if (this.desired?.videoId !== videoId) {
          if (this.resolvingVideoId === videoId) this.resolvingVideoId = null;
          return;
        }
        this.source = { ...resolved, videoId };
        this.resolvingVideoId = null;
        this.opts.onLog?.(
          `[source] siap video=${videoId} mime=${resolved.mimeType} expires=${resolved.expiresAt ?? '-'} url=${sanitizeLoggedUrl(resolved.url)}`,
        );
        const pending =
          this.pendingLoad?.videoId === videoId
            ? this.pendingLoad
            : {
                type: 'load' as const,
                videoId,
                positionSeconds: this.requestedPosition(videoId),
                autoplay: this.desired?.status === 'playing',
              };
        this.executeLoad(resolved.url, pending, 'source');
      })
      .catch((error: unknown) => {
        if (this.stopped || token !== this.resolveToken) return;
        if (this.resolvingVideoId === videoId) this.resolvingVideoId = null;
        this.pendingLoad = null;
        this.source = null;
        const mapped = mapSourceError(error, videoId);
        const key = `source:${videoId}:${mapped.code}:${mapped.message}`;
        this.activeError = { key, source: 'source' };
        this.pendingError = null;
        const status = error instanceof BackendError ? error.status : null;
        const code = error instanceof BackendError ? error.code : null;
        this.opts.onLog?.(
          `[source] gagal video=${videoId} status=${status ?? '-'} kode=${code ?? mapped.code} pesan=${mapped.message}`,
        );
        this.opts.onError(mapped);
      });
  }

  private executeLoad(url: string, load: PendingLoad, source: CommandSource): void {
    this.pendingLoad = null;
    this.execute(
      {
        type: 'load',
        videoId: load.videoId,
        url,
        positionSeconds: load.positionSeconds,
        autoplay: load.autoplay,
      },
      source,
    );
  }

  private isSourceUsable(source: ResolvedPlaybackSource, now: number): boolean {
    if (!source.expiresAt) return true;
    const expiresMs = Date.parse(source.expiresAt);
    if (Number.isNaN(expiresMs)) return true;
    return expiresMs - now > 30_000;
  }

  private requestedPosition(videoId: string): number {
    if (this.lastApplied?.videoId === videoId) return this.lastApplied.positionSeconds;
    if (this.desired?.videoId === videoId) return Math.max(0, Math.floor(this.desired.positionSeconds));
    return 0;
  }

  private resumePositionFor(videoId: string): number {
    if (this.lastKnownGood?.videoId === videoId) return this.lastKnownGood.positionSeconds;
    if (this.lastApplied?.videoId === videoId) return this.lastApplied.positionSeconds;
    return 0;
  }

  private isPreparing(videoId: string): boolean {
    if (this.resolvingVideoId === videoId) return true;
    if (this.source?.videoId === videoId) {
      if (!this.lastPlayer?.ready || this.lastPlayer.videoId !== videoId) return true;
    }
    return false;
  }

  async pollOnce(): Promise<void> {
    if (this.stopped) return;
    let raw: unknown;
    try {
      raw = await this.opts.execute(buildSnapshotScript());
    } catch {
      return;
    }
    this.handlePlayerSnapshot(raw);
  }

  /** Menganalisis snapshot pemutar: ENDED, error media, dan koreksi status. */
  handlePlayerSnapshot(raw: unknown): void {
    if (this.stopped) return;
    const snapshot = parsePlayerSnapshot(raw);
    if (!snapshot) return;
    const previous = this.lastPlayer;
    this.lastPlayer = snapshot;
    const now = this.now;
    this.logSnapshot(snapshot);

    if (this.checkPlayerError(snapshot, now)) return;

    if (!snapshot.ready) {
      this.maybeReloadCachedSource(snapshot, now);
      return;
    }

    if (this.pendingVolume !== null) {
      const volume = this.pendingVolume;
      this.pendingVolume = null;
      this.execute({ type: 'volume', volume }, 'pending-volume');
    }
    if (this.pendingSeek !== null) {
      const positionSeconds = this.pendingSeek;
      this.pendingSeek = null;
      this.execute({ type: 'seek', positionSeconds }, 'pending-seek');
    }

    const desired = this.desired;
    if (!desired) {
      if (snapshot.state === PLAYER_STATE.PLAYING || snapshot.state === PLAYER_STATE.BUFFERING) {
        this.correct({ type: 'pause' }, now);
      }
      return;
    }

    this.trackPlaybackPosition(snapshot, now);

    if (this.isEnded(snapshot, previous, desired)) {
      this.reportEnded(snapshot, desired);
      return;
    }

    if (
      this.endedReportedFor &&
      snapshot.videoId === desired.videoId &&
      snapshot.state !== PLAYER_STATE.ENDED
    ) {
      this.endedReportedFor = null;
    }

    this.maybeSignalPlayback(snapshot, previous, now);
    this.reconcile(snapshot, desired, now);
  }

  /**
   * Laporkan segera saat audio benar-benar mulai (transisi ke PLAYING) atau
   * setelah seek selesai, agar server mendapat posisi aktual tanpa menunggu
   * heartbeat 10 detik dan tidak ada timer yang berjalan sebelum konfirmasi.
   */
  private maybeSignalPlayback(
    snapshot: PlayerSnapshot,
    previous: PlayerSnapshot | null,
    now: number,
  ): void {
    const desired = this.desired;
    if (!desired?.videoId || snapshot.videoId !== desired.videoId) return;
    if (snapshot.state !== PLAYER_STATE.PLAYING && snapshot.state !== PLAYER_STATE.PAUSED) return;

    const wasPlayingSameVideo =
      previous !== null &&
      previous.videoId === snapshot.videoId &&
      previous.state === PLAYER_STATE.PLAYING;
    if (
      desired.status === 'playing' &&
      snapshot.state === PLAYER_STATE.PLAYING &&
      (!wasPlayingSameVideo || this.pendingPlayReport)
    ) {
      this.pendingSeekReport = false;
      this.pendingPlayReport = false;
      this.emitPlaybackSignal(snapshot);
      return;
    }

    if (
      this.pendingSeekReport &&
      now - this.lastSeekAtMs >= (this.opts.positionSettleMs ?? 2_000)
    ) {
      this.pendingSeekReport = false;
      this.emitPlaybackSignal(snapshot);
    }
  }

  private emitPlaybackSignal(snapshot: PlayerSnapshot): void {
    if (!snapshot.videoId) return;
    const report: PlaybackStatusReport = {
      videoId: snapshot.videoId,
      status: snapshot.state === PLAYER_STATE.PLAYING ? 'playing' : 'paused',
      positionSeconds: Math.max(0, Math.floor(snapshot.currentTime)),
    };
    this.opts.onLog?.(
      `laporan segera pemutar status=${report.status} pos=${report.positionSeconds} video=${report.videoId}`,
    );
    this.opts.onPlaybackSignal?.(report);
  }

  private maybeReloadCachedSource(snapshot: PlayerSnapshot, now: number): void {
    const desired = this.desired;
    if (!desired?.videoId || this.activeError !== null) return;
    if (this.resolvingVideoId !== null) return;
    const source = this.source;
    if (!source || source.videoId !== desired.videoId) return;
    if (!this.isSourceUsable(source, now)) return;
    if (snapshot.videoId === desired.videoId) return;
    const throttle = this.opts.reloadSourceThrottleMs ?? 3_000;
    if (
      this.lastSourceLoadVideoId === desired.videoId &&
      now - this.lastSourceLoadAt < throttle
    ) {
      return;
    }
    const load: PendingLoad = {
      type: 'load',
      videoId: desired.videoId,
      positionSeconds: this.resumePositionFor(desired.videoId),
      autoplay: desired.status === 'playing',
    };
    this.pendingLoad = load;
    this.executeLoad(source.url, load, 'source');
  }

  private isEnded(
    snapshot: PlayerSnapshot,
    previous: PlayerSnapshot | null,
    desired: PlaybackView,
  ): boolean {
    if (!desired.videoId || desired.status !== 'playing') return false;
    if (snapshot.videoId !== desired.videoId) return false;
    if (snapshot.state !== PLAYER_STATE.ENDED) return false;
    return previous?.state !== PLAYER_STATE.ENDED || this.endedReportedFor !== desired.videoId;
  }

  private reportEnded(snapshot: PlayerSnapshot, desired: PlaybackView): void {
    const videoId = desired.videoId ?? snapshot.videoId;
    if (!videoId) return;
    if (this.endedReportedFor === videoId) return;
    this.endedReportedFor = videoId;
    const position = snapshot.duration > 0 ? snapshot.duration : snapshot.currentTime;
    this.opts.onEnded(videoId, Math.max(0, Math.floor(position)));
  }

  private reconcile(snapshot: PlayerSnapshot, desired: PlaybackView, now: number): void {
    if (!desired.videoId) {
      if (snapshot.state === PLAYER_STATE.PLAYING || snapshot.state === PLAYER_STATE.BUFFERING) {
        this.correct({ type: 'pause' }, now);
      }
      return;
    }
    if (!snapshot.videoId) return;
    if (snapshot.videoId !== desired.videoId) {
      if (snapshot.state === PLAYER_STATE.PLAYING || snapshot.state === PLAYER_STATE.BUFFERING) {
        this.correct({ type: 'pause' }, now);
      }
      return;
    }
    if (desired.status === 'playing') {
      if (
        snapshot.state === PLAYER_STATE.PAUSED ||
        snapshot.state === PLAYER_STATE.CUED ||
        snapshot.state === PLAYER_STATE.UNSTARTED
      ) {
        this.correct({ type: 'play' }, now);
      }
    } else if (snapshot.state === PLAYER_STATE.PLAYING || snapshot.state === PLAYER_STATE.BUFFERING) {
      this.correct({ type: 'pause' }, now);
      return;
    }
    if (Math.abs(snapshot.volume * 100 - desired.volume) > 1) {
      this.correct({ type: 'volume', volume: desired.volume }, now);
    }
  }

  private checkPlayerError(snapshot: PlayerSnapshot, now: number): boolean {
    if (this.activeError?.source === 'source') {
      this.pendingError = null;
      return true;
    }
    if (snapshot.errorCode === null) {
      this.clearError();
      return false;
    }
    const mapped = mapMediaError(snapshot.errorCode);
    if (!mapped) {
      this.clearError();
      return false;
    }
    const videoId = snapshot.videoId ?? this.desired?.videoId ?? null;
    const key = `${videoId ?? ''}:media:${mapped.code}:${mapped.message}`;
    if (this.activeError?.key === key) {
      this.pendingError = null;
      return true;
    }
    if (!this.pendingError || this.pendingError.key !== key) {
      this.pendingError = { key, sinceMs: now };
    }
    const grace = this.opts.errorGraceMs ?? 1_500;
    if (now - this.pendingError.sinceMs < grace) {
      return this.activeError !== null;
    }
    this.pendingError = null;
    this.activeError = { key, source: 'media' };
    this.opts.onError({ code: mapped.code, message: mapped.message, videoId });
    return true;
  }

  private clearError(): void {
    this.pendingError = null;
    if (this.activeError === null) return;
    this.activeError = null;
    this.opts.onError(null);
  }

  private correct(command: PlayerBridgeCommand, now: number): void {
    const throttle = this.opts.correctionThrottleMs ?? 2_000;
    if (now - this.lastCorrectionAt < throttle) return;
    this.lastCorrectionAt = now;
    this.execute(command, 'reconcile');
  }

  /** Simpan posisi pemutaran terakhir yang sehat untuk laporan saat error. */
  private trackPlaybackPosition(snapshot: PlayerSnapshot, now: number): void {
    const desired = this.desired;
    if (!desired?.videoId) return;
    if (snapshot.videoId !== desired.videoId) return;
    if (snapshot.state !== PLAYER_STATE.PLAYING && snapshot.state !== PLAYER_STATE.PAUSED) return;
    // Poll tepat setelah seek/load bisa masih membawa posisi lama.
    if (now - this.lastSeekAtMs < (this.opts.positionSettleMs ?? 2_000)) return;
    this.lastKnownGood = {
      videoId: snapshot.videoId,
      positionSeconds: Math.max(0, Math.floor(snapshot.currentTime)),
    };
  }

  private logSnapshot(snapshot: PlayerSnapshot): void {
    const key = [
      snapshot.ready ? 1 : 0,
      snapshot.state ?? 'x',
      snapshot.videoId ?? '-',
      Math.round(snapshot.volume * 100),
      snapshot.errorCode ?? '-',
      snapshot.errorMessage ?? '-',
    ].join('|');
    if (key === this.lastSnapshotLogKey) return;
    this.lastSnapshotLogKey = key;
    const parts = [
      `snapshot siap=${snapshot.ready}`,
      `state=${snapshot.state ?? '-'}`,
      `video=${snapshot.videoId ?? '-'}`,
      `waktu=${snapshot.currentTime.toFixed(1)}/${snapshot.duration.toFixed(1)}`,
      `volume=${Math.round(snapshot.volume * 100)}`,
      `error=${snapshot.errorCode ?? '-'}`,
    ];
    if (snapshot.errorMessage) parts.push(`pesan=${JSON.stringify(snapshot.errorMessage)}`);
    this.opts.onLog?.(parts.join(' '));
  }

  private execute(command: PlayerBridgeCommand, source: CommandSource): void {
    if (command.type === 'seek' || command.type === 'load') {
      this.lastSeekAtMs = this.now;
    }
    if (command.type === 'seek') {
      this.pendingSeekReport = true;
    }
    if (command.type === 'play') {
      this.pendingPlayReport = true;
    }
    if (command.type === 'pause' || command.type === 'clear') {
      this.pendingPlayReport = false;
      if (command.type === 'clear') this.pendingSeekReport = false;
    }
    if (command.type === 'load') {
      this.lastApplied = {
        videoId: command.videoId,
        positionSeconds: command.positionSeconds,
        appliedAtMs: this.now,
      };
      this.lastSourceLoadAt = this.now;
      this.lastSourceLoadVideoId = command.videoId;
    }
    this.opts.onLog?.(`perintah ${describeCommand(command)} sumber=${source}`);
    void this.opts.execute(buildCommandScript(command)).catch((error: unknown) => {
      this.opts.onLog?.(
        `gagal menjalankan ${command.type}: ${describeBackendError(error)}`,
      );
    });
  }
}

function describeCommand(command: PlayerBridgeCommand): string {
  switch (command.type) {
    case 'load':
      return `load video=${command.videoId} pos=${Math.max(0, Math.floor(command.positionSeconds))} autoplay=${command.autoplay} url=${sanitizeLoggedUrl(command.url)}`;
    case 'seek':
      return `seek pos=${Math.max(0, Math.floor(command.positionSeconds))}`;
    case 'volume':
      return `volume=${Math.round(command.volume)}`;
    default:
      return command.type;
  }
}
