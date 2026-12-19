import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_HEARTBEAT_INTERVAL_MS,
  RoomController,
  computeHeartbeatReport,
  isStaleRoomState,
  parseHeartbeatInterval,
  resolveRealtimeConfigFromEnv,
  type RealtimeHooks,
  type RealtimeLike,
  type RoomControllerOptions,
  type HeartbeatReport,
} from '../main/roomController';
import { BackendError, type RealtimeConfig } from '../main/backendClient';
import { BrandingLogoStore } from '../main/brandingLogo';
import type { ConnectionStatus, RealtimeStatus, RoomSnapshot } from '../shared/ipc';
import type { SessionWarning, StoredDevice } from '../shared/types';
import { createFakeTimers, flushPromises, makeRoomState } from './helpers';

const device: StoredDevice = {
  serverUrl: 'http://localhost:8080',
  deviceToken: 'dev_token_abcdefghijklmnop',
  deviceType: 'room_client',
  roomId: 'room-1',
  roomName: 'Ruang 1',
  siteName: 'Karaoke Harmoni',
  pairedAt: '2026-12-17T08:00:00.000Z',
};

interface FakeRealtime extends RealtimeLike {
  config: RealtimeConfig;
  hooks: RealtimeHooks;
  started: boolean;
  stopped: boolean;
}

function makeRealtimeFactory(instances: FakeRealtime[]) {
  return (config: RealtimeConfig, hooks: RealtimeHooks): RealtimeLike => {
    const rt: FakeRealtime = {
      config,
      hooks,
      started: false,
      stopped: false,
      start() {
        this.started = true;
      },
      stop() {
        this.stopped = true;
      },
      getStatus: () => 'disabled',
    };
    instances.push(rt);
    return rt;
  };
}

function createHarness(
  overrides: Partial<RoomControllerOptions> = {},
  clock: { value: number } = { value: 1_000_000 },
) {
  const timers = createFakeTimers();
  const client = {
    getRoomState: vi.fn(),
    broadcastingAuth: vi.fn(),
    fetchRealtimeConfig: vi.fn(async (): Promise<RealtimeConfig | null> => null),
    reportPlaybackState: vi.fn(async (_token: string, _report: HeartbeatReport) => undefined),
  };
  const snapshots: RoomSnapshot[] = [];
  const connections: Array<{ status: ConnectionStatus; error: string | null }> = [];
  const realtimes: RealtimeStatus[] = [];
  const warnings: SessionWarning[] = [];
  const realtimeInstances: FakeRealtime[] = [];
  const controller = new RoomController({
    client: client as unknown as RoomControllerOptions['client'],
    device,
    onSnapshot: (s) => snapshots.push(s),
    onConnection: (status, error) => connections.push({ status, error }),
    onRealtime: (r) => realtimes.push(r),
    onWarning: (w) => warnings.push(w),
    now: () => clock.value,
    setTimeoutFn: timers.setTimeoutFn,
    clearTimeoutFn: timers.clearTimeoutFn,
    resolveRealtimeConfig: async () => null,
    ...overrides,
  });
  return { controller, client, timers, snapshots, connections, realtimes, warnings, realtimeInstances, clock };
}

const playingState = () =>
  makeRoomState({
    playback: {
      status: 'playing',
      current_item: { youtube_video_id: 'dQw4w9WgXcQ', title: 'Lagu' },
      position_seconds: 10,
      volume: 70,
      updated_at: null,
    },
  });

