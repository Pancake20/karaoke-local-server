import { describe, expect, it } from 'vitest';
import { decideEndedAction } from '../main/autoNext';
import type { QueueItem, RoomState } from '../shared/types';
import { makeRoomState } from './helpers';

function queueItem(videoId: string, status: string, position = 1): QueueItem {
  return {
    id: `q-${videoId}`,
    youtube_video_id: videoId,
    title: 'Lagu',
    position,
    status,
  };
}

function stateWith(overrides: Partial<RoomState>): RoomState {
  return makeRoomState(overrides);
}

const playingA: RoomState['playback'] = {
  status: 'playing',
  current_item: { youtube_video_id: 'aaaaaaaaaaa', title: 'Lagu A' },
  position_seconds: 10,
  volume: 70,
};

describe('decideEndedAction', () => {
  it('mengabaikan bila state kosong, tidak ada item aktif, atau video tidak cocok', () => {
    expect(decideEndedAction(null, 'aaaaaaaaaaa', 200)).toEqual({ kind: 'ignore' });
    expect(decideEndedAction(stateWith({}), 'aaaaaaaaaaa', 200)).toEqual({ kind: 'ignore' });
    expect(
      decideEndedAction(stateWith({ playback: playingA }), 'bbbbbbbbbbb', 200),
    ).toEqual({ kind: 'ignore' });
  });

  it('mengirim skip bila masih ada item queued agar server memajukan antrean', () => {
    const state = stateWith({
      playback: playingA,
      queue: [queueItem('aaaaaaaaaaa', 'playing', 1), queueItem('bbbbbbbbbbb', 'queued', 2)],
    });
    expect(decideEndedAction(state, 'aaaaaaaaaaa', 200)).toEqual({ kind: 'skip' });
  });

  it('melaporkan ended bila antrean tidak punya item queued', () => {
    const state = stateWith({
      playback: playingA,
      queue: [queueItem('aaaaaaaaaaa', 'playing', 1)],
    });
    expect(decideEndedAction(state, 'aaaaaaaaaaa', 200.9)).toEqual({
      kind: 'report-ended',
      videoId: 'aaaaaaaaaaa',
      positionSeconds: 200,
    });
    expect(decideEndedAction(stateWith({ playback: playingA }), null, -5)).toEqual({
      kind: 'report-ended',
      videoId: 'aaaaaaaaaaa',
      positionSeconds: 0,
    });
  });
});
