import { describe, expect, it } from 'vitest';
import {
  derivePlaybackCommands,
  MAX_POSITION_AGE_SECONDS,
  playbackAgeSeconds,
  playbackAwaitingConfirmation,
  toPlaybackView,
  type DeriveContext,
  type PlaybackView,
} from '../shared/playback';
import type { PlaybackState } from '../shared/types';

function view(overrides: Partial<PlaybackView> = {}): PlaybackView {
  return {
    status: 'idle',
    videoId: null,
    positionSeconds: 0,
    volume: 70,
    ...overrides,
  };
}

describe('toPlaybackView', () => {
  it('mengembalikan null untuk playback null/undefined', () => {
    expect(toPlaybackView(null)).toBeNull();
    expect(toPlaybackView(undefined)).toBeNull();
  });

  it('memetakan item aktif, membulatkan volume, dan menjaga posisi >= 0', () => {
    const playback: PlaybackState = {
      status: 'playing',
      current_item: { youtube_video_id: 'dQw4w9WgXcQ', title: 'Lagu' },
      position_seconds: 12.9,
      volume: 150,
    };
    expect(toPlaybackView(playback)).toEqual({
      status: 'playing',
      videoId: 'dQw4w9WgXcQ',
      positionSeconds: 12.9,
      volume: 100,
    });
  });

  it('videoId null bila tidak ada current_item', () => {
    const result = toPlaybackView({
      status: 'idle',
      current_item: null,
      position_seconds: -5,
      volume: -10,
    });
    expect(result).toEqual({
      status: 'idle',
      videoId: null,
      positionSeconds: 0,
      volume: 0,
    });
  });

  it('menambahkan umur posisi saat playing memakai updated_at dan server_time', () => {
    const playback: PlaybackState = {
      status: 'playing',
      current_item: { youtube_video_id: 'dQw4w9WgXcQ', title: 'Lagu' },
      position_seconds: 30,
      volume: 70,
      updated_at: '2026-12-17T10:00:00.000Z',
    };
    const serverTime = '2026-12-17T10:00:08.000Z';
    expect(toPlaybackView(playback, serverTime)?.positionSeconds).toBe(38);
    expect(toPlaybackView({ ...playback, status: 'paused' }, serverTime)?.positionSeconds).toBe(30);
    expect(toPlaybackView(playback)?.positionSeconds).toBe(30);
  });

  it('snapshot playing yang sangat basi tidak menghasilkan posisi ekstrem', () => {
    const playback: PlaybackState = {
      status: 'playing',
      current_item: { youtube_video_id: 'dQw4w9WgXcQ', title: 'Lagu' },
      position_seconds: 45,
      volume: 70,
      updated_at: '2026-12-17T07:00:00.000Z',
    };
    const serverTime = '2026-12-17T10:00:00.000Z';
    expect(toPlaybackView(playback, serverTime)?.positionSeconds).toBe(
      45 + MAX_POSITION_AGE_SECONDS,
    );
  });

  it('tidak mengekstrapolasi posisi saat playing belum dikonfirmasi (confirmed_at null)', () => {
    const playback: PlaybackState = {
      status: 'playing',
      current_item: { youtube_video_id: 'dQw4w9WgXcQ', title: 'Lagu' },
      position_seconds: 2,
      volume: 70,
      updated_at: '2026-12-18T10:00:00.000Z',
      confirmed_at: null,
    };
    expect(playbackAwaitingConfirmation(playback)).toBe(true);
    expect(playbackAwaitingConfirmation({ ...playback, confirmed_at: '2026-12-18T10:00:00.000Z' })).toBe(false);
    expect(playbackAwaitingConfirmation({ ...playback, confirmed_at: undefined })).toBe(false);
    expect(playbackAwaitingConfirmation({ ...playback, status: 'paused' })).toBe(false);
    expect(toPlaybackView(playback, '2026-12-18T10:00:15.000Z')).toEqual({
      status: 'playing',
      videoId: 'dQw4w9WgXcQ',
      positionSeconds: 2,
      volume: 70,
      awaitingConfirmation: true,
    });
  });

  it('memakai confirmed_at sebagai jangkar ekstrapolasi menggantikan updated_at', () => {
    const playback: PlaybackState = {
      status: 'playing',
      current_item: { youtube_video_id: 'dQw4w9WgXcQ', title: 'Lagu' },
      position_seconds: 10,
      volume: 70,
      updated_at: '2026-12-18T10:00:00.000Z',
      confirmed_at: '2026-12-18T10:00:06.000Z',
    };
    const serverTime = '2026-12-18T10:00:08.000Z';
    expect(toPlaybackView(playback, serverTime)).toEqual({
      status: 'playing',
      videoId: 'dQw4w9WgXcQ',
      positionSeconds: 12,
      volume: 70,
    });
  });
});