describe('RoomController polling', () => {
  it('refresh boot mengirim snapshot, status online, lalu poll 15 detik', async () => {
    const h = createHarness();
    h.client.getRoomState.mockResolvedValue(makeRoomState());
    h.controller.start();
    expect(h.connections[0]).toEqual({ status: 'connecting', error: null });
    await flushPromises();
    expect(h.client.getRoomState).toHaveBeenCalledWith(device.deviceToken);
    expect(h.snapshots).toHaveLength(1);
    expect(h.snapshots[0]).toMatchObject({
      source: 'boot',
      state: { room: { id: 'room-1', name: 'Ruang 1' } },
    });
    expect(h.connections.at(-1)).toEqual({ status: 'online', error: null });
    expect(h.timers.nextEntry()?.ms).toBe(15_000);
    h.controller.stop();
  });

  it('gagal jaringan → offline dengan backoff 2s, 4s, lalu pulih online', async () => {
    const h = createHarness();
    h.client.getRoomState
      .mockRejectedValueOnce(new BackendError('network', 'Tidak dapat terhubung'))
      .mockRejectedValueOnce(new BackendError('network', 'Tidak dapat terhubung'))
      .mockResolvedValue(makeRoomState());
    h.controller.start();
    await flushPromises();
    expect(h.connections.at(-1)).toEqual({ status: 'offline', error: 'Tidak dapat terhubung' });
    expect(h.timers.runNext()?.ms).toBe(2000);
    await flushPromises();
    expect(h.connections.at(-1)?.status).toBe('offline');
    expect(h.timers.runNext()?.ms).toBe(4000);
    await flushPromises();
    expect(h.snapshots).toHaveLength(1);
    expect(h.connections.at(-1)).toEqual({ status: 'online', error: null });
    expect(h.timers.nextEntry()?.ms).toBe(15_000);
    h.controller.stop();
  });

  it('token ditolak → auth_error dengan jeda retry 30 detik', async () => {
    const h = createHarness();
    h.client.getRoomState.mockRejectedValueOnce(
      new BackendError('auth', 'Token perangkat ditolak Local Server.', 401),
    );
    h.controller.start();
    await flushPromises();
    expect(h.connections.at(-1)).toEqual({
      status: 'auth_error',
      error: 'Token perangkat ditolak Local Server.',
    });
    expect(h.timers.nextEntry()?.ms).toBe(30_000);
    h.controller.stop();
  });

  it('refresh bersamaan (inflight) tidak memanggil backend dua kali', async () => {
    const h = createHarness();
    let resolveState: ((value: ReturnType<typeof makeRoomState>) => void) | null = null;
    h.client.getRoomState.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveState = resolve;
        }),
    );
    h.controller.start();
    await h.controller.refresh('manual');
    expect(h.client.getRoomState).toHaveBeenCalledTimes(1);
    resolveState!(makeRoomState());
    await flushPromises();
    expect(h.snapshots).toHaveLength(1);
    h.controller.stop();
  });
});

