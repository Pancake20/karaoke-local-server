import { VOLUME_MAX, VOLUME_MIN } from './constants';
import type { PlaybackCommand, PlaybackState, RoomState } from './types';

export interface RoomViewState {
  roomState: RoomState | null;
  remainingSeconds: number;
  warningMessage: string | null;
  lastUpdatedAt: number | null;
}

export const initialRoomViewState: RoomViewState = {
  roomState: null,
  remainingSeconds: 0,
  warningMessage: null,
  lastUpdatedAt: null,
};

export type RoomViewEvent =
  | { type: 'state'; state: RoomState; nowMs?: number }
  | { type: 'warning'; remainingSeconds: number; message?: string }
  | { type: 'tick'; seconds?: number }
  | { type: 'reset' };

export function roomViewReducer(state: RoomViewState, event: RoomViewEvent): RoomViewState {
  switch (event.type) {
    case 'state':
      return {
        roomState: event.state,
        remainingSeconds: Math.max(0, Math.floor(event.state.remaining_seconds)),
        warningMessage: null,
        lastUpdatedAt: event.nowMs ?? Date.now(),
      };
    case 'warning':
      return {
        ...state,
        remainingSeconds: Math.max(0, Math.floor(event.remainingSeconds)),
        warningMessage: event.message ?? state.warningMessage,
      };
    case 'tick': {
      const seconds = event.seconds ?? 1;
      const remainingSeconds = Math.max(0, state.remainingSeconds - seconds);
      if (remainingSeconds === state.remainingSeconds && seconds <= 0) return state;
      return {
        ...state,
        remainingSeconds,
        warningMessage: remainingSeconds <= 0 ? null : state.warningMessage,
      };
    }
    case 'reset':
      return initialRoomViewState;
    default:
      return state;
  }
}

export function isTabletLocked(state: RoomViewState | RoomState | null | undefined): boolean {
  if (!state) return false;
  if ('tablet_locked' in state) return state.tablet_locked;
  return state.roomState?.tablet_locked ?? false;
}

export function hasActiveSession(state: RoomViewState | RoomState | null | undefined): boolean {
  const roomState = state && 'roomState' in state ? state.roomState : state;
  return Boolean(roomState?.session && roomState.session.status === 'active');
}

/** Tablet may only change queue/playback while a session runs and the cashier has not locked it. */
export function canControlPlayback(state: RoomViewState | RoomState | null | undefined): boolean {
  if (!state) return false;
  return hasActiveSession(state) && !isTabletLocked(state);
}

export function clampVolume(volume: number): number {
  if (!Number.isFinite(volume)) return VOLUME_MIN;
  return Math.min(VOLUME_MAX, Math.max(VOLUME_MIN, Math.round(volume)));
}

export function stepVolume(current: number, delta: number): number {
  return clampVolume(clampVolume(current) + delta);
}

export function playbackIsPlaying(playback: PlaybackState | null | undefined): boolean {
  return playback?.status === 'playing';
}

/** Status playing tapi Room Client belum mengonfirmasi audio benar-benar mulai. */
export function playbackAwaitingConfirmation(
  playback: PlaybackState | null | undefined,
): boolean {
  return playback?.status === 'playing' && playback.confirmed_at === null;
}

export function buildPlaybackCommand(
  action: PlaybackCommand['action'],
  options: { volume?: number; position_seconds?: number; video_id?: string } = {},
): PlaybackCommand {
  const command: PlaybackCommand = { action };
  if (action === 'volume') {
    command.volume = clampVolume(options.volume ?? 0);
  }
  if (options.position_seconds !== undefined) command.position_seconds = Math.max(0, options.position_seconds);
  if (options.video_id) command.video_id = options.video_id;
  return command;
}

export function currentPlaybackTitle(state: RoomState | null | undefined): string | null {
  const item = state?.playback.current_item;
  if (!item) return null;
  return item.title?.trim() ? item.title : item.youtube_url;
}
