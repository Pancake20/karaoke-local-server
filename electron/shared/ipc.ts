import type { PublicDevice, RoomState, SessionWarning, StoredDevice } from './types';

export const IPC_CHANNELS = {
  GetStatus: 'app:get-status',
  SubmitPairing: 'pairing:submit',
  ResetDevice: 'device:reset',
  RefreshRoomState: 'room:refresh',
  GetRoomSnapshot: 'room:get-snapshot',
  RendererReady: 'renderer:ready',
} as const;

export const IPC_EVENTS = {
  Status: 'app:status',
  RoomState: 'room:state',
  SessionWarning: 'room:session-warning',
  PlayerError: 'player:error',
} as const;

export type ConnectionStatus = 'unpaired' | 'connecting' | 'online' | 'offline' | 'auth_error';

export type RealtimeStatus = 'disabled' | 'connecting' | 'connected' | 'disconnected';

export interface AppStatus {
  devicePaired: boolean;
  device: PublicDevice | null;
  connection: ConnectionStatus;
  realtime: RealtimeStatus;
  error: string | null;
  pairingNotice: string | null;
  appVersion: string;
  isPackaged: boolean;
}

export interface BrandingLogo {
  /** Versi dari `branding.logo_url` (`v` atau path+query); berubah saat logo diganti. */
  version: string;
  /** Data URL `data:<mime>;base64,...` agar tetap lolos CSP `img-src 'self' data:`. */
  dataUrl: string;
}

export interface RoomSnapshot {
  state: RoomState;
  receivedAt: number;
  source: 'poll' | 'realtime' | 'manual' | 'boot';
  brandingLogo?: BrandingLogo | null;
}

export interface PairingInput {
  serverUrl: string;
  pairingCode: string;
}

export type PairingResult = { ok: true } | { ok: false; message: string };

export type ResetResult = { ok: true } | { ok: false; message: string };

export interface PlayerErrorReport {
  code: number;
  message: string;
  videoId: string | null;
}

export interface RendererReadyReport {
  mode: 'pairing' | 'room';
}

export type Unsubscribe = () => void;

export interface KaraokeApi {
  getStatus(): Promise<AppStatus>;
  submitPairing(input: PairingInput): Promise<PairingResult>;
  resetDevice(): Promise<ResetResult>;
  refreshRoomState(): Promise<void>;
  getRoomSnapshot(): Promise<RoomSnapshot | null>;
  reportRendererReady(report: RendererReadyReport): void;
  onStatus(listener: (status: AppStatus) => void): Unsubscribe;
  onRoomState(listener: (snapshot: RoomSnapshot) => void): Unsubscribe;
  onSessionWarning(listener: (warning: SessionWarning) => void): Unsubscribe;
  onPlayerError(listener: (error: PlayerErrorReport | null) => void): Unsubscribe;
}

export function toPublicDevice(device: StoredDevice): PublicDevice {
  return {
    serverUrl: device.serverUrl,
    roomId: device.roomId,
    roomName: device.roomName,
    siteName: device.siteName,
    pairedAt: device.pairedAt,
  };
}