describe('RoomController realtime', () => {
  it('membuat realtime untuk private-room.<id> dengan hook terhubung ke client', async () => {
    const config: RealtimeConfig = { key: 'k', wsUrl: 'ws://rt.test' };
    const instances: FakeRealtime[] = [];
    const h = createHarness({
      resolveRealtimeConfig: async () => config,
      createRealtime: makeRealtimeFactory(instances),
    });
    h.client.getRoomState.mockResolvedValue(makeRoomState());
    h.client.broadcastingAuth.mockResolvedValue({ auth: 'key:sig' });
    h.controller.start();
    await flushPromises();

    expect(instances).toHaveLength(1);
    expect(instances[0].started).toBe(true);
    expect(instances[0].config).toEqual(config);
    expect(instances[0].hooks.channelName).toBe('private-room.room-1');

    await expect(
      instances[0].hooks.authorize('123.456', 'private-room.room-1'),
    ).resolves.toBe('key:sig');
    expect(h.client.broadcastingAuth).toHaveBeenCalledWith(
      device.deviceToken,
      '123.456',
      'private-room.room-1',
    );
    h.controller.stop();
  });

  it('event room.state (dibungkus atau langsung) memperbarui snapshot dan warning diteruskan', async () => {
    const h = createHarness();
    h.client.getRoomState.mockResolvedValue(makeRoomState({ remaining_seconds: 500 }));
    h.controller.start();
    await flushPromises();

    h.controller.handleRealtimeEventForTest('room.state', {
      state: makeRoomState({ remaining_seconds: 400 }),
    });
    expect(h.snapshots.at(-1)?.source).toBe('realtime');
    expect(h.snapshots.at(-1)?.state.remaining_seconds).toBe(400);

    h.controller.handleRealtimeEventForTest('room.state', makeRoomState({ remaining_seconds: 300 }));
    expect(h.snapshots.at(-1)?.state.remaining_seconds).toBe(300);

    h.controller.handleRealtimeEventForTest('room.state', { room: {} });
    expect(h.snapshots).toHaveLength(3);

    h.controller.handleRealtimeEventForTest('session.warning', {
      remaining_seconds: 120,
      session_id: 'session-1',
    });
    expect(h.warnings).toEqual([{ remainingSeconds: 120, sessionId: 'session-1' }]);
    h.controller.stop();
  });

  it('onConnected memicu resync state lewat refresh realtime', async () => {
    const instances: FakeRealtime[] = [];
    const h = createHarness({
      resolveRealtimeConfig: async () => ({ key: 'k', wsUrl: 'ws://rt.test' }),
      createRealtime: makeRealtimeFactory(instances),
    });
    h.client.getRoomState
      .mockResolvedValueOnce(makeRoomState({ remaining_seconds: 100 }))
      .mockResolvedValueOnce(makeRoomState({ remaining_seconds: 200 }));
    h.controller.start();
    await flushPromises();
    h.clock.value += 1000;
    instances[0].hooks.onConnected();
    await flushPromises();
    expect(h.client.getRoomState).toHaveBeenCalledTimes(2);
    expect(h.snapshots.at(-1)).toMatchObject({ source: 'realtime' });
    expect(h.snapshots.at(-1)?.state.remaining_seconds).toBe(200);
    instances[0].hooks.onStatus('connected');
    expect(h.realtimes).toEqual(['connected']);
    h.controller.stop();
  });

  it('onRejected(4001) menghentikan realtime dan mengambil ulang konfigurasi dengan backoff', async () => {
    const instances: FakeRealtime[] = [];
    const h = createHarness({
      resolveRealtimeConfig: async () => ({ key: 'k', wsUrl: 'ws://rt.test' }),
      createRealtime: makeRealtimeFactory(instances),
    });
    h.client.getRoomState.mockResolvedValue(makeRoomState());
    h.controller.start();
    await flushPromises();
    expect(instances).toHaveLength(1);

    instances[0].hooks.onRejected(4001);
    expect(instances[0].stopped).toBe(true);
    const restart1 = h.timers.entries().find((e) => e.ms === 2000);
    expect(restart1).toBeDefined();
    h.timers.pending.delete(restart1!.id);
    restart1!.fn();
    await flushPromises();
    expect(instances).toHaveLength(2);
    expect(instances[1].started).toBe(true);

    instances[1].hooks.onRejected(4001);
    expect(h.timers.entries().find((e) => e.ms === 4000)).toBeDefined();
    h.controller.stop();
  });

  it('stop menghentikan realtime dan membersihkan semua timer', async () => {
    const instances: FakeRealtime[] = [];
    const h = createHarness({
      resolveRealtimeConfig: async () => ({ key: 'k', wsUrl: 'ws://rt.test' }),
      createRealtime: makeRealtimeFactory(instances),
    });
    h.client.getRoomState.mockResolvedValue(makeRoomState());
    h.controller.start();
    await flushPromises();
    h.controller.stop();
    expect(instances[0].stopped).toBe(true);
    expect(h.timers.pending.size).toBe(0);
    expect(h.realtimes.at(-1)).toBe('disabled');
    await h.controller.refresh('manual');
    expect(h.client.getRoomState).toHaveBeenCalledTimes(1);
  });

  it('jatuh ke fetchRealtimeConfig bila env tidak diisi dan bisa disabled', async () => {
    const prevKey = process.env.KARAOKE_REVERB_KEY;
    delete process.env.KARAOKE_REVERB_KEY;
    try {
      const instances: FakeRealtime[] = [];
      const h = createHarness({
        resolveRealtimeConfig: undefined,
        createRealtime: makeRealtimeFactory(instances),
      });
      h.client.getRoomState.mockResolvedValue(makeRoomState());
      h.client.fetchRealtimeConfig.mockResolvedValueOnce({ key: 'fk', wsUrl: 'ws://fk' });
      h.controller.start();
      await flushPromises();
      expect(h.client.fetchRealtimeConfig).toHaveBeenCalledWith(device.deviceToken);
      expect(instances).toHaveLength(1);
      expect(instances[0].config).toEqual({ key: 'fk', wsUrl: 'ws://fk' });
      h.controller.stop();

      const h2 = createHarness({ resolveRealtimeConfig: undefined });
      h2.client.getRoomState.mockResolvedValue(makeRoomState());
      h2.client.fetchRealtimeConfig.mockResolvedValueOnce(null);
      h2.controller.start();
      await flushPromises();
      expect(h2.realtimes).toContain('disabled');
      h2.controller.stop();
    } finally {
      if (prevKey === undefined) delete process.env.KARAOKE_REVERB_KEY;
      else process.env.KARAOKE_REVERB_KEY = prevKey;
    }
  });

  it('resolveRealtimeConfigFromEnv membaca KARAOKE_REVERB_KEY/URL', () => {
    expect(resolveRealtimeConfigFromEnv(device, {})).toBeNull();
    expect(resolveRealtimeConfigFromEnv(device, { KARAOKE_REVERB_KEY: '  ' })).toBeNull();
    expect(resolveRealtimeConfigFromEnv(device, { KARAOKE_REVERB_KEY: ' k ' })).toEqual({
      key: 'k',
      wsUrl: 'ws://localhost:8083',
    });
    expect(
      resolveRealtimeConfigFromEnv(device, {
        KARAOKE_REVERB_KEY: 'k',
        KARAOKE_REVERB_URL: 'wss://rt.example.com',
      }),
    ).toEqual({ key: 'k', wsUrl: 'wss://rt.example.com' });
  });
});

