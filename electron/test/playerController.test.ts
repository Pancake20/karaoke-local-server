import { describe, expect, it } from 'vitest';
import {
  mapSourceError,
  PlayerController,
  sanitizeLoggedUrl,
  type PlaybackStatusReport,
  type PlayerControllerOptions,
} from '../main/playerController';
import {
  buildCommandScript,
  buildSnapshotScript,
  PLAYER_STATE,
  type PlayerSnapshot,
} from '../main/playerBridge';
import { BackendError } from '../main/backendClient';
import type { PlayerErrorReport, RoomSnapshot } from '../shared/ipc';
import type { PlaybackState, RoomState } from '../shared/types';
import type { ResolvedPlaybackSource } from '../shared/playback';
import { flushPromises, makeRoomState } from './helpers';

const VID_A = 'aaaaaaaaaaa';
const VID_B = 'bbbbbbbbbbb';
const SERVER = 'http://192.168.1.10:8080';

function sourceUrl(videoId: string): string {
  return `${SERVER}/api/local/room/playback/stream/${videoId}?expires=1790000000&signature=sig-${videoId}`;
}

function resolvedSource(
  videoId: string,
  overrides: Partial<ResolvedPlaybackSource> = {},
): ResolvedPlaybackSource {
  return {
    videoId,
    url: sourceUrl(videoId),
    mimeType: 'video/mp4',
    expiresAt: null,
    ...overrides,
  };
}

function playerSnapshot(overrides: Partial<PlayerSnapshot> = {}): Record<string, unknown> {
  return {
    ready: true,
    state: PLAYER_STATE.PLAYING,
    currentTime: 10,
    duration: 200,
    volume: 0.7,
    videoId: VID_A,
    errorCode: null,
    errorMessage: null,
    ...overrides,
  };
}

let receivedAtCounter = 1_000;

function roomSnapshot(
  playback: Partial<PlaybackState>,
  receivedAt = ++receivedAtCounter,
  serverTimeMs?: number,
): RoomSnapshot {
  const full: PlaybackState = {
    status: 'idle',
    current_item: null,
    position_seconds: 0,
    volume: 70,
    ...playback,
  };
  const state: RoomState = makeRoomState({ playback: full });
  if (serverTimeMs !== undefined) state.server_time = new Date(serverTimeMs).toISOString();
  return { state, receivedAt, source: 'poll' };
}

function playing(
  videoId: string,
  overrides: Partial<PlaybackState> = {},
  receivedAt?: number,
  serverTimeMs?: number,
): RoomSnapshot {
  return roomSnapshot(
    {
      status: 'playing',
      current_item: { youtube_video_id: videoId, title: 'Lagu' },
      position_seconds: 0,
      volume: 70,
      ...overrides,
    },
    receivedAt,
    serverTimeMs,
  );
}

function paused(
  videoId: string,
  overrides: Partial<PlaybackState> = {},
  receivedAt?: number,
  serverTimeMs?: number,
): RoomSnapshot {
  return roomSnapshot(
    {
      status: 'paused',
      current_item: { youtube_video_id: videoId, title: 'Lagu' },
      position_seconds: 0,
      volume: 70,
      ...overrides,
    },
    receivedAt,
    serverTimeMs,
  );
}

