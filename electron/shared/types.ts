export type DeviceType = 'room_client';

export interface StoredDevice {
  serverUrl: string;
  deviceToken: string;
  deviceType: DeviceType;
  roomId: string;
  roomName: string;
  siteName: string;
  pairedAt: string;
}

export interface PublicDevice {
  serverUrl: string;
  roomId: string;
  roomName: string;
  siteName: string;
  pairedAt: string;
}

export type PlaybackStatus = 'idle' | 'playing' | 'paused' | 'ended';

export interface PlaybackCurrentItem {
  id?: string;
  youtube_url?: string;
  youtube_video_id: string;
  title: string;
  thumbnail_url?: string;
}

export interface PlaybackState {
  status: PlaybackStatus;
  current_item: PlaybackCurrentItem | null;
  position_seconds: number;
  volume: number;
  updated_at?: string | null;
  /** Null saat status playing tapi audio Room Client belum dikonfirmasi mulai. */
  confirmed_at?: string | null;
}

export interface QueueItem {
  id: string;
  session_id?: string;
  youtube_url?: string;
  youtube_video_id: string;
  title: string;
  thumbnail_url?: string;
  position: number;
  status: string;
  added_at?: string;
  added_by?: string;
}

export interface SessionInfo {
  id: string;
  room_id?: string;
  room_name?: string;
  status: string;
  started_at?: string;
  scheduled_end_at?: string;
  actual_end_at?: string | null;
  duration_minutes?: number;
  rate_per_hour?: number;
  total_amount?: number;
}

export interface BrandingInfo {
  site_name?: string;
  logo_url?: string | null;
  primary_color?: string | null;
  secondary_color?: string | null;
  accent_color?: string | null;
  welcome_text?: string | null;
}

export interface RoomInfo {
  id: string;
  name: string;
  room_type_name?: string;
  hourly_rate?: number;
}

export interface RoomState {
  room: RoomInfo;
  session: SessionInfo | null;
  remaining_seconds: number;
  queue: QueueItem[];
  playback: PlaybackState;
  tablet_locked?: boolean;
  license?: unknown;
  branding?: BrandingInfo;
  server_time?: string;
}

export interface SessionWarning {
  sessionId?: string;
  remainingSeconds: number;
  message?: string;
}
