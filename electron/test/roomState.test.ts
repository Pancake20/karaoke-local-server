import { describe, expect, it } from 'vitest';
import { normalizeRoomState, normalizeSessionWarning } from '../shared/roomState';

describe('normalizeRoomState', () => {
  it('menolak input yang bukan objek atau tanpa room.id', () => {
    expect(normalizeRoomState(null)).toBeNull();
    expect(normalizeRoomState('x')).toBeNull();
    expect(normalizeRoomState({})).toBeNull();
    expect(normalizeRoomState({ room: { name: 'x' } })).toBeNull();
  });

  it('menormalkan state lengkap termasuk urutan antrean dan batas nilai', () => {
    const state = normalizeRoomState({
      room: { id: 'room-1', name: 'Ruang 1', room_type_name: 'VIP', hourly_rate: 50000 },
      session: {
        id: 'session-1',
        status: 'active',
        room_id: 'room-1',
        started_at: '2026-12-17T08:00:00Z',
        scheduled_end_at: '2026-12-17T09:00:00Z',
        actual_end_at: null,
        duration_minutes: 60,
        rate_per_hour: 50000,
        total_amount: 50000,
      },
      remaining_seconds: '125.9',
      queue: [
        { id: 'q2', youtube_video_id: 'bbbbbbbbbbb', title: 'Dua', position: 2, status: 'queued' },
        { id: 'q1', youtube_video_id: 'aaaaaaaaaaa', title: 'Satu', position: '1', status: 'queued' },
        { id: 'bad', title: 'Tanpa video', position: 3 },
        'bukan objek',
      ],
      playback: {
        status: 'playing',
        current_item: {
          id: 'q1',
          youtube_video_id: 'aaaaaaaaaaa',
          youtube_url: 'https://youtu.be/aaaaaaaaaaa',
          title: 'Satu',
          thumbnail_url: 'https://i.ytimg.com/x.jpg',
        },
        position_seconds: 12.7,
        volume: 140,
        updated_at: '2026-12-17T08:01:00Z',
      },
      tablet_locked: true,
      license: { status: 'valid' },
      branding: {
        site_name: 'Karaoke Harmoni',
        logo_url: null,
        primary_color: '#ff0000',
      },
      server_time: '2026-12-17T08:01:00Z',
    });

    expect(state).not.toBeNull();
    expect(state!.room).toEqual({
      id: 'room-1',
      name: 'Ruang 1',
      room_type_name: 'VIP',
      hourly_rate: 50000,
    });
    expect(state!.session).toMatchObject({
      id: 'session-1',
      status: 'active',
      actual_end_at: null,
      duration_minutes: 60,
    });
    expect(state!.remaining_seconds).toBe(125);
    expect(state!.queue.map((i) => i.id)).toEqual(['q1', 'q2']);
    expect(state!.queue[0]).toMatchObject({ youtube_video_id: 'aaaaaaaaaaa', status: 'queued' });
    expect(state!.playback.status).toBe('playing');
    expect(state!.playback.position_seconds).toBe(12);
    expect(state!.playback.volume).toBe(100);
    expect(state!.playback.current_item).toEqual({
      id: 'q1',
      youtube_video_id: 'aaaaaaaaaaa',
      youtube_url: 'https://youtu.be/aaaaaaaaaaa',
      title: 'Satu',
      thumbnail_url: 'https://i.ytimg.com/x.jpg',
    });
    expect(state!.tablet_locked).toBe(true);
    expect(state!.license).toEqual({ status: 'valid' });
    expect(state!.branding).toEqual({
      site_name: 'Karaoke Harmoni',
      logo_url: null,
      primary_color: '#ff0000',
    });
    expect(state!.server_time).toBe('2026-12-17T08:01:00Z');
  });

  it('memberi default aman untuk state minimal', () => {
    const state = normalizeRoomState({ room: { id: 'r1' } });
    expect(state).toEqual({
      room: { id: 'r1', name: 'Room' },
      session: null,
      remaining_seconds: 0,
      queue: [],
      playback: {
        status: 'idle',
        current_item: null,
        position_seconds: 0,
        volume: 70,
        updated_at: null,
      },
    });
  });

  it('menolak session tanpa id, item tanpa video id, dan status tak dikenal', () => {
    const state = normalizeRoomState({
      room: { id: 'r1', name: 'R1' },
      session: { status: 'active' },
      queue: [{ id: 'q', title: 'x' }],
      playback: {
        status: 'aneh',
        current_item: { title: 'tanpa video' },
        volume: -20,
        position_seconds: -4,
      },
    });
    expect(state!.session).toBeNull();
    expect(state!.queue).toEqual([]);
    expect(state!.playback).toEqual({
      status: 'idle',
      current_item: null,
      position_seconds: 0,
      volume: 0,
      updated_at: null,
    });
  });
});

describe('normalizeSessionWarning', () => {
  it('menormalkan remaining_seconds dari angka atau string', () => {
    expect(normalizeSessionWarning({ remaining_seconds: 120, session_id: 's1' })).toEqual({
      remainingSeconds: 120,
      sessionId: 's1',
    });
    expect(normalizeSessionWarning({ remaining_seconds: '59.9', message: 'Hampir habis' })).toEqual({
      remainingSeconds: 59,
      message: 'Hampir habis',
    });
  });

  it('menolak payload tanpa remaining_seconds valid', () => {
    expect(normalizeSessionWarning(null)).toBeNull();
    expect(normalizeSessionWarning({})).toBeNull();
    expect(normalizeSessionWarning({ remaining_seconds: 'abc' })).toBeNull();
    expect(normalizeSessionWarning({ remaining_seconds: -5 })).toEqual({ remainingSeconds: 0 });
  });
});