const timedState = (updatedAt: string | null, remaining: number) =>
  makeRoomState({
    remaining_seconds: remaining,
    playback: {
      status: 'playing',
      current_item: { youtube_video_id: 'dQw4w9WgXcQ', title: 'Lagu' },
      position_seconds: 10,
      volume: 70,
      updated_at: updatedAt,
    },
  });

describe('RoomController — urutan snapshot', () => {
  it('isStaleRoomState menolak updated_at lebih tua dan menerima sama/lebih baru/tanpa timestamp', () => {
    const previous = timedState('2026-12-18T10:00:10+07:00', 1);
    expect(isStaleRoomState(timedState('2026-12-18T10:00:09+07:00', 2), previous)).toBe(true);
    expect(isStaleRoomState(timedState('2026-12-18T10:00:10+07:00', 2), previous)).toBe(false);
    expect(isStaleRoomState(timedState('2026-12-18T10:00:11+07:00', 2), previous)).toBe(false);
    expect(isStaleRoomState(timedState(null, 2), previous)).toBe(false);
    expect(isStaleRoomState(previous, null)).toBe(false);
  });

  it('menolak snapshot poll atau realtime yang lebih tua dari snapshot terakhir', async () => {
    const h = createHarness();
    h.client.getRoomState.mockResolvedValue(timedState('2026-12-18T10:00:10+07:00', 100));
    h.controller.start();
    await flushPromises();
    expect(h.snapshots).toHaveLength(1);

    h.clock.value += 1_000;
    h.controller.handleRealtimeEventForTest(
      'room.state',
      timedState('2026-12-18T10:00:12+07:00', 200),
    );
    expect(h.snapshots).toHaveLength(2);
    expect(h.snapshots.at(-1)).toMatchObject({ source: 'realtime' });
    expect(h.snapshots.at(-1)?.state.remaining_seconds).toBe(200);

    h.controller.handleRealtimeEventForTest(
      'room.state',
      timedState('2026-12-18T10:00:11+07:00', 150),
    );
    expect(h.snapshots).toHaveLength(2);

    h.client.getRoomState.mockResolvedValueOnce(timedState('2026-12-18T10:00:11+07:00', 150));
    await h.controller.refresh('poll');
    expect(h.snapshots).toHaveLength(2);
    expect(h.controller.getLastState()?.remaining_seconds).toBe(200);

    h.client.getRoomState.mockResolvedValueOnce(timedState('2026-12-18T10:00:12+07:00', 250));
    await h.controller.refresh('poll');
    expect(h.snapshots).toHaveLength(3);
    expect(h.snapshots.at(-1)?.state.remaining_seconds).toBe(250);

    h.client.getRoomState.mockResolvedValueOnce(timedState(null, 300));
    await h.controller.refresh('poll');
    expect(h.snapshots).toHaveLength(4);
    expect(h.snapshots.at(-1)?.state.remaining_seconds).toBe(300);

    h.controller.stop();
  });
});

