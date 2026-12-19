import type { CloudUser, DeviceType, LocalUser } from '@karaoke/shared';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface CloudSession {
  token: string;
  user: CloudUser;
}

export interface LocalSession {
  token: string;
  user: LocalUser;
}

export interface DeviceSession {
  token: string;
  deviceType: DeviceType;
  roomId: string;
  roomName: string;
  siteName: string;
}

export interface TokenStoreConfig {
  /** Pass null to force in-memory storage (tests/SSR). Omit to use window.localStorage when available. */
  storage?: StorageLike | null;
  /** Namespace prefix, e.g. "kk.admin", "kk.cashier", "kk.tablet". */
  prefix?: string;
}

export interface TokenStore {
  getCloudSession(): CloudSession | null;
  setCloudSession(session: CloudSession): void;
  clearCloudSession(): void;
  getLocalSession(): LocalSession | null;
  setLocalSession(session: LocalSession): void;
  clearLocalSession(): void;
  getDeviceSession(): DeviceSession | null;
  setDeviceSession(session: DeviceSession): void;
  clearDeviceSession(): void;
  clearAll(): void;
}

export function createMemoryStorage(): StorageLike {
  const data = new Map<string, string>();
  return {
    getItem: (key) => (data.has(key) ? (data.get(key) as string) : null),
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
}

function resolveStorage(storage?: StorageLike | null): StorageLike {
  if (storage) return storage;
  if (storage === null) return createMemoryStorage();
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // localStorage can throw in private mode / sandboxed iframes
  }
  return createMemoryStorage();
}

function readJson<T>(storage: StorageLike, key: string, isValid: (value: unknown) => boolean): T | null {
  const raw = storage.getItem(key);
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isValid(parsed)) {
      storage.removeItem(key);
      return null;
    }
    return parsed as T;
  } catch {
    storage.removeItem(key);
    return null;
  }
}

function isSession(value: unknown, requireRole?: string): boolean {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as { token?: unknown; user?: { id?: unknown; role?: unknown } };
  if (typeof candidate.token !== 'string' || candidate.token.length === 0) return false;
  if (!candidate.user || typeof candidate.user.id !== 'string') return false;
  if (requireRole && candidate.user.role !== requireRole) return false;
  return true;
}

function isDeviceSession(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<DeviceSession>;
  return (
    typeof candidate.token === 'string' &&
    candidate.token.length > 0 &&
    (candidate.deviceType === 'room_client' || candidate.deviceType === 'tablet') &&
    typeof candidate.roomId === 'string' &&
    typeof candidate.roomName === 'string'
  );
}

export function createTokenStore(config: TokenStoreConfig = {}): TokenStore {
  const storage = resolveStorage(config.storage);
  const prefix = config.prefix ?? 'kk';
  const keys = {
    cloud: `${prefix}.cloud.session`,
    local: `${prefix}.local.session`,
    device: `${prefix}.device.session`,
  };

  return {
    getCloudSession() {
      return readJson<CloudSession>(storage, keys.cloud, (value) => isSession(value, 'superadmin'));
    },
    setCloudSession(session) {
      storage.setItem(keys.cloud, JSON.stringify(session));
    },
    clearCloudSession() {
      storage.removeItem(keys.cloud);
    },
    getLocalSession() {
      return readJson<LocalSession>(storage, keys.local, (value) => isSession(value));
    },
    setLocalSession(session) {
      storage.setItem(keys.local, JSON.stringify(session));
    },
    clearLocalSession() {
      storage.removeItem(keys.local);
    },
    getDeviceSession() {
      return readJson<DeviceSession>(storage, keys.device, isDeviceSession);
    },
    setDeviceSession(session) {
      storage.setItem(keys.device, JSON.stringify(session));
    },
    clearDeviceSession() {
      storage.removeItem(keys.device);
    },
    clearAll() {
      storage.removeItem(keys.cloud);
      storage.removeItem(keys.local);
      storage.removeItem(keys.device);
    },
  };
}