function idle(receivedAt?: number): RoomSnapshot {
  return roomSnapshot({ status: 'idle', current_item: null }, receivedAt);
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeHarness(overrides: Partial<PlayerControllerOptions> = {}) {
  const executed: string[] = [];
  const resolveCalls: string[] = [];
  const ended: Array<{ videoId: string | null; positionSeconds: number }> = [];
  const errors: Array<PlayerErrorReport | null> = [];
  const logs: string[] = [];
  let nowMs = 100_000;
  let pollResult: () => unknown = () => ({ ready: false });
  let failExecute = false;
  let resolveHandler: (videoId: string) => Promise<ResolvedPlaybackSource> = async (videoId) =>
    resolvedSource(videoId);

  const controller = new PlayerController({
    execute: async (script) => {
      if (failExecute) throw new Error('execute gagal');
      if (script === buildSnapshotScript()) return pollResult();
      executed.push(script);
      return true;
    },
    resolveSource: (videoId) => {
      resolveCalls.push(videoId);
      return resolveHandler(videoId);
    },
    onEnded: (videoId, positionSeconds) => {
      ended.push({ videoId, positionSeconds });
    },
    onError: (error) => errors.push(error),
    onLog: (message) => logs.push(message),
    now: () => nowMs,
    ...overrides,
  });

  return {
    controller,
    executed,
    resolveCalls,
    ended,
    errors,
    logs,
    clearScript: buildCommandScript({ type: 'clear' }),
    loadScript(videoId: string, url: string, positionSeconds: number, autoplay: boolean): string {
      return buildCommandScript({ type: 'load', videoId, url, positionSeconds, autoplay });
    },
    async settle(): Promise<void> {
      await flushPromises();
      await flushPromises();
    },
    setPollResult(fn: () => unknown): void {
      pollResult = fn;
    },
    setFailExecute(value: boolean): void {
      failExecute = value;
    },
    setResolveHandler(fn: (videoId: string) => Promise<ResolvedPlaybackSource>): void {
      resolveHandler = fn;
    },
    advance(ms: number): void {
      nowMs += ms;
    },
    get nowMs(): number {
      return nowMs;
    },
  };
}

function countScript(h: ReturnType<typeof makeHarness>, script: string): number {
  return h.executed.filter((item) => item === script).length;
}

describe('mapSourceError', () => {
  it('memetakan kegagalan resolve ke pesan Indonesia sesuai kontrak', () => {
    expect(mapSourceError(new BackendError('http', 'x', 503, 'stream_unavailable'), VID_A)).toEqual({
      code: 503,
      message: 'Sumber video tidak tersedia di server lokal.',
      videoId: VID_A,
    });
    expect(mapSourceError(new BackendError('timeout', 'x'), VID_A)).toEqual({
      code: 504,
      message: 'Sumber video melebihi batas waktu.',
      videoId: VID_A,
    });
    expect(mapSourceError(new BackendError('http', 'x', 504), VID_A)).toEqual({
      code: 504,
      message: 'Sumber video melebihi batas waktu.',
      videoId: VID_A,
    });
    expect(mapSourceError(new DOMException('timeout', 'TimeoutError'), VID_A)).toEqual({
      code: 504,
      message: 'Sumber video melebihi batas waktu.',
      videoId: VID_A,
    });
    expect(mapSourceError(new BackendError('http', 'x', 404), VID_A)).toEqual({
      code: 404,
      message: 'Video tidak ditemukan.',
      videoId: VID_A,
    });
    expect(mapSourceError(new BackendError('http', 'x', 410), VID_A)).toEqual({
      code: 410,
      message: 'Video tidak ditemukan.',
      videoId: VID_A,
    });
    expect(mapSourceError(new BackendError('http', 'x', 422), VID_A)).toEqual({
      code: 422,
      message: 'Video tidak valid.',
      videoId: VID_A,
    });
    expect(mapSourceError(new BackendError('network', 'x'), VID_A)).toEqual({
      code: 0,
      message: 'Tidak dapat menghubungi Local Server.',
      videoId: VID_A,
    });
    expect(mapSourceError(new BackendError('auth', 'x', 401), VID_A)).toEqual({
      code: 401,
      message: 'Gagal menyiapkan sumber video.',
      videoId: VID_A,
    });
    expect(mapSourceError(new Error('aneh'), VID_A)).toEqual({
      code: 0,
      message: 'Gagal menyiapkan sumber video.',
      videoId: VID_A,
    });
  });
});

describe('sanitizeLoggedUrl', () => {
  it('membuang query tanda tangan dan hash dari URL log', () => {
    expect(sanitizeLoggedUrl(sourceUrl(VID_A))).toBe(
      `${SERVER}/api/local/room/playback/stream/${VID_A}`,
    );
    expect(sanitizeLoggedUrl('http://host/x#frag')).toBe('http://host/x');
    expect(sanitizeLoggedUrl('bukan url')).toBe('<invalid>');
  });
});

describe('PlayerController — load sumber lokal', () => {
  it('mengosongkan video lama, me-resolve sumber sekali, dan memuat stream_url absolut', async () => {
    const h = makeHarness();
    h.controller.applySnapshot(playing(VID_A, { position_seconds: 12 }));
    expect(h.resolveCalls).toEqual([VID_A]);
    expect(h.executed).toContain(h.clearScript);
    expect(countScript(h, h.loadScript(VID_A, sourceUrl(VID_A), 12, true))).toBe(0);

    await h.settle();
    expect(h.resolveCalls).toEqual([VID_A]);
    expect(countScript(h, h.loadScript(VID_A, sourceUrl(VID_A), 12, true))).toBe(1);
    expect(h.controller.getPlaybackReport()).toEqual({
      videoId: VID_A,
      status: 'paused',
      positionSeconds: 12,
    });

    // Snapshot berulang untuk video yang sama tidak memicu resolve ulang.
    h.controller.applySnapshot(playing(VID_A, { position_seconds: 12 }));
    await h.settle();
    expect(h.resolveCalls).toEqual([VID_A]);
    expect(countScript(h, h.loadScript(VID_A, sourceUrl(VID_A), 12, true))).toBe(1);
  });

  it('memuat autoplay=false saat server paused', async () => {
    const h = makeHarness();
    h.controller.applySnapshot(paused(VID_A, { position_seconds: 12, volume: 40 }));
    await h.settle();
    expect(h.resolveCalls).toEqual([VID_A]);
    expect(countScript(h, h.loadScript(VID_A, sourceUrl(VID_A), 12, false))).toBe(1);
    expect(h.controller.getPlaybackReport()).toEqual({
      videoId: VID_A,
      status: 'paused',
      positionSeconds: 12,
    });
  });

  it('memakai sumber cache saat replay setelah ENDED tanpa resolve ulang', async () => {
    const h = makeHarness();
    h.controller.applySnapshot(playing(VID_A));
    await h.settle();
    h.setPollResult(() =>
      playerSnapshot({ state: PLAYER_STATE.ENDED, currentTime: 200, duration: 200 }),
    );
    await h.controller.pollOnce();
    expect(h.ended).toEqual([{ videoId: VID_A, positionSeconds: 200 }]);

    h.controller.applySnapshot(paused(VID_A));
    h.controller.applySnapshot(playing(VID_A));
    await h.settle();
    expect(h.resolveCalls).toEqual([VID_A]);
    expect(countScript(h, h.loadScript(VID_A, sourceUrl(VID_A), 0, true))).toBe(2);
  });

  it('me-resolve ulang saat sumber cache sudah dekat kedaluwarsa', async () => {
    const h = makeHarness();
    let call = 0;
    h.setResolveHandler(async (videoId) => {
      call += 1;
      if (call === 1) {
        return resolvedSource(videoId, {
          url: `${SERVER}/stream/${videoId}?v=1`,
          expiresAt: new Date(h.nowMs + 10_000).toISOString(),
        });
      }
      return resolvedSource(videoId);
    });
    h.controller.applySnapshot(playing(VID_A));
    await h.settle();
    expect(countScript(h, h.loadScript(VID_A, `${SERVER}/stream/${VID_A}?v=1`, 0, true))).toBe(1);

    h.advance(3_000);
    h.setPollResult(() => playerSnapshot({ state: PLAYER_STATE.ENDED, currentTime: 200, duration: 200 }));
    await h.controller.pollOnce();
    h.controller.applySnapshot(paused(VID_A));
    h.controller.applySnapshot(playing(VID_A));
    await h.settle();
    expect(h.resolveCalls).toEqual([VID_A, VID_A]);
    expect(countScript(h, h.loadScript(VID_A, sourceUrl(VID_A), 0, true))).toBe(1);
  });

  it('gagal resolve: error jelas, tanpa retry/load, dan error dibersihkan saat video berganti', async () => {
    const h = makeHarness();
    h.setResolveHandler(async (videoId) => {
      if (videoId === VID_A) {
        throw new BackendError('http', 'Sumber tidak tersedia.', 503, 'stream_unavailable');
      }
      return resolvedSource(videoId);
    });
    h.controller.applySnapshot(playing(VID_A, { position_seconds: 7 }));
    await h.settle();
    expect(h.resolveCalls).toEqual([VID_A]);
    expect(h.errors).toEqual([
      { code: 503, message: 'Sumber video tidak tersedia di server lokal.', videoId: VID_A },
    ]);
    expect(
      h.logs.some(
        (line) =>
          line.includes('[source] gagal video=aaaaaaaaaaa') &&
          line.includes('status=503') &&
          line.includes('kode=stream_unavailable'),
      ),
    ).toBe(true);
    expect(countScript(h, h.loadScript(VID_A, sourceUrl(VID_A), 7, true))).toBe(0);

    h.setPollResult(() => ({ ready: false }));
    await h.controller.pollOnce();
    h.advance(5_000);
    await h.controller.pollOnce();
    h.controller.applySnapshot(playing(VID_A, { position_seconds: 8 }));
    await h.settle();
    expect(h.resolveCalls).toEqual([VID_A]);
    expect(h.errors).toHaveLength(1);
    expect(h.controller.getPlaybackReport()).toEqual({
      videoId: VID_A,
      status: 'paused',
      positionSeconds: 7,
    });
    expect(h.executed.filter((script) => script.includes('video.src'))).toEqual([]);

    h.controller.applySnapshot(playing(VID_B));
    await h.settle();
    expect(h.errors).toEqual([
      { code: 503, message: 'Sumber video tidak tersedia di server lokal.', videoId: VID_A },
      null,
    ]);
    expect(h.resolveCalls).toEqual([VID_A, VID_B]);
    expect(countScript(h, h.loadScript(VID_B, sourceUrl(VID_B), 0, true))).toBe(1);
  });

  it('melaporkan posisi awal yang diminta selama sumber disiapkan, bukan ekstrapolasi', async () => {
    const h = makeHarness();
    const pending = deferred<ResolvedPlaybackSource>();
    h.setResolveHandler(() => pending.promise);
    h.controller.applySnapshot(playing(VID_A, { position_seconds: 10 }));
    expect(h.controller.getPlaybackReport()).toEqual({
      videoId: VID_A,
      status: 'paused',
      positionSeconds: 10,
    });
    h.advance(5_000);
    expect(h.controller.getPlaybackReport()).toEqual({
      videoId: VID_A,
      status: 'paused',
      positionSeconds: 10,
    });

    pending.resolve(resolvedSource(VID_A));
    await h.settle();
    expect(countScript(h, h.loadScript(VID_A, sourceUrl(VID_A), 10, true))).toBe(1);

    h.setPollResult(() =>
      playerSnapshot({ state: PLAYER_STATE.PAUSED, currentTime: 10, videoId: VID_A }),
    );
    await h.controller.pollOnce();
    h.advance(2_500);
    h.setPollResult(() =>
      playerSnapshot({ state: PLAYER_STATE.PLAYING, currentTime: 14.5, videoId: VID_A }),
    );
    await h.controller.pollOnce();
    expect(h.controller.getPlaybackReport()).toEqual({
      videoId: VID_A,
      status: 'playing',
      positionSeconds: 14,
    });
  });

  it('menunda load/koreksi sampai elemen video siap dan menjalankan perintah tertunda', async () => {
    const h = makeHarness();
    h.controller.applySnapshot(playing(VID_A));
    await h.settle();
    expect(countScript(h, h.loadScript(VID_A, sourceUrl(VID_A), 0, true))).toBe(1);
    expect(h.executed).not.toContain(buildCommandScript({ type: 'volume', volume: 70 }));

    h.controller.applySnapshot(playing(VID_A, { volume: 30 }));
    h.controller.applySnapshot(paused(VID_A, { position_seconds: 10, volume: 30 }));
    await h.settle();
    // Belum ada snapshot siap: volume & seek ditunda.
    expect(h.executed).not.toContain(buildCommandScript({ type: 'volume', volume: 30 }));
    expect(h.executed).not.toContain(buildCommandScript({ type: 'seek', positionSeconds: 10 }));

    h.setPollResult(() =>
      playerSnapshot({ state: PLAYER_STATE.PAUSED, currentTime: 0, volume: 0.3 }),
    );
    await h.controller.pollOnce();
    expect(h.executed).toContain(buildCommandScript({ type: 'volume', volume: 30 }));
    expect(h.executed).toContain(buildCommandScript({ type: 'seek', positionSeconds: 10 }));
    const volumeIndex = h.executed.indexOf(buildCommandScript({ type: 'volume', volume: 30 }));
    const seekIndex = h.executed.indexOf(buildCommandScript({ type: 'seek', positionSeconds: 10 }));
    expect(volumeIndex).toBeLessThan(seekIndex);
  });

  it('mengosongkan elemen saat idle dan memuat video baru setelahnya', async () => {
    const h = makeHarness();
    h.controller.applySnapshot(playing(VID_A));
    await h.settle();
    const beforeClear = countScript(h, h.clearScript);
    h.controller.applySnapshot(idle());
    expect(countScript(h, h.clearScript)).toBe(beforeClear + 1);
    expect(h.controller.getPlaybackReport()).toBeNull();
    expect(h.logs.some((line) => line.includes('perintah clear') && line.includes('sumber=snapshot'))).toBe(
      true,
    );

    h.controller.applySnapshot(playing(VID_B));
    await h.settle();
    expect(h.resolveCalls).toEqual([VID_A, VID_B]);
    expect(countScript(h, h.loadScript(VID_B, sourceUrl(VID_B), 0, true))).toBe(1);
  });

  it('memuat ulang sumber cache saat halaman pemutar reload tanpa resolve ulang', async () => {
    const h = makeHarness();
    h.controller.applySnapshot(playing(VID_A));
    await h.settle();
    h.advance(3_000);
    h.setPollResult(() => playerSnapshot({ state: PLAYER_STATE.PLAYING, currentTime: 20 }));
    await h.controller.pollOnce();

    h.advance(100);
    h.setPollResult(() => ({ ready: false }));
    await h.controller.pollOnce();
    const reloadScript = h.loadScript(VID_A, sourceUrl(VID_A), 20, true);
    expect(countScript(h, reloadScript)).toBe(1);
    expect(h.resolveCalls).toEqual([VID_A]);

    // Di-throttle: poll berikutnya yang belum siap tidak memuat ulang lagi.
    h.advance(500);
    await h.controller.pollOnce();
    expect(countScript(h, reloadScript)).toBe(1);

    // Setelah siap, volume yang di-reset browser dipulihkan.
    h.advance(4_000);
    h.setPollResult(() =>
      playerSnapshot({ state: PLAYER_STATE.PLAYING, currentTime: 20, volume: 1 }),
    );
    await h.controller.pollOnce();
    expect(h.executed).toContain(buildCommandScript({ type: 'volume', volume: 70 }));
  });
});

describe('PlayerController — perintah playback & koreksi', () => {
  it('memetakan volume, pause, seek, dan play ke skrip bridge video', async () => {
    const h = makeHarness();
    h.controller.applySnapshot(playing(VID_A, { position_seconds: 0 }));
    await h.settle();
    h.advance(3_000);
    h.setPollResult(() => playerSnapshot({ state: PLAYER_STATE.PLAYING, currentTime: 5 }));
    await h.controller.pollOnce();

    h.controller.applySnapshot(playing(VID_A, { position_seconds: 0, volume: 40 }));
    expect(h.executed).toContain(buildCommandScript({ type: 'volume', volume: 40 }));

    h.controller.applySnapshot(paused(VID_A, { position_seconds: 0, volume: 40 }));
    expect(h.executed).toContain(buildCommandScript({ type: 'pause' }));

    h.controller.applySnapshot(paused(VID_A, { position_seconds: 90, volume: 40 }));
    expect(h.executed).toContain(buildCommandScript({ type: 'seek', positionSeconds: 90 }));

    h.controller.applySnapshot(playing(VID_A, { position_seconds: 90, volume: 40 }));
    expect(h.executed).toContain(buildCommandScript({ type: 'play' }));
  });

  it('mengoreksi pemutar paused padahal server playing dengan throttle', async () => {
    const h = makeHarness();
    h.controller.applySnapshot(playing(VID_A));
    await h.settle();
    const playScript = buildCommandScript({ type: 'play' });
    h.setPollResult(() =>
      playerSnapshot({ state: PLAYER_STATE.PAUSED, currentTime: 5, videoId: VID_A }),
    );
    await h.controller.pollOnce();
    expect(countScript(h, playScript)).toBe(1);
    h.advance(500);
    await h.controller.pollOnce();
    expect(countScript(h, playScript)).toBe(1);
    h.advance(2_000);
    await h.controller.pollOnce();
    expect(countScript(h, playScript)).toBe(2);
  });

  it('menjeda pemutar yang masih playing padahal server paused', async () => {
    const h = makeHarness();
    h.controller.applySnapshot(playing(VID_A));
    await h.settle();
    h.advance(3_000);
    h.setPollResult(() => playerSnapshot({ state: PLAYER_STATE.PLAYING, currentTime: 5 }));
    await h.controller.pollOnce();

    h.controller.applySnapshot(paused(VID_A, { position_seconds: 5 }));
    h.setPollResult(() => playerSnapshot({ state: PLAYER_STATE.PLAYING, currentTime: 8 }));
    await h.controller.pollOnce();
    expect(
      countScript(h, buildCommandScript({ type: 'pause' })),
    ).toBeGreaterThanOrEqual(2);
  });

  it('tidak ada koreksi play saat server tidak playing dan video diinginkan kosong', async () => {
    const h = makeHarness();
    h.controller.applySnapshot(idle());
    h.setPollResult(() => playerSnapshot({ state: PLAYER_STATE.PLAYING, videoId: VID_A }));
    await h.controller.pollOnce();
    expect(h.executed).toContain(buildCommandScript({ type: 'pause' }));
    expect(h.executed).not.toContain(buildCommandScript({ type: 'play' }));
  });
});

describe('PlayerController — ENDED & auto-next', () => {
  it('melaporkan ENDED sekali per video dengan durasi', async () => {
    const h = makeHarness();
    h.controller.applySnapshot(playing(VID_A));
    await h.settle();
    h.setPollResult(() =>
      playerSnapshot({ state: PLAYER_STATE.ENDED, currentTime: 199, duration: 200 }),
    );
    await h.controller.pollOnce();
    expect(h.ended).toEqual([{ videoId: VID_A, positionSeconds: 200 }]);
    await h.controller.pollOnce();
    expect(h.ended).toHaveLength(1);

    h.setPollResult(() => playerSnapshot({ state: PLAYER_STATE.PLAYING, currentTime: 1 }));
    await h.controller.pollOnce();
    h.setPollResult(() =>
      playerSnapshot({ state: PLAYER_STATE.ENDED, currentTime: 200, duration: 200 }),
    );
    await h.controller.pollOnce();
    expect(h.ended).toHaveLength(2);
  });

  it('memakai currentTime bila durasi tidak diketahui', async () => {
    const h = makeHarness();
    h.controller.applySnapshot(playing(VID_A));
    await h.settle();
    h.setPollResult(() =>
      playerSnapshot({ state: PLAYER_STATE.ENDED, currentTime: 123.9, duration: 0 }),
    );
    await h.controller.pollOnce();
    expect(h.ended).toEqual([{ videoId: VID_A, positionSeconds: 123 }]);
  });

  it('tidak melaporkan ENDED saat server paused atau video lain', async () => {
    const h = makeHarness();
    h.controller.applySnapshot(paused(VID_A));
    await h.settle();
    h.setPollResult(() => playerSnapshot({ state: PLAYER_STATE.ENDED, videoId: VID_A }));
    await h.controller.pollOnce();
    expect(h.ended).toEqual([]);

    const h2 = makeHarness();
    h2.controller.applySnapshot(playing(VID_A));
    await h2.settle();
    h2.setPollResult(() => playerSnapshot({ state: PLAYER_STATE.ENDED, videoId: VID_B }));
    await h2.controller.pollOnce();
    expect(h2.ended).toEqual([]);
  });
});

describe('PlayerController — error media', () => {
  it('dipetakan dari MediaError.code setelah grace, di-dedupe, dan dibersihkan saat hilang', async () => {
    const h = makeHarness();
    h.controller.applySnapshot(playing(VID_A));
    await h.settle();
    h.setPollResult(() =>
      playerSnapshot({ errorCode: 2, errorMessage: 'network', state: PLAYER_STATE.UNSTARTED }),
    );
    await h.controller.pollOnce();
    expect(h.errors).toEqual([]);
    h.advance(1_000);
    await h.controller.pollOnce();
    expect(h.errors).toEqual([]);
    h.advance(600);
    await h.controller.pollOnce();
    expect(h.errors).toEqual([
      { code: 2, message: 'Koneksi ke sumber video terputus saat memutar.', videoId: VID_A },
    ]);
    await h.controller.pollOnce();
    expect(h.errors).toHaveLength(1);

    h.setPollResult(() => playerSnapshot({ errorCode: null, errorMessage: null }));
    await h.controller.pollOnce();
    expect(h.errors).toEqual([
      { code: 2, message: 'Koneksi ke sumber video terputus saat memutar.', videoId: VID_A },
      null,
    ]);
  });

  it('mengabaikan kode 1 (aborted) dan memetakan kode 3/4', async () => {
    const aborted = makeHarness();
    aborted.controller.applySnapshot(playing(VID_A));
    await aborted.settle();
    aborted.setPollResult(() => playerSnapshot({ errorCode: 1 }));
    aborted.advance(5_000);
    await aborted.controller.pollOnce();
    expect(aborted.errors).toEqual([]);

    for (const [code, message] of [
      [3, 'Video gagal didekode oleh pemutar (berkas rusak atau tidak didukung).'],
      [4, 'Format video tidak didukung oleh pemutar.'],
    ] as const) {
      const h = makeHarness();
      h.controller.applySnapshot(playing(VID_A));
      await h.settle();
      h.setPollResult(() => playerSnapshot({ errorCode: code }));
      await h.controller.pollOnce();
      h.advance(1_500);
      await h.controller.pollOnce();
      expect(h.errors).toEqual([{ code, message, videoId: VID_A }]);
    }
  });

  it('perubahan kode error memulai ulang jendela tenggang', async () => {
    const h = makeHarness();
    h.controller.applySnapshot(playing(VID_A));
    await h.settle();
    h.setPollResult(() => playerSnapshot({ errorCode: 2 }));
    await h.controller.pollOnce();
    h.advance(1_000);
    h.setPollResult(() => playerSnapshot({ errorCode: 3 }));
    await h.controller.pollOnce();
    h.advance(1_000);
    await h.controller.pollOnce();
    expect(h.errors).toEqual([]);
    h.advance(600);
    await h.controller.pollOnce();
    expect(h.errors).toHaveLength(1);
    expect(h.errors[0]?.code).toBe(3);
  });

  it('error terkonfirmasi memblokir koreksi dan heartbeat memakai posisi sehat terakhir', async () => {
    const h = makeHarness();
    h.controller.applySnapshot(playing(VID_A));
    await h.settle();
    h.advance(3_000);
    h.setPollResult(() =>
      playerSnapshot({ state: PLAYER_STATE.PLAYING, currentTime: 40.5, videoId: VID_A }),
    );
    await h.controller.pollOnce();
    expect(h.controller.getPlaybackReport()).toEqual({
      videoId: VID_A,
      status: 'playing',
      positionSeconds: 40,
    });

    h.advance(1_000);
    h.setPollResult(() =>
      playerSnapshot({
        state: PLAYER_STATE.UNSTARTED,
        currentTime: 0,
        videoId: VID_A,
        errorCode: 2,
      }),
    );
    await h.controller.pollOnce();
    h.advance(1_500);
    await h.controller.pollOnce();
    expect(h.errors).toHaveLength(1);
    expect(h.controller.getPlaybackPosition()).toBeNull();
    expect(h.controller.getPlaybackReport()).toEqual({
      videoId: VID_A,
      status: 'paused',
      positionSeconds: 40,
    });

    const executedBefore = h.executed.length;
    for (let i = 0; i < 3; i += 1) {
      h.advance(10_000);
      h.setPollResult(() =>
        playerSnapshot({
          state: PLAYER_STATE.PLAYING,
          currentTime: 50 + i,
          videoId: VID_A,
          errorCode: 2,
        }),
      );
      await h.controller.pollOnce();
      expect(h.controller.getPlaybackReport()).toEqual({
        videoId: VID_A,
        status: 'paused',
        positionSeconds: 40,
      });
    }
    expect(h.executed.length).toBe(executedBefore);
    expect(h.resolveCalls).toEqual([VID_A]);

    h.setPollResult(() =>
      playerSnapshot({ state: PLAYER_STATE.PLAYING, currentTime: 50, videoId: VID_A }),
    );
    await h.controller.pollOnce();
    expect(h.errors.at(-1)).toBeNull();
    expect(h.controller.getPlaybackReport()).toEqual({
      videoId: VID_A,
      status: 'playing',
      positionSeconds: 50,
    });
  });

  it('reset membatalkan error yang belum terkonfirmasi', async () => {
    const h = makeHarness();
    h.controller.applySnapshot(playing(VID_A));
    await h.settle();
    h.setPollResult(() => playerSnapshot({ errorCode: 2 }));
    await h.controller.pollOnce();
    h.controller.reset();
    h.advance(5_000);
    await h.controller.pollOnce();
    expect(h.errors).toEqual([]);
  });
});

describe('PlayerController — posisi server basi & heartbeat', () => {
  const T0 = 100_000;

  function timedPlaying(
    videoId: string,
    positionSeconds: number,
    updatedAtMs: number,
    serverTimeMs: number,
  ): RoomSnapshot {
    return playing(
      videoId,
      { position_seconds: positionSeconds, updated_at: new Date(updatedAtMs).toISOString() },
      serverTimeMs,
      serverTimeMs,
    );
  }

  it('snapshot berulang dengan posisi basi tidak memundurkan video yang sedang playing', async () => {
    const h = makeHarness();
    let currentTime = 0;
    h.setPollResult(() =>
      playerSnapshot({ state: PLAYER_STATE.PLAYING, videoId: VID_A, currentTime }),
    );
    h.controller.applySnapshot(timedPlaying(VID_A, 0, T0, T0));
    await h.settle();
    await h.controller.pollOnce();

    currentTime = 10;
    h.advance(10_000);
    await h.controller.pollOnce();

    currentTime = 15;
    h.advance(5_000);
    h.controller.applySnapshot(timedPlaying(VID_A, 10, T0 + 10_000, T0 + 15_000));
    // Skrip load juga memuat `video.currentTime = target`, jadi cocokkan hanya seek numerik.
    expect(h.executed.filter((script) => /video\.currentTime = \d+;/.test(script))).toEqual([]);

    currentTime = 20;
    h.advance(5_000);
    await h.controller.pollOnce();

    currentTime = 30;
    h.advance(10_000);
    h.controller.applySnapshot(timedPlaying(VID_A, 20, T0 + 20_000, T0 + 30_000));
    expect(h.executed.filter((script) => /video\.currentTime = \d+;/.test(script))).toEqual([]);
  });

  it('perintah seek eksplisit dari server tetap memindahkan pemutar', async () => {
    const h = makeHarness();
    h.setPollResult(() =>
      playerSnapshot({ state: PLAYER_STATE.PLAYING, videoId: VID_A, currentTime: 10 }),
    );
    h.controller.applySnapshot(timedPlaying(VID_A, 10, T0, T0));
    await h.settle();
    await h.controller.pollOnce();

    h.advance(5_000);
    h.controller.applySnapshot(timedPlaying(VID_A, 90, T0 + 5_000, T0 + 5_000));
    expect(h.executed).toContain(buildCommandScript({ type: 'seek', positionSeconds: 90 }));
  });

  it('heartbeat tidak memakai posisi hasil poll lama tepat setelah seek', async () => {
    const h = makeHarness();
    h.setPollResult(() =>
      playerSnapshot({ state: PLAYER_STATE.PLAYING, videoId: VID_A, currentTime: 10 }),
    );
    h.controller.applySnapshot(timedPlaying(VID_A, 10, T0, T0));
    await h.settle();
    await h.controller.pollOnce();
    h.advance(5_000);
    h.controller.applySnapshot(timedPlaying(VID_A, 90, T0 + 5_000, T0 + 5_000));
    await h.controller.pollOnce();

    expect(h.controller.getPlaybackPosition()).toBeNull();
    expect(h.controller.getPlaybackReport()).toBeNull();
    h.advance(2_000);
    expect(h.controller.getPlaybackPosition()).toEqual({
      videoId: VID_A,
      positionSeconds: 10,
    });
  });

  it('melaporkan status dan posisi aktual saat playing maupun paused', async () => {
    const h = makeHarness();
    h.controller.applySnapshot(playing(VID_A));
    await h.settle();
    h.advance(3_000);
    h.setPollResult(() =>
      playerSnapshot({ state: PLAYER_STATE.PLAYING, videoId: VID_A, currentTime: 42.9 }),
    );
    await h.controller.pollOnce();
    expect(h.controller.getPlaybackReport()).toEqual({
      videoId: VID_A,
      status: 'playing',
      positionSeconds: 42,
    });

    h.advance(1_000);
    h.setPollResult(() =>
      playerSnapshot({ state: PLAYER_STATE.PAUSED, videoId: VID_A, currentTime: 55 }),
    );
    await h.controller.pollOnce();
    expect(h.controller.getPlaybackReport()).toEqual({
      videoId: VID_A,
      status: 'paused',
      positionSeconds: 55,
    });
  });

  it('tidak melaporkan apa pun sebelum snapshot, saat idle, atau setelah stop', async () => {
    const h = makeHarness();
    expect(h.controller.getPlaybackReport()).toBeNull();
    h.controller.applySnapshot(playing(VID_A));
    await h.settle();
    h.controller.applySnapshot(idle());
    expect(h.controller.getPlaybackReport()).toBeNull();
    h.controller.stop();
    h.controller.applySnapshot(playing(VID_B));
    expect(h.controller.getPlaybackReport()).toBeNull();
  });
});

describe('PlayerController — sinyal mulai audio', () => {
  it('mengirim sinyal segera saat audio mulai, bukan saat sumber masih disiapkan', async () => {
    const signals: PlaybackStatusReport[] = [];
    const h = makeHarness({ onPlaybackSignal: (report) => signals.push(report) });
    h.controller.applySnapshot(playing(VID_A, { confirmed_at: null }));
    await h.settle();
    expect(countScript(h, h.loadScript(VID_A, sourceUrl(VID_A), 0, true))).toBe(1);
    expect(signals).toEqual([]);

    h.setPollResult(() =>
      playerSnapshot({ state: PLAYER_STATE.PAUSED, videoId: VID_A, currentTime: 0.4 }),
    );
    await h.controller.pollOnce();
    expect(signals).toEqual([]);

    h.setPollResult(() =>
      playerSnapshot({ state: PLAYER_STATE.PLAYING, videoId: VID_A, currentTime: 0.9 }),
    );
    await h.controller.pollOnce();
    expect(signals).toEqual([
      { videoId: VID_A, status: 'playing', positionSeconds: 0 },
    ]);

    h.advance(1_000);
    h.setPollResult(() =>
      playerSnapshot({ state: PLAYER_STATE.PLAYING, videoId: VID_A, currentTime: 1.9 }),
    );
    await h.controller.pollOnce();
    expect(signals).toHaveLength(1);
  });

  it('mengirim posisi aktual setelah seek selesai (menunggu settle)', async () => {
    const signals: PlaybackStatusReport[] = [];
    const h = makeHarness({
      onPlaybackSignal: (report) => signals.push(report),
      positionSettleMs: 2_000,
    });
    h.controller.applySnapshot(playing(VID_A));
    await h.settle();
    h.setPollResult(() =>
      playerSnapshot({ state: PLAYER_STATE.PLAYING, videoId: VID_A, currentTime: 1 }),
    );
    await h.controller.pollOnce();
    signals.length = 0;

    h.advance(1_000);
    h.controller.applySnapshot(playing(VID_A, { position_seconds: 60 }));
    // Poll tepat setelah perintah seek masih boleh membawa posisi lama.
    await h.controller.pollOnce();
    expect(signals).toEqual([]);

    h.advance(2_500);
    h.setPollResult(() =>
      playerSnapshot({ state: PLAYER_STATE.PLAYING, videoId: VID_A, currentTime: 60.8 }),
    );
    await h.controller.pollOnce();
    expect(signals).toEqual([
      { videoId: VID_A, status: 'playing', positionSeconds: 60 },
    ]);

    h.advance(1_000);
    await h.controller.pollOnce();
    expect(signals).toHaveLength(1);
  });

  it('mengirim sinyal setelah perintah play meski snapshot sebelumnya masih playing', async () => {
    const signals: PlaybackStatusReport[] = [];
    const h = makeHarness({ onPlaybackSignal: (report) => signals.push(report) });
    h.controller.applySnapshot(playing(VID_A));
    await h.settle();
    h.advance(3_000);
    h.setPollResult(() =>
      playerSnapshot({ state: PLAYER_STATE.PLAYING, videoId: VID_A, currentTime: 5 }),
    );
    await h.controller.pollOnce();
    expect(signals).toEqual([{ videoId: VID_A, status: 'playing', positionSeconds: 5 }]);
    signals.length = 0;

    // Tablet pause lalu cepat play sebelum poll sempat melihat state paused.
    h.controller.applySnapshot(paused(VID_A, { position_seconds: 5 }));
    h.advance(500);
    h.controller.applySnapshot(playing(VID_A, { position_seconds: 5, confirmed_at: null }));
    h.setPollResult(() =>
      playerSnapshot({ state: PLAYER_STATE.PLAYING, videoId: VID_A, currentTime: 5.2 }),
    );
    await h.controller.pollOnce();
    expect(signals).toEqual([{ videoId: VID_A, status: 'playing', positionSeconds: 5 }]);
  });

  it('mengirim sinyal lagi saat sumber pulih setelah halaman pemutar dimuat ulang', async () => {
    const signals: PlaybackStatusReport[] = [];
    const h = makeHarness({ onPlaybackSignal: (report) => signals.push(report) });
    h.controller.applySnapshot(playing(VID_A, { confirmed_at: null }));
    await h.settle();
    h.advance(3_000);
    h.setPollResult(() =>
      playerSnapshot({ state: PLAYER_STATE.PLAYING, videoId: VID_A, currentTime: 12 }),
    );
    await h.controller.pollOnce();
    expect(signals).toEqual([{ videoId: VID_A, status: 'playing', positionSeconds: 12 }]);
    signals.length = 0;

    h.advance(3_500);
    h.setPollResult(() => ({ ready: false }));
    await h.controller.pollOnce();
    expect(countScript(h, h.loadScript(VID_A, sourceUrl(VID_A), 12, true))).toBe(1);
    expect(signals).toEqual([]);

    h.setPollResult(() =>
      playerSnapshot({ state: PLAYER_STATE.PLAYING, videoId: VID_A, currentTime: 12.3 }),
    );
    await h.controller.pollOnce();
    expect(signals).toEqual([{ videoId: VID_A, status: 'playing', positionSeconds: 12 }]);
  });
});

describe('PlayerController — siklus hidup & diagnostik', () => {
  it('reset membatalkan resolve yang terlambat dan bisa menerima snapshot baru', async () => {
    const h = makeHarness();
    const pending = deferred<ResolvedPlaybackSource>();
    h.setResolveHandler((videoId) =>
      videoId === VID_A ? pending.promise : Promise.resolve(resolvedSource(videoId)),
    );
    h.controller.applySnapshot(playing(VID_A));
    h.controller.reset();
    pending.resolve(resolvedSource(VID_A));
    await h.settle();
    expect(h.executed.filter((script) => script.includes('video.src'))).toEqual([]);

    h.controller.applySnapshot(playing(VID_B));
    await h.settle();
    expect(h.resolveCalls).toEqual([VID_A, VID_B]);
    expect(countScript(h, h.loadScript(VID_B, sourceUrl(VID_B), 0, true))).toBe(1);
  });

  it('stop menghentikan semua aksi dan mengabaikan resolve yang terlambat', async () => {
    const h = makeHarness();
    const pending = deferred<ResolvedPlaybackSource>();
    h.setResolveHandler(() => pending.promise);
    h.controller.applySnapshot(playing(VID_A));
    h.controller.stop();
    h.executed.length = 0;
    pending.resolve(resolvedSource(VID_A));
    await h.settle();
    h.controller.applySnapshot(playing(VID_B));
    await h.controller.pollOnce();
    expect(h.executed).toEqual([]);
    expect(h.resolveCalls).toEqual([VID_A]);
  });

  it('pollOnce tidak melempar saat executeJavaScript gagal', async () => {
    const h = makeHarness();
    h.setFailExecute(true);
    await expect(h.controller.pollOnce()).resolves.toBeUndefined();
  });

  it('mencatat sumber dan perintah ke log tanpa query tanda tangan', async () => {
    const h = makeHarness();
    h.controller.applySnapshot(playing(VID_A, { position_seconds: 12 }));
    await h.settle();
    expect(h.logs.some((line) => line.includes('[source] mulai video=aaaaaaaaaaa'))).toBe(true);
    expect(
      h.logs.some(
        (line) =>
          line.includes('[source] siap video=aaaaaaaaaaa') &&
          line.includes('mime=video/mp4') &&
          line.includes('expires=-') &&
          line.includes(`url=${SERVER}/api/local/room/playback/stream/${VID_A}`),
      ),
    ).toBe(true);
    expect(
      h.logs.some(
        (line) =>
          line.includes('perintah load video=aaaaaaaaaaa pos=12 autoplay=true') &&
          line.includes(`url=${SERVER}/api/local/room/playback/stream/${VID_A}`) &&
          line.includes('sumber=source'),
      ),
    ).toBe(true);
    expect(h.logs.some((line) => line.includes('signature=') || line.includes('sig-aaaaaaaaaaa'))).toBe(
      false,
    );

    h.setPollResult(() =>
      playerSnapshot({ state: PLAYER_STATE.PAUSED, currentTime: 12, videoId: VID_A }),
    );
    await h.controller.pollOnce();
    expect(
      h.logs.some(
        (line) => line.includes('perintah volume=70') && line.includes('sumber=pending-volume'),
      ),
    ).toBe(true);
    expect(
      h.logs.some((line) => line.includes('perintah play') && line.includes('sumber=reconcile')),
    ).toBe(true);
  });

  it('mencatat snapshot error media beserta pesannya', async () => {
    const h = makeHarness();
    h.controller.applySnapshot(playing(VID_A));
    await h.settle();
    h.setPollResult(() =>
      playerSnapshot({ errorCode: 2, errorMessage: 'decode gagal', state: PLAYER_STATE.UNSTARTED }),
    );
    await h.controller.pollOnce();
    expect(
      h.logs.some(
        (line) =>
          line.includes('snapshot') &&
          line.includes('error=2') &&
          line.includes('pesan="decode gagal"'),
      ),
    ).toBe(true);
  });
});
