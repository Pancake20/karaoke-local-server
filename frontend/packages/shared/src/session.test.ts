import { describe, expect, it } from 'vitest';
import {
  computeLivePositionSeconds,
  computeLiveRemainingSeconds,
  getSessionWarningLevel,
  remainingSecondsFromSchedule,
  sessionProgressPercent,
} from './session';
import { formatCountdown, formatDuration, formatMinutes } from './duration';
import { formatDate, formatDateTime, toDateInputValue } from './datetime';

describe('session timing', () => {
  it('derives the warning level with a 5 minute boundary', () => {
    expect(getSessionWarningLevel(301)).toBe('normal');
    expect(getSessionWarningLevel(300)).toBe('warning');
    expect(getSessionWarningLevel(1)).toBe('warning');
    expect(getSessionWarningLevel(0)).toBe('ended');
  });

  it('ticks remaining seconds relative to server time', () => {
    const serverTime = '2026-12-11T10:00:00+07:00';
    const now = new Date('2026-12-11T10:00:10+07:00').getTime();
    expect(computeLiveRemainingSeconds(3120, serverTime, now)).toBe(3110);
    expect(computeLiveRemainingSeconds(5, serverTime, now)).toBe(0);
  });

  it('ticks playback position relative to updated_at and server time', () => {
    const updatedAt = '2026-12-11T10:00:00+07:00';
    const serverTime = '2026-12-11T10:00:05+07:00';
    const now = new Date('2026-12-11T10:00:15+07:00').getTime();
    expect(computeLivePositionSeconds(10, updatedAt, serverTime, 'playing', now)).toBe(25);
    expect(computeLivePositionSeconds(10, updatedAt, serverTime, 'paused', now)).toBe(10);
    expect(computeLivePositionSeconds(10, updatedAt, serverTime, 'idle', now)).toBe(10);
    expect(computeLivePositionSeconds(10, null, serverTime, 'playing', now)).toBe(10);
    expect(computeLivePositionSeconds(10, 'invalid', serverTime, 'playing', now)).toBe(10);
    expect(computeLivePositionSeconds(10, updatedAt, 'invalid', 'playing', now)).toBe(10);
  });

  it('menunggu konfirmasi audio dan memakai confirmed_at sebagai jangkar posisi', () => {
    const updatedAt = '2026-12-18T10:00:00+07:00';
    const confirmedAt = '2026-12-18T10:00:08+07:00';
    const serverTime = '2026-12-18T10:00:12+07:00';
    const now = new Date('2026-12-18T10:00:22+07:00').getTime();
    // confirmed_at null: audio Room Client belum mulai → timer beku di posisi dasar.
    expect(computeLivePositionSeconds(10, updatedAt, serverTime, 'playing', now, null)).toBe(10);
    // Setelah dikonfirmasi, confirmed_at menggantikan updated_at sebagai jangkar.
    expect(
      computeLivePositionSeconds(10, updatedAt, serverTime, 'playing', now, confirmedAt),
    ).toBe(24);
    expect(computeLivePositionSeconds(10, updatedAt, serverTime, 'playing', now)).toBe(32);
    expect(
      computeLivePositionSeconds(10, updatedAt, serverTime, 'paused', now, confirmedAt),
    ).toBe(10);
  });

  it('computes remaining seconds from scheduled_end_at', () => {
    const now = new Date('2026-12-11T10:00:00+07:00');
    expect(remainingSecondsFromSchedule('2026-12-11T11:00:00+07:00', now)).toBe(3600);
    expect(remainingSecondsFromSchedule('2026-12-11T09:00:00+07:00', now)).toBe(0);
  });

  it('computes progress percentage clamped to 0..100', () => {
    const start = '2026-12-11T10:00:00+07:00';
    const end = '2026-12-11T11:00:00+07:00';
    const now = new Date('2026-12-11T10:30:00+07:00').getTime();
    expect(sessionProgressPercent(start, end, now)).toBe(50);
    expect(sessionProgressPercent(start, end, new Date('2026-12-11T09:00:00+07:00').getTime())).toBe(0);
    expect(sessionProgressPercent(start, end, new Date('2026-12-11T12:00:00+07:00').getTime())).toBe(100);
  });
});

describe('duration formatting', () => {
  it('formats countdowns', () => {
    expect(formatCountdown(3120)).toBe('52:00');
    expect(formatCountdown(3725)).toBe('1:02:05');
    expect(formatCountdown(-5)).toBe('00:00');
    expect(formatCountdown(59)).toBe('00:59');
  });

  it('formats human durations in Indonesian', () => {
    expect(formatDuration(3900)).toBe('1 jam 5 menit');
    expect(formatDuration(1800)).toBe('30 menit');
    expect(formatDuration(7200)).toBe('2 jam');
    expect(formatDuration(45)).toBe('45 detik');
    expect(formatMinutes(90)).toBe('1 jam 30 menit');
  });
});

describe('date formatting in Asia/Jakarta', () => {
  it('formats dates deterministically with offset input', () => {
    expect(formatDate('2026-12-11T10:00:00+07:00')).toBe('11 Des 2026');
    expect(formatDateTime('2026-12-11T10:00:00+07:00')).toBe('11 Des 2026 10:00');
    expect(toDateInputValue('2026-12-11T23:30:00+07:00')).toBe('2026-12-11');
    expect(formatDate(null)).toBe('—');
  });

  it('handles UTC timestamps by converting to Jakarta time', () => {
    expect(formatDateTime('2026-12-11T03:00:00Z')).toBe('11 Des 2026 10:00');
  });
});
