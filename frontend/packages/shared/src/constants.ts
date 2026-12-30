import type { PaymentMethod, PlaybackAction, RoomStatus, TenantStatus } from './types';

export const APP_NAME = 'Void';
export const API_CONTRACT_VERSION = '1.0.0';

export type AppTarget = 'superadmin' | 'cashier' | 'tablet';

export const APP_BASE_PATHS: Record<AppTarget, string> = {
  superadmin: '/admin/',
  cashier: '/cashier/',
  tablet: '/tablet/',
};

export const APP_PORTS: Record<AppTarget, number> = {
  superadmin: 5176,
  cashier: 5175,
  tablet: 5174,
};

export const API_PREFIXES = {
  cloud: '/api/cloud',
  local: '/api/local',
} as const;

export const BROADCAST_AUTH_PATH = '/broadcasting/auth';

export const SESSION_WARNING_SECONDS = 300;
export const TABLET_EXTEND_REMINDER_SECONDS = 900;
export const SESSION_BILLING_STEP_MINUTES = 60;
export const SESSION_MIN_DURATION_MINUTES = 60;
export const SESSION_MAX_DURATION_MINUTES = 720;
export const SESSION_EXTEND_MIN_MINUTES = 30;
export const SESSION_EXTEND_STEP_MINUTES = 30;
export const SESSION_EXTEND_OWNER_MIN_MINUTES = 1;
export const SESSION_EXTEND_MAX_MINUTES = 360;
export const PAIRING_CODE_LENGTH = 6;
export const PAIRING_CODE_TTL_FALLBACK_SECONDS = 600;
export const YOUTUBE_QUERY_MAX_LENGTH = 100;
export const YOUTUBE_SEARCH_DEFAULT_RESULTS = 5;
export const VOLUME_MIN = 0;
export const VOLUME_MAX = 100;

export const SESSION_DURATION_PRESETS = [60, 120, 180, 240] as const;
export const SESSION_EXTEND_PRESETS = [30, 60, 90, 120] as const;

export const PAYMENT_METHODS: readonly PaymentMethod[] = [
  'cash',
  'qris_static',
  'transfer',
  'edc',
] as const;

export const ROOM_STATUSES: readonly RoomStatus[] = ['available', 'occupied', 'maintenance'] as const;

export const TENANT_STATUSES: readonly TenantStatus[] = ['active', 'suspended', 'cancelled'] as const;

export const PLAYBACK_ACTIONS: readonly PlaybackAction[] = ['play', 'pause', 'skip', 'volume'] as const;

export const STORAGE_KEYS = {
  cloudSession: 'kk.cloud.session',
  localSession: 'kk.local.session',
  deviceSession: 'kk.device.session',
} as const;

export const DATE_LOCALE = 'id-ID';
export const TIMEZONE = 'Asia/Jakarta';
