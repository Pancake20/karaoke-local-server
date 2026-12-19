import type { RealtimeStatus } from '@karaoke/api-client';
import type { LicenseInfo, RoomStatus } from '@karaoke/shared';
import type { BadgeTone } from '@karaoke/ui';

export function elapsedMinutesSince(iso: string, nowMs: number): number {
  const start = new Date(iso).getTime();
  if (Number.isNaN(start)) return 1;
  return Math.max(1, Math.floor((nowMs - start) / 60000));
}

export function newIdempotencyKey(action: 'start' | 'extend' | 'end' = 'end'): string {
  const cryptoApi = globalThis.crypto;
  if (cryptoApi && typeof cryptoApi.randomUUID === 'function') {
    return `${action}-${cryptoApi.randomUUID()}`;
  }
  return `${action}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function roomStatusTone(status: RoomStatus | string): BadgeTone {
  if (status === 'available') return 'success';
  if (status === 'occupied') return 'info';
  if (status === 'maintenance') return 'warning';
  return 'neutral';
}

export function licenseStatusTone(status: LicenseInfo['status']): BadgeTone {
  if (status === 'active') return 'success';
  if (status === 'trial') return 'info';
  if (status === 'grace_period') return 'warning';
  if (status === 'suspended' || status === 'cancelled' || status === 'expired') return 'danger';
  return 'neutral';
}

export function realtimeBadge(status: RealtimeStatus): { label: string; tone: BadgeTone } {
  if (status === 'connected') return { label: 'Realtime aktif', tone: 'success' };
  if (status === 'connecting') return { label: 'Menghubungkan realtime…', tone: 'info' };
  if (status === 'polling') return { label: 'Mode polling', tone: 'warning' };
  return { label: 'Realtime nonaktif', tone: 'neutral' };
}
