import type { PlaybackState, PlaybackStatus } from './types';

export interface PlaybackView {
  status: PlaybackStatus;
  videoId: string | null;
  positionSeconds: number;
  volume: number;
  /** true saat status playing tapi audio Room Client belum dikonfirmasi mulai. */
  awaitingConfirmation?: boolean;
}

/** Sumber MP4 lokal hasil resolve Local Server; `url` sudah absolut. */
export interface ResolvedPlaybackSource {
  videoId: string;
  url: string;
  mimeType: string;
  expiresAt: string | null;
}

export type PlayerCommand =
  | { type: 'load'; videoId: string; positionSeconds: number; autoplay: boolean }
  | { type: 'play' }
  | { type: 'pause' }
  | { type: 'seek'; positionSeconds: number }
  | { type: 'volume'; volume: number }
  | { type: 'clear' };

export interface DeriveContext {
  prevObservedAtMs?: number;
  nextObservedAtMs?: number;
  lastApplied?: { videoId: string; positionSeconds: number; appliedAtMs: number } | null;
  echoWindowSeconds?: number;
  seekThresholdSeconds?: number;
}

const DEFAULT_SEEK_THRESHOLD_SECONDS = 2;
const DEFAULT_ECHO_WINDOW_SECONDS = 4;
// Batasi umur ekstrapolasi agar restart Room Client di tengah sesi tidak langsung
// melompat jauh ke depan dari posisi heartbeat terakhir yang tersimpan di server.
export const MAX_POSITION_AGE_SECONDS = 60;

/** Umur posisi yang tersimpan di server: server_time dikurangi updated_at. */
export function playbackAgeSeconds(
  updatedAt: string | null | undefined,
  serverTime: string | undefined,
): number {
  if (!updatedAt || !serverTime) return 0;
  const updatedMs = new Date(updatedAt).getTime();
  const serverMs = new Date(serverTime).getTime();
  if (Number.isNaN(updatedMs) || Number.isNaN(serverMs)) return 0;
  return Math.min(MAX_POSITION_AGE_SECONDS, Math.max(0, (serverMs - updatedMs) / 1000));
}

/** Status playing tapi Room Client belum mengonfirmasi audio benar-benar mulai. */
export function playbackAwaitingConfirmation(
  playback: PlaybackState | null | undefined,
): boolean {
  return playback?.status === 'playing' && playback.confirmed_at === null;
}

export function toPlaybackView(
  playback: PlaybackState | null | undefined,
  serverTime?: string,
): PlaybackView | null {
  if (!playback) return null;
  const item = playback.current_item;
  const videoId = item && typeof item.youtube_video_id === 'string' && item.youtube_video_id
    ? item.youtube_video_id
    : null;
  const awaitingConfirmation = playbackAwaitingConfirmation(playback);
  let position = Math.max(0, playback.position_seconds);
  if (playback.status === 'playing' && !awaitingConfirmation) {
    // confirmed_at (bila ada) adalah jangkar posisi; updated_at hanya fallback server lama.
    position += playbackAgeSeconds(playback.confirmed_at ?? playback.updated_at, serverTime);
  }
  return {
    status: playback.status,
    videoId,
    positionSeconds: position,
    volume: Math.min(100, Math.max(0, Math.round(playback.volume))),
    ...(awaitingConfirmation ? { awaitingConfirmation: true } : {}),
  };
}

function isEchoPosition(
  next: PlaybackView,
  context: DeriveContext,
): boolean {
  const last = context.lastApplied;
  if (!last) return false;
  if (last.videoId !== next.videoId) return false;
  const windowSec = context.echoWindowSeconds ?? DEFAULT_ECHO_WINDOW_SECONDS;
  if (windowSec <= 0) return false;
  const now = context.nextObservedAtMs;
  if (typeof now !== 'number') return false;
  if (now - last.appliedAtMs > windowSec * 1000) return false;
  return Math.abs(next.positionSeconds - last.positionSeconds) <= windowSec;
}

function elapsedSeconds(context: DeriveContext): number {
  const prev = context.prevObservedAtMs;
  const next = context.nextObservedAtMs;
  if (typeof prev !== 'number' || typeof next !== 'number') return 0;
  return Math.max(0, Math.min(60, (next - prev) / 1000));
}

export function derivePlaybackCommands(
  prev: PlaybackView | null,
  next: PlaybackView | null,
  context: DeriveContext = {},
): PlayerCommand[] {
  if (!next) {
    return prev && prev.videoId ? [{ type: 'clear' }] : [];
  }
  const commands: PlayerCommand[] = [];
  const threshold = context.seekThresholdSeconds ?? DEFAULT_SEEK_THRESHOLD_SECONDS;

  if (!prev || prev.videoId !== next.videoId) {
    if (prev && prev.videoId && !next.videoId) {
      commands.push({ type: 'clear' });
      return commands;
    }
    if (!next.videoId) {
      return commands;
    }
    commands.push({
      type: 'load',
      videoId: next.videoId,
      positionSeconds: next.positionSeconds,
      autoplay: next.status === 'playing',
    });
    if (!prev || prev.volume !== next.volume) {
      commands.push({ type: 'volume', volume: next.volume });
    }
    return commands;
  }

  if (prev.volume !== next.volume) {
    commands.push({ type: 'volume', volume: next.volume });
  }

  if (prev.status !== 'playing' && next.status === 'playing') {
    const drift = Math.abs(next.positionSeconds - prev.positionSeconds);
    if (
      drift > threshold &&
      !next.awaitingConfirmation &&
      !isEchoPosition(next, context)
    ) {
      commands.push({ type: 'seek', positionSeconds: next.positionSeconds });
    }
    commands.push({ type: 'play' });
    return commands;
  }

  if (prev.status === 'playing' && next.status !== 'playing') {
    commands.push({ type: 'pause' });
    const drift = Math.abs(next.positionSeconds - prev.positionSeconds);
    if (drift > threshold && !isEchoPosition(next, context)) {
      commands.push({ type: 'seek', positionSeconds: next.positionSeconds });
    }
    return commands;
  }

  if (next.status === 'playing') {
    // Sebelum audio dikonfirmasi belum ada jangkar waktu, jadi jarak posisi
    // tidak boleh dihitung sebagai drift yang memicu seek mundur.
    if (next.awaitingConfirmation || prev.awaitingConfirmation) {
      return commands;
    }
    const expected = prev.positionSeconds + elapsedSeconds(context);
    const drift = Math.abs(next.positionSeconds - expected);
    if (drift > threshold && !isEchoPosition(next, context)) {
      commands.push({ type: 'seek', positionSeconds: next.positionSeconds });
    }
    return commands;
  }

  const drift = Math.abs(next.positionSeconds - prev.positionSeconds);
  if (drift > threshold && !isEchoPosition(next, context)) {
    commands.push({ type: 'seek', positionSeconds: next.positionSeconds });
  }

  return commands;
}
