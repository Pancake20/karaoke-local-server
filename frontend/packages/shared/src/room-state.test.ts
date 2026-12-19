import { describe, expect, it } from 'vitest';
import {
  buildPlaybackCommand,
  canControlPlayback,
  clampVolume,
  initialRoomViewState,
  isTabletLocked,
  playbackAwaitingConfirmation,
  playbackIsPlaying,
  roomViewReducer,
  stepVolume,
} from './room-state';
import { activeQueue, canRemoveQueueItem, nextQueueItem, sortQueue } from './queue';
import type { LicenseInfo, QueueItem, RoomState } from './types';

const license: LicenseInfo = {
  site_code: 'karaoke-harmoni',
  site_name: 'Karaoke Harmoni',
  status: 'active',
  max_rooms: 6,
  issued_at: '2026-12-11T10:00:00+07:00',
  expires_at: '2027-01-10T10:00:00+07:00',
  offline_grace_days: 7,
  offline_days_count: 0,
  last_verified_online_at: '2026-12-11T10:00:00+07:00',
  can_start_session: true,
  can_extend_session: true,
};

function queueItem(overrides: Partial<QueueItem> = {}): QueueItem {
  return {
    id: 'q1',
    session_id: 's1',
    youtube_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    youtube_video_id: 'dQw4w9WgXcQ',
    title: 'Lagu',
    thumbnail_url: 'https://img.youtube.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
    position: 1,
    status: 'queued',
    added_at: '2026-12-11T10:00:00+07:00',
    added_by: 'tablet',
    ...overrides,
  };
}

function roomState(overrides: Partial<RoomState> = {}): RoomState {
  return {
    room: { id: 'r1', name: 'Ruang 1', room_type_name: 'Reguler', hourly_rate: 75000 },
    session: {
      id: 's1',
      room_id: 'r1',
      room_name: 'Ruang 1',
      cashier_id: 'c1',
      cashier_name: 'Kasir',
      started_at: '2026-12-11T10:00:00+07:00',
      scheduled_end_at: '2026-12-11T11:00:00+07:00',
      actual_end_at: null,
      status: 'active',
      duration_minutes: 60,
      rate_per_hour: 75000,
      total_amount: 0,
      is_prepaid: true,
    },
    remaining_seconds: 3000,
    queue: [queueItem()],
    playback: {
      status: 'playing',
      current_item: queueItem({ id: 'q0', status: 'playing', position: 0 }),
      position_seconds: 42,
      volume: 80,
      updated_at: '2026-12-11T10:05:00+07:00',
    },
    tablet_locked: false,
    license,
    server_time: '2026-12-11T10:10:00+07:00',
    ...overrides,
  };
}

describe('room view reducer', () => {
  it('stores room state and ticks the countdown down to zero', () => {
    let state = roomViewReducer(initialRoomViewState, { type: 'state', state: roomState(), nowMs: 1000 });
    expect(state.remainingSeconds).toBe(3000);
    expect(state.lastUpdatedAt).toBe(1000);
    state = roomViewReducer(state, { type: 'tick', seconds: 2995 });
    expect(state.remainingSeconds).toBe(5);
    state = roomViewReducer(state, { type: 'tick', seconds: 10 });
    expect(state.remainingSeconds).toBe(0);
  });

  it('applies session warnings and clears them on a fresh state', () => {
    let state = roomViewReducer(initialRoomViewState, { type: 'state', state: roomState() });
    state = roomViewReducer(state, { type: 'warning', remainingSeconds: 280, message: 'Sisa 5 menit' });
    expect(state.remainingSeconds).toBe(280);
    expect(state.warningMessage).toBe('Sisa 5 menit');
    state = roomViewReducer(state, { type: 'state', state: roomState({ remaining_seconds: 200 }) });
    expect(state.warningMessage).toBeNull();
    expect(state.remainingSeconds).toBe(200);
  });

  it('resets state', () => {
    const state = roomViewReducer(
      roomViewReducer(initialRoomViewState, { type: 'state', state: roomState() }),
      { type: 'reset' },
    );
    expect(state).toEqual(initialRoomViewState);
  });
});

describe('tablet playback gating', () => {
  it('allows control only when session active and tablet unlocked', () => {
    expect(canControlPlayback(roomState())).toBe(true);
    expect(canControlPlayback(roomState({ tablet_locked: true }))).toBe(false);
    expect(canControlPlayback(roomState({ session: null }))).toBe(false);
    expect(isTabletLocked(roomState({ tablet_locked: true }))).toBe(true);
    expect(playbackIsPlaying(roomState().playback)).toBe(true);
    expect(playbackAwaitingConfirmation(roomState().playback)).toBe(false);
    expect(
      playbackAwaitingConfirmation({
        ...roomState().playback,
        confirmed_at: null,
      }),
    ).toBe(true);
    expect(
      playbackAwaitingConfirmation({
        ...roomState().playback,
        status: 'paused',
        confirmed_at: null,
      }),
    ).toBe(false);
  });

  it('clamps and steps volume and builds playback commands', () => {
    expect(clampVolume(150)).toBe(100);
    expect(clampVolume(-10)).toBe(0);
    expect(stepVolume(95, 10)).toBe(100);
    expect(stepVolume(5, -10)).toBe(0);
    expect(buildPlaybackCommand('volume', { volume: 120 })).toEqual({ action: 'volume', volume: 100 });
    expect(buildPlaybackCommand('pause')).toEqual({ action: 'pause' });
    expect(buildPlaybackCommand('play')).toEqual({ action: 'play' });
  });
});

describe('queue helpers', () => {
  it('sorts by position and picks the next queued item', () => {
    const items = [
      queueItem({ id: 'b', position: 2 }),
      queueItem({ id: 'a', position: 1 }),
      queueItem({ id: 'c', position: 3, status: 'played' }),
    ];
    expect(sortQueue(items).map((item) => item.id)).toEqual(['a', 'b', 'c']);
    expect(activeQueue(items).map((item) => item.id)).toEqual(['a', 'b']);
    expect(nextQueueItem(items)?.id).toBe('a');
  });

  it('prevents removing the item that is currently playing', () => {
    const playing = queueItem({ id: 'now' });
    const playback = { ...roomState().playback, current_item: playing };
    expect(canRemoveQueueItem(playing, playback)).toBe(false);
    expect(canRemoveQueueItem(queueItem({ id: 'other' }), playback)).toBe(true);
  });
});