describe('heartbeat playback', () => {
  it('computeHeartbeatReport menghitung posisi berjalan dan menolak status non-aktif', () => {
    const state = playingState();
    expect(computeHeartbeatReport(state, 1_000_000, 1_005_500)).toEqual({
      status: 'playing',
      positionSeconds: 15,
      videoId: 'dQw4w9WgXcQ',
    });
    const paused = {
      ...state,
      playback: { ...state.playback, status: 'paused' as const },
    };
    expect(computeHeartbeatReport(paused, 1_000_000, 1_005_500)).toEqual({
      status: 'paused',
      positionSeconds: 10,
      videoId: 'dQw4w9WgXcQ',
    });
    expect(computeHeartbeatReport(makeRoomState(), 1_000_000, 1_001_000)).toBeNull();
    const ended = { ...state, playback: { ...state.playback, status: 'ended' as const } };
    expect(computeHeartbeatReport(ended, 1_000_000, 1_001_000)).toBeNull();
  });

  it('computeHeartbeatReport memakai umur posisi dari updated_at dan server_time', () => {
    const timed = makeRoomState({
      playback: {
        status: 'playing',
        current_item: { youtube_video_id: 'dQw4w9WgXcQ', title: 'Lagu' },
        position_seconds: 10,
        volume: 70,
        updated_at: '2026-12-17T08:00:00Z',
      },
      server_time: '2026-12-17T08:00:20Z',
    });
    expect(computeHeartbeatReport(timed, 5_000_000, 5_000_000)).toEqual({
      status: 'playing',
      positionSeconds: 30,
      videoId: 'dQw4w9WgXcQ',
    });
    expect(computeHeartbeatReport(timed, 5_000_000, 5_002_500)).toEqual({
      status: 'playing',
      positionSeconds: 32,
      videoId: 'dQw4w9WgXcQ',
    });
    const paused = {
      ...timed,
      playback: { ...timed.playback, status: 'paused' as const },
    };
    expect(computeHeartbeatReport(paused, 5_000_000, 5_002_500)).toEqual({
      status: 'paused',
      positionSeconds: 10,
      videoId: 'dQw4w9WgXcQ',
    });
  });

  it('parseHeartbeatInterval: default 10 dtk, 0/nilai tidak valid menonaktifkan', () => {
    expect(parseHeartbeatInterval(undefined)).toBe(DEFAULT_HEARTBEAT_INTERVAL_MS);
    expect(parseHeartbeatInterval('')).toBe(DEFAULT_HEARTBEAT_INTERVAL_MS);
    expect(parseHeartbeatInterval('   ')).toBe(DEFAULT_HEARTBEAT_INTERVAL_MS);
    expect(parseHeartbeatInterval('0')).toBe(0);
    expect(parseHeartbeatInterval('-3')).toBe(0);
    expect(parseHeartbeatInterval('abc')).toBe(0);
    expect(parseHeartbeatInterval('5')).toBe(10_000);
    expect(parseHeartbeatInterval('30')).toBe(30_000);
  });

  it('maybeSendHeartbeat hanya mengirim saat interval tercapai', async () => {
    const h = createHarness({ heartbeatIntervalMs: 10_000 });
    h.client.getRoomState.mockResolvedValue(playingState());
    h.controller.start();
    await flushPromises();
    expect(h.client.reportPlaybackState).toHaveBeenCalledTimes(1);
    expect(h.client.reportPlaybackState.mock.calls[0][1]).toMatchObject({
      status: 'playing',
      videoId: 'dQw4w9WgXcQ',
    });

    h.clock.value += 5_000;
    await h.controller.refresh('manual');
    expect(h.client.reportPlaybackState).toHaveBeenCalledTimes(1);

    h.clock.value += 6_000;
    await h.controller.refresh('manual');
    expect(h.client.reportPlaybackState).toHaveBeenCalledTimes(2);
    expect(h.client.reportPlaybackState).toHaveBeenCalledWith(
      device.deviceToken,
      expect.objectContaining({ status: 'playing' }),
    );
    h.controller.stop();
  });

  it('heartbeat aktif secara default tiap 10 dtk dan bisa dinonaktifkan eksplisit', async () => {
    const h = createHarness();
    h.client.getRoomState.mockResolvedValue(playingState());
    h.controller.start();
    await flushPromises();
    expect(h.client.reportPlaybackState).toHaveBeenCalledTimes(1);

    h.clock.value += 5_000;
    await h.controller.refresh('manual');
    expect(h.client.reportPlaybackState).toHaveBeenCalledTimes(1);

    h.clock.value += 6_000;
    await h.controller.refresh('manual');
    expect(h.client.reportPlaybackState).toHaveBeenCalledTimes(2);
    h.controller.stop();

    const h2 = createHarness({ heartbeatIntervalMs: 0 });
    h2.client.getRoomState.mockResolvedValue(playingState());
    h2.controller.start();
    await flushPromises();
    expect(h2.client.reportPlaybackState).not.toHaveBeenCalled();
    h2.controller.stop();
  });

  it('memakai posisi aktual pemutar bila video cocok, fallback ke posisi state bila tidak', async () => {
    const h = createHarness({
      getPlayerReport: () => ({
        videoId: 'dQw4w9WgXcQ',
        status: 'playing',
        positionSeconds: 42.9,
      }),
    });
    h.client.getRoomState.mockResolvedValue(playingState());
    h.controller.start();
    await flushPromises();
    expect(h.client.reportPlaybackState).toHaveBeenCalledWith(
      device.deviceToken,
      expect.objectContaining({ positionSeconds: 42, videoId: 'dQw4w9WgXcQ' }),
    );
    h.controller.stop();

    const h2 = createHarness({
      getPlayerReport: () => ({
        videoId: 'video-lain',
        status: 'playing',
        positionSeconds: 99,
      }),
    });
    h2.client.getRoomState.mockResolvedValue(playingState());
    h2.controller.start();
    await flushPromises();
    expect(h2.client.reportPlaybackState).toHaveBeenCalledWith(
      device.deviceToken,
      expect.objectContaining({ positionSeconds: 10, videoId: 'dQw4w9WgXcQ' }),
    );
    h2.controller.stop();
  });

  it('melaporkan status aktual pemutar (paused saat error), bukan echo status server', async () => {
    const h = createHarness({
      getPlayerReport: () => ({
        videoId: 'dQw4w9WgXcQ',
        status: 'paused',
        positionSeconds: 40,
      }),
      onLog: () => undefined,
    });
    h.client.getRoomState.mockResolvedValue(playingState());
    h.controller.start();
    await flushPromises();
    expect(h.client.reportPlaybackState).toHaveBeenCalledWith(device.deviceToken, {
      status: 'paused',
      positionSeconds: 40,
      videoId: 'dQw4w9WgXcQ',
    });
    h.controller.stop();
  });

  it('mencatat laporan heartbeat beserta sumbernya', async () => {
    const logs: string[] = [];
    const h = createHarness({
      getPlayerReport: () => ({
        videoId: 'dQw4w9WgXcQ',
        status: 'paused',
        positionSeconds: 40,
      }),
      onLog: (message) => logs.push(message),
    });
    h.client.getRoomState.mockResolvedValue(playingState());
    h.controller.start();
    await flushPromises();
    expect(
      logs.some(
        (line) =>
          line.includes('status=paused') &&
          line.includes('pos=40') &&
          line.includes('sumber=player'),
      ),
    ).toBe(true);
    h.controller.stop();
  });

  it('kegagalan heartbeat tidak menghentikan controller', async () => {
    const h = createHarness({ heartbeatIntervalMs: 10_000 });
    h.client.getRoomState.mockResolvedValue(playingState());
    h.client.reportPlaybackState.mockRejectedValue(new Error('jaringan putus'));
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    try {
      h.controller.start();
      await flushPromises();
      expect(h.client.reportPlaybackState).toHaveBeenCalledTimes(1);
      expect(h.snapshots).toHaveLength(1);
    } finally {
      logSpy.mockRestore();
      h.controller.stop();
    }
  });

  it('computeHeartbeatReport menahan posisi dan melaporkan paused saat playing belum dikonfirmasi', () => {
    const state = makeRoomState({
      playback: {
        status: 'playing',
        current_item: { youtube_video_id: 'dQw4w9WgXcQ', title: 'Lagu' },
        position_seconds: 4,
        volume: 70,
        updated_at: '2026-12-18T10:00:00Z',
        confirmed_at: null,
      },
      server_time: '2026-12-18T10:00:20Z',
    });
    expect(computeHeartbeatReport(state, 1_000_000, 1_010_000)).toEqual({
      status: 'paused',
      positionSeconds: 4,
      videoId: 'dQw4w9WgXcQ',
    });
  });

  it('computeHeartbeatReport memakai confirmed_at sebagai jangkar menggantikan updated_at', () => {
    const state = makeRoomState({
      playback: {
        status: 'playing',
        current_item: { youtube_video_id: 'dQw4w9WgXcQ', title: 'Lagu' },
        position_seconds: 10,
        volume: 70,
        updated_at: '2026-12-18T10:00:00Z',
        confirmed_at: '2026-12-18T10:00:10Z',
      },
      server_time: '2026-12-18T10:00:15Z',
    });
    expect(computeHeartbeatReport(state, 1_000_000, 1_002_000)).toEqual({
      status: 'playing',
      positionSeconds: 17,
      videoId: 'dQw4w9WgXcQ',
    });
  });

  it('reportPlaybackNow mengirim laporan segera dan menggeser jadwal heartbeat', async () => {
    const h = createHarness({ heartbeatIntervalMs: 10_000 });
    h.client.getRoomState.mockResolvedValue(playingState());
    h.controller.start();
    await flushPromises();
    expect(h.client.reportPlaybackState).toHaveBeenCalledTimes(1);

    h.clock.value += 3_000;
    h.controller.reportPlaybackNow({
      videoId: 'dQw4w9WgXcQ',
      status: 'playing',
      positionSeconds: 3.7,
    });
    expect(h.client.reportPlaybackState).toHaveBeenCalledTimes(2);
    expect(h.client.reportPlaybackState).toHaveBeenLastCalledWith(device.deviceToken, {
      status: 'playing',
      positionSeconds: 3,
      videoId: 'dQw4w9WgXcQ',
    });

    h.clock.value += 5_000;
    await h.controller.refresh('manual');
    expect(h.client.reportPlaybackState).toHaveBeenCalledTimes(2);

    h.clock.value += 6_000;
    await h.controller.refresh('manual');
    expect(h.client.reportPlaybackState).toHaveBeenCalledTimes(3);
    h.controller.stop();

    const h2 = createHarness({ heartbeatIntervalMs: 0 });
    h2.controller.reportPlaybackNow({
      videoId: 'dQw4w9WgXcQ',
      status: 'playing',
      positionSeconds: 1,
    });
    expect(h2.client.reportPlaybackState).not.toHaveBeenCalled();
    h2.controller.stop();
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});


describe('RoomController — logo branding', () => {
  const stateWithLogo = (logoUrl: string | null) =>
    makeRoomState({
      branding: { site_name: 'Karaoke Harmoni', logo_url: logoUrl },
    });

  it('menyertakan logo di snapshot, cache per versi, dan clear saat logo_url kosong', async () => {
    const fetchBrandingLogo = vi.fn(async (url: string) => ({
      mimeType: 'image/png',
      dataUrl: `data:image/png;base64,${Buffer.from(url).toString('base64')}`,
    }));
    const store = new BrandingLogoStore({ client: { fetchBrandingLogo } });
    const h = createHarness({ brandingLogo: store });
    h.client.getRoomState.mockResolvedValue(stateWithLogo('/api/local/branding/logo?v=v1'));
    h.controller.start();
    await flushPromises();

    expect(fetchBrandingLogo).toHaveBeenCalledTimes(1);
    expect(h.snapshots).toHaveLength(2);
    expect(h.snapshots[0].brandingLogo).toBeNull();
    expect(h.snapshots.at(-1)?.brandingLogo?.version).toBe('v1');
    expect(h.snapshots.at(-1)?.brandingLogo?.dataUrl).toMatch(/^data:image\/png;base64,/);

    await h.controller.refresh('poll');
    await flushPromises();
    expect(fetchBrandingLogo).toHaveBeenCalledTimes(1);
    expect(h.snapshots.at(-1)?.brandingLogo?.version).toBe('v1');

    h.controller.handleRealtimeEventForTest(
      'room.state',
      stateWithLogo('/api/local/branding/logo?v=v2'),
    );
    await flushPromises();
    expect(fetchBrandingLogo).toHaveBeenCalledTimes(2);
    expect(h.snapshots.at(-1)?.brandingLogo?.version).toBe('v2');

    h.controller.handleRealtimeEventForTest('room.state', stateWithLogo(''));
    await flushPromises();
    expect(h.snapshots.at(-1)?.brandingLogo).toBeNull();
    expect(store.get('/api/local/branding/logo?v=v2')).toBeNull();
    h.controller.stop();
  });

  it('gagal fetch tidak mengganggu polling/online dan retry menunggu 20 detik', async () => {
    const clock = { value: 1_000_000 };
    const fetchBrandingLogo = vi.fn(async () => null);
    const store = new BrandingLogoStore({
      client: { fetchBrandingLogo },
      now: () => clock.value,
    });
    const h = createHarness({ brandingLogo: store }, clock);
    h.client.getRoomState.mockResolvedValue(stateWithLogo('/api/local/branding/logo?v=v1'));
    h.controller.start();
    await flushPromises();

    expect(fetchBrandingLogo).toHaveBeenCalledTimes(1);
    expect(h.connections.at(-1)).toEqual({ status: 'online', error: null });
    expect(h.snapshots.at(-1)?.brandingLogo).toBeNull();
    expect(h.snapshots.at(-1)?.state.branding?.logo_url).toBe(
      '/api/local/branding/logo?v=v1',
    );

    await h.controller.refresh('poll');
    await flushPromises();
    expect(fetchBrandingLogo).toHaveBeenCalledTimes(1);
    expect(h.connections.at(-1)?.status).toBe('online');

    h.clock.value += 19_999;
    await h.controller.refresh('poll');
    await flushPromises();
    expect(fetchBrandingLogo).toHaveBeenCalledTimes(1);

    h.clock.value += 1;
    await h.controller.refresh('poll');
    await flushPromises();
    expect(fetchBrandingLogo).toHaveBeenCalledTimes(2);
    expect(h.connections.at(-1)?.status).toBe('online');
    h.controller.stop();
  });

  it('kembali ke versi lama setelah versi baru gagal dimuat memicu fetch ulang', async () => {
    const fetchBrandingLogo = vi
      .fn<(url: string) => Promise<{ mimeType: string; dataUrl: string } | null>>()
      .mockResolvedValueOnce({ mimeType: 'image/png', dataUrl: 'data:image/png;base64,VjE=' })
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ mimeType: 'image/png', dataUrl: 'data:image/png;base64,VjE=' });
    const store = new BrandingLogoStore({ client: { fetchBrandingLogo } });
    const h = createHarness({ brandingLogo: store });
    const v1 = '/api/local/branding/logo?v=v1';
    const v2 = '/api/local/branding/logo?v=v2';

    h.client.getRoomState.mockResolvedValueOnce(stateWithLogo(v1));
    h.controller.start();
    await flushPromises();
    expect(h.snapshots.at(-1)?.brandingLogo?.version).toBe('v1');

    h.controller.handleRealtimeEventForTest('room.state', stateWithLogo(v2));
    await flushPromises();
    expect(h.snapshots.at(-1)?.brandingLogo).toBeNull();

    h.controller.handleRealtimeEventForTest('room.state', stateWithLogo(v1));
    await flushPromises();
    expect(fetchBrandingLogo).toHaveBeenCalledTimes(3);
    expect(h.snapshots.at(-1)?.brandingLogo?.version).toBe('v1');
    h.controller.stop();
  });

  it('dedupe fetch in-flight untuk versi sama dan hanya mengirim satu snapshot berlogo', async () => {
    let resolveFetch!: (value: { mimeType: string; dataUrl: string } | null) => void;
    const fetchBrandingLogo = vi.fn(
      () =>
        new Promise<{ mimeType: string; dataUrl: string } | null>((resolve) => {
          resolveFetch = resolve;
        }),
    );
    const store = new BrandingLogoStore({ client: { fetchBrandingLogo } });
    const h = createHarness({ brandingLogo: store });
    h.client.getRoomState.mockResolvedValue(stateWithLogo('/api/local/branding/logo?v=v1'));
    h.controller.start();
    await flushPromises();
    h.controller.handleRealtimeEventForTest(
      'room.state',
      stateWithLogo('/api/local/branding/logo?v=v1'),
    );
    expect(fetchBrandingLogo).toHaveBeenCalledTimes(1);

    resolveFetch({ mimeType: 'image/png', dataUrl: 'data:image/png;base64,QUJD' });
    await flushPromises();
    const withLogo = h.snapshots.filter((s) => s.brandingLogo);
    expect(withLogo).toHaveLength(1);
    expect(withLogo[0].brandingLogo?.version).toBe('v1');
    expect(h.snapshots.at(-1)?.brandingLogo?.version).toBe('v1');
    h.controller.stop();
  });
});
