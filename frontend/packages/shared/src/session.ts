import { SESSION_WARNING_SECONDS } from './constants';
import type { KaraokeSession, PlaybackStatus } from './types';

export type SessionWarningLevel = 'normal' | 'warning' | 'ended';

export function remainingSecondsFromSchedule(scheduledEndAt: string, now: Date = new Date()): number {
  const end = new Date(scheduledEndAt).getTime();
  if (Number.isNaN(end)) return 0;
  return Math.max(0, Math.floor((end - now.getTime()) / 1000));
}

/**
 * Ticks the server-provided remaining_seconds using the server clock as the
 * reference point, so client clock skew does not shift the countdown.
 */
export function computeLiveRemainingSeconds(
  remainingSeconds: number,
  serverTime: string,
  nowMs: number = Date.now(),
): number {
  const serverMs = new Date(serverTime).getTime();
  if (Number.isNaN(serverMs)) return Math.max(0, Math.floor(remainingSeconds));
  const elapsedSeconds = Math.floor((nowMs - serverMs) / 1000);
  return Math.max(0, Math.floor(remainingSeconds) - elapsedSeconds);
}

export function computeLivePositionSeconds(
  positionSeconds: number,
  updatedAt: string | null | undefined,
  serverTime: string,
  status: PlaybackStatus,
  nowMs: number = Date.now(),
  confirmedAt?: string | null,
): number {
  const base = Number.isFinite(positionSeconds) ? Math.max(0, Math.floor(positionSeconds)) : 0;
  if (status !== 'playing') return base;
  // null berarti audio Room Client belum dikonfirmasi mulai: tunggu, jangan
  // mengekstrapolasi dari updated_at; undefined = server lama, pakai updated_at.
  if (confirmedAt === null) return base;
  const anchor = confirmedAt ?? updatedAt;
  if (!anchor) return base;
  const anchorMs = new Date(anchor).getTime();
  const serverMs = new Date(serverTime).getTime();
  if (Number.isNaN(anchorMs) || Number.isNaN(serverMs)) return base;
  const snapshotAgeMs = Math.max(0, serverMs - anchorMs);
  const elapsedMs = nowMs - serverMs;
  return Math.max(0, base + Math.floor((snapshotAgeMs + elapsedMs) / 1000));
}

export function getSessionWarningLevel(remainingSeconds: number): SessionWarningLevel {
  if (remainingSeconds <= 0) return 'ended';
  if (remainingSeconds <= SESSION_WARNING_SECONDS) return 'warning';
  return 'normal';
}

export function isSessionWarning(remainingSeconds: number): boolean {
  return getSessionWarningLevel(remainingSeconds) === 'warning';
}

export function sessionProgressPercent(
  startedAt: string | null | undefined,
  scheduledEndAt: string | null | undefined,
  nowMs: number = Date.now(),
): number {
  if (!startedAt || !scheduledEndAt) return 0;
  const start = new Date(startedAt).getTime();
  const end = new Date(scheduledEndAt).getTime();
  if (Number.isNaN(start) || Number.isNaN(end) || end <= start) return 0;
  const percent = ((nowMs - start) / (end - start)) * 100;
  return Math.min(100, Math.max(0, Math.round(percent)));
}

export function estimatedEndAt(startedAt: string, durationMinutes: number): string {
  const start = new Date(startedAt).getTime();
  if (Number.isNaN(start)) return startedAt;
  return new Date(start + durationMinutes * 60000).toISOString();
}

export function buildWarningMessage(remainingSeconds: number): string {
  if (remainingSeconds <= 0) return 'Waktu sesi telah habis.';
  const minutes = Math.ceil(remainingSeconds / 60);
  return `Sisa waktu sesi ${minutes} menit.`;
}

export function activeSession(session: KaraokeSession | null | undefined): KaraokeSession | null {
  return session && session.status === 'active' ? session : null;
}

export function sessionDurationMinutes(session: KaraokeSession | null | undefined): number {
  return session ? session.duration_minutes : 0;
}
