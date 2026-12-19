import type {
  BrandingInfo,
  PlaybackCurrentItem,
  PlaybackState,
  PlaybackStatus,
  QueueItem,
  RoomState,
  SessionInfo,
  SessionWarning,
} from './types';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function asNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) {
    return Number(value);
  }
  return fallback;
}

function normalizePlaybackStatus(value: unknown): PlaybackStatus {
  if (value === 'playing' || value === 'paused' || value === 'ended' || value === 'idle') {
    return value;
  }
  return 'idle';
}

function normalizeCurrentItem(value: unknown): PlaybackCurrentItem | null {
  if (!isRecord(value)) return null;
  const videoId = asString(value.youtube_video_id);
  if (!videoId) return null;
  const item: PlaybackCurrentItem = {
    youtube_video_id: videoId,
    title: asString(value.title),
  };
  if (typeof value.id === 'string') item.id = value.id;
  if (typeof value.youtube_url === 'string') item.youtube_url = value.youtube_url;
  if (typeof value.thumbnail_url === 'string') item.thumbnail_url = value.thumbnail_url;
  return item;
}

function normalizeQueue(value: unknown): QueueItem[] {
  if (!Array.isArray(value)) return [];
  const items: QueueItem[] = [];
  for (const entry of value) {
    if (!isRecord(entry)) continue;
    const videoId = asString(entry.youtube_video_id);
    if (!videoId) continue;
    items.push({
      id: asString(entry.id),
      youtube_video_id: videoId,
      title: asString(entry.title),
      position: asNumber(entry.position),
      status: asString(entry.status, 'queued'),
      ...(typeof entry.session_id === 'string' ? { session_id: entry.session_id } : {}),
      ...(typeof entry.youtube_url === 'string' ? { youtube_url: entry.youtube_url } : {}),
      ...(typeof entry.thumbnail_url === 'string' ? { thumbnail_url: entry.thumbnail_url } : {}),
      ...(typeof entry.added_at === 'string' ? { added_at: entry.added_at } : {}),
      ...(typeof entry.added_by === 'string' ? { added_by: entry.added_by } : {}),
    });
  }
  return items.sort((a, b) => a.position - b.position);
}

function normalizeSession(value: unknown): SessionInfo | null {
  if (!isRecord(value)) return null;
  const id = asString(value.id);
  if (!id) return null;
  const session: SessionInfo = {
    id,
    status: asString(value.status, 'active'),
  };
  if (typeof value.room_id === 'string') session.room_id = value.room_id;
  if (typeof value.room_name === 'string') session.room_name = value.room_name;
  if (typeof value.started_at === 'string') session.started_at = value.started_at;
  if (typeof value.scheduled_end_at === 'string') session.scheduled_end_at = value.scheduled_end_at;
  if (typeof value.actual_end_at === 'string' || value.actual_end_at === null) {
    session.actual_end_at = value.actual_end_at;
  }
  if (typeof value.duration_minutes === 'number') session.duration_minutes = value.duration_minutes;
  if (typeof value.rate_per_hour === 'number') session.rate_per_hour = value.rate_per_hour;
  if (typeof value.total_amount === 'number') session.total_amount = value.total_amount;
  return session;
}

function normalizeBranding(value: unknown): BrandingInfo | undefined {
  if (!isRecord(value)) return undefined;
  const branding: BrandingInfo = {};
  if (typeof value.site_name === 'string') branding.site_name = value.site_name;
  if (typeof value.logo_url === 'string' || value.logo_url === null) branding.logo_url = value.logo_url;
  if (typeof value.primary_color === 'string' || value.primary_color === null) {
    branding.primary_color = value.primary_color;
  }
  if (typeof value.secondary_color === 'string' || value.secondary_color === null) {
    branding.secondary_color = value.secondary_color;
  }
  if (typeof value.accent_color === 'string' || value.accent_color === null) {
    branding.accent_color = value.accent_color;
  }
  if (typeof value.welcome_text === 'string' || value.welcome_text === null) {
    branding.welcome_text = value.welcome_text;
  }
  return branding;
}

function normalizePlayback(value: unknown): PlaybackState {
  const record = isRecord(value) ? value : {};
  const volumeRaw = asNumber(record.volume, 70);
  return {
    status: normalizePlaybackStatus(record.status),
    current_item: normalizeCurrentItem(record.current_item),
    position_seconds: Math.max(0, Math.floor(asNumber(record.position_seconds, 0))),
    volume: Math.min(100, Math.max(0, Math.round(volumeRaw))),
    updated_at:
      typeof record.updated_at === 'string' || record.updated_at === null
        ? record.updated_at
        : null,
    confirmed_at:
      typeof record.confirmed_at === 'string' || record.confirmed_at === null
        ? record.confirmed_at
        : undefined,
  };
}

export function normalizeRoomState(raw: unknown): RoomState | null {
  if (!isRecord(raw)) return null;
  if (!isRecord(raw.room)) return null;
  const roomId = asString(raw.room.id);
  if (!roomId) return null;
  const state: RoomState = {
    room: {
      id: roomId,
      name: asString(raw.room.name, 'Room'),
    },
    session: normalizeSession(raw.session),
    remaining_seconds: Math.max(0, Math.floor(asNumber(raw.remaining_seconds, 0))),
    queue: normalizeQueue(raw.queue),
    playback: normalizePlayback(raw.playback),
  };
  if (typeof raw.room.room_type_name === 'string') state.room.room_type_name = raw.room.room_type_name;
  if (typeof raw.room.hourly_rate === 'number') state.room.hourly_rate = raw.room.hourly_rate;
  if (typeof raw.tablet_locked === 'boolean') state.tablet_locked = raw.tablet_locked;
  if ('license' in raw) state.license = raw.license;
  const branding = normalizeBranding(raw.branding);
  if (branding) state.branding = branding;
  if (typeof raw.server_time === 'string') state.server_time = raw.server_time;
  return state;
}

export function normalizeSessionWarning(raw: unknown): SessionWarning | null {
  if (!isRecord(raw)) return null;
  const remaining = asNumber(raw.remaining_seconds, NaN);
  if (!Number.isFinite(remaining)) return null;
  const warning: SessionWarning = { remainingSeconds: Math.max(0, Math.floor(remaining)) };
  if (typeof raw.session_id === 'string') warning.sessionId = raw.session_id;
  if (typeof raw.message === 'string') warning.message = raw.message;
  return warning;
}