describe('playbackAgeSeconds', () => {
  it('menghitung umur posisi dan menolak nilai tidak valid', () => {
    expect(
      playbackAgeSeconds('2026-12-17T10:00:00.000Z', '2026-12-17T10:00:05.000Z'),
    ).toBe(5);
    expect(playbackAgeSeconds(null, '2026-12-17T10:00:05.000Z')).toBe(0);
    expect(playbackAgeSeconds('2026-12-17T10:00:00.000Z', undefined)).toBe(0);
    expect(playbackAgeSeconds('bukan tanggal', '2026-12-17T10:00:05.000Z')).toBe(0);
    expect(
      playbackAgeSeconds('2026-12-17T10:00:05.000Z', '2026-12-17T10:00:00.000Z'),
    ).toBe(0);
  });

  it('membatasi umur posisi pada MAX_POSITION_AGE_SECONDS', () => {
    expect(MAX_POSITION_AGE_SECONDS).toBe(60);
    expect(
      playbackAgeSeconds('2026-12-17T07:00:00.000Z', '2026-12-17T10:00:00.000Z'),
    ).toBe(MAX_POSITION_AGE_SECONDS);
  });
});

describe('derivePlaybackCommands', () => {
  it('memuat video baru saat pertama kali dan mengirim volume', () => {
    const next = view({ status: 'playing', videoId: 'dQw4w9WgXcQ', positionSeconds: 5, volume: 80 });
    expect(derivePlaybackCommands(null, next)).toEqual([
      { type: 'load', videoId: 'dQw4w9WgXcQ', positionSeconds: 5, autoplay: true },
      { type: 'volume', volume: 80 },
    ]);
  });

  it('cue tanpa autoplay bila status belum playing', () => {
    const next = view({ status: 'paused', videoId: 'dQw4w9WgXcQ', positionSeconds: 30, volume: 70 });
    expect(derivePlaybackCommands(null, next)).toEqual([
      { type: 'load', videoId: 'dQw4w9WgXcQ', positionSeconds: 30, autoplay: false },
      { type: 'volume', volume: 70 },
    ]);
  });

  it('memuat video baru tanpa volume bila volume sama, dan hentikan saat video dikosongkan', () => {
    const prev = view({ status: 'playing', videoId: 'aaaaaaaaaaa', positionSeconds: 10, volume: 70 });
    const next = view({ status: 'idle', videoId: 'bbbbbbbbbbb', positionSeconds: 0, volume: 70 });
    expect(derivePlaybackCommands(prev, next)).toEqual([
      { type: 'load', videoId: 'bbbbbbbbbbb', positionSeconds: 0, autoplay: false },
    ]);
    expect(derivePlaybackCommands(prev, view({ status: 'idle', videoId: null }))).toEqual([
      { type: 'clear' },
    ]);
    expect(derivePlaybackCommands(prev, null)).toEqual([{ type: 'clear' }]);
    expect(derivePlaybackCommands(view(), null)).toEqual([]);
  });

  it('mengirim clear saat current_item hilang dari state idle', () => {
    const prev = toPlaybackView({
      status: 'playing',
      current_item: { youtube_video_id: 'dQw4w9WgXcQ', title: 'Lagu' },
      position_seconds: 12,
      volume: 70,
    });
    const next = toPlaybackView({
      status: 'idle',
      current_item: null,
      position_seconds: 0,
      volume: 70,
    });
    expect(derivePlaybackCommands(prev, next)).toEqual([{ type: 'clear' }]);
  });

  it('mengubah volume saja', () => {
    const prev = view({ status: 'playing', videoId: 'dQw4w9WgXcQ', positionSeconds: 10, volume: 70 });
    const next = view({ status: 'playing', videoId: 'dQw4w9WgXcQ', positionSeconds: 10, volume: 50 });
    expect(derivePlaybackCommands(prev, next, { prevObservedAtMs: 0, nextObservedAtMs: 0 })).toEqual(
      [{ type: 'volume', volume: 50 }],
    );
  });

  it('play dari paused tanpa drift tidak mengirim seek', () => {
    const prev = view({ status: 'paused', videoId: 'dQw4w9WgXcQ', positionSeconds: 20, volume: 70 });
    const next = view({ status: 'playing', videoId: 'dQw4w9WgXcQ', positionSeconds: 20, volume: 70 });
    expect(derivePlaybackCommands(prev, next)).toEqual([{ type: 'play' }]);
  });

  it('play dari paused dengan drift mengirim seek lalu play', () => {
    const prev = view({ status: 'paused', videoId: 'dQw4w9WgXcQ', positionSeconds: 20, volume: 70 });
    const next = view({ status: 'playing', videoId: 'dQw4w9WgXcQ', positionSeconds: 45, volume: 70 });
    expect(derivePlaybackCommands(prev, next)).toEqual([
      { type: 'seek', positionSeconds: 45 },
      { type: 'play' },
    ]);
  });

  it('pause dari playing mengirim pause dan seek bila posisi melenceng jauh', () => {
    const prev = view({ status: 'playing', videoId: 'dQw4w9WgXcQ', positionSeconds: 20, volume: 70 });
    const near = view({ status: 'paused', videoId: 'dQw4w9WgXcQ', positionSeconds: 21, volume: 70 });
    expect(derivePlaybackCommands(prev, near)).toEqual([{ type: 'pause' }]);
    const far = view({ status: 'paused', videoId: 'dQw4w9WgXcQ', positionSeconds: 50, volume: 70 });
    expect(derivePlaybackCommands(prev, far)).toEqual([
      { type: 'pause' },
      { type: 'seek', positionSeconds: 50 },
    ]);
  });

  it('saat playing, seek hanya bila drift melebihi ambang terhadap elapsed waktu', () => {
    const prev = view({ status: 'playing', videoId: 'dQw4w9WgXcQ', positionSeconds: 20, volume: 70 });
    const onTime = view({ status: 'playing', videoId: 'dQw4w9WgXcQ', positionSeconds: 30, volume: 70 });
    const ctx: DeriveContext = { prevObservedAtMs: 0, nextObservedAtMs: 10_000 };
    expect(derivePlaybackCommands(prev, onTime, ctx)).toEqual([]);

    const drifted = view({ status: 'playing', videoId: 'dQw4w9WgXcQ', positionSeconds: 45, volume: 70 });
    expect(derivePlaybackCommands(prev, drifted, ctx)).toEqual([
      { type: 'seek', positionSeconds: 45 },
    ]);
  });

  it('echo position dari heartbeat sendiri tidak memicu seek berulang', () => {
    const ctx: DeriveContext = {
      prevObservedAtMs: 1_000,
      nextObservedAtMs: 2_000,
      lastApplied: { videoId: 'dQw4w9WgXcQ', positionSeconds: 30, appliedAtMs: 2_000 },
      echoWindowSeconds: 4,
    };
    const prev = view({ status: 'playing', videoId: 'dQw4w9WgXcQ', positionSeconds: 29, volume: 70 });
    const echoed = view({ status: 'playing', videoId: 'dQw4w9WgXcQ', positionSeconds: 31, volume: 70 });
    expect(derivePlaybackCommands(prev, echoed, ctx)).toEqual([]);

    const lateCtx: DeriveContext = { ...ctx, nextObservedAtMs: 10_000 };
    const far = view({ status: 'playing', videoId: 'dQw4w9WgXcQ', positionSeconds: 32, volume: 70 });
    expect(derivePlaybackCommands(prev, far, lateCtx)).toEqual([
      { type: 'seek', positionSeconds: 32 },
    ]);
  });

  it('status idle/paused dengan posisi berubah jauh melakukan seek', () => {
    const prev = view({ status: 'paused', videoId: 'dQw4w9WgXcQ', positionSeconds: 20, volume: 70 });
    const next = view({ status: 'paused', videoId: 'dQw4w9WgXcQ', positionSeconds: 20.5, volume: 70 });
    expect(derivePlaybackCommands(prev, next)).toEqual([]);
    const far = view({ status: 'idle', videoId: 'dQw4w9WgXcQ', positionSeconds: 10, volume: 70 });
    expect(derivePlaybackCommands(prev, far)).toEqual([{ type: 'seek', positionSeconds: 10 }]);
  });

  it('transisi belum terkonfirmasi ke terkonfirmasi tidak memicu seek mundur setelah penyiapan lama', () => {
    const pending = toPlaybackView(
      {
        status: 'playing',
        current_item: { youtube_video_id: 'dQw4w9WgXcQ', title: 'Lagu' },
        position_seconds: 0,
        volume: 70,
        updated_at: '2026-12-18T10:00:00.000Z',
        confirmed_at: null,
      },
      '2026-12-18T10:00:00.000Z',
    );
    const confirmed = toPlaybackView(
      {
        status: 'playing',
        current_item: { youtube_video_id: 'dQw4w9WgXcQ', title: 'Lagu' },
        position_seconds: 0,
        volume: 70,
        updated_at: '2026-12-18T10:00:06.000Z',
        confirmed_at: '2026-12-18T10:00:06.000Z',
      },
      '2026-12-18T10:00:06.000Z',
    );
    expect(pending?.awaitingConfirmation).toBe(true);
    expect(pending?.positionSeconds).toBe(0);
    expect(confirmed?.awaitingConfirmation).toBeUndefined();
    expect(
      derivePlaybackCommands(pending, confirmed, {
        prevObservedAtMs: 0,
        nextObservedAtMs: 6_000,
      }),
    ).toEqual([]);
  });

  it('snapshot belum terkonfirmasi yang tiba saat audio sudah berjalan tidak memundurkan posisi', () => {
    const prev = view({
      status: 'playing',
      videoId: 'dQw4w9WgXcQ',
      positionSeconds: 30,
      volume: 70,
    });
    const stale = {
      ...view({
        status: 'playing',
        videoId: 'dQw4w9WgXcQ',
        positionSeconds: 0,
        volume: 70,
      }),
      awaitingConfirmation: true,
    };
    expect(
      derivePlaybackCommands(prev, stale, { prevObservedAtMs: 0, nextObservedAtMs: 1_000 }),
    ).toEqual([]);
  });
});
