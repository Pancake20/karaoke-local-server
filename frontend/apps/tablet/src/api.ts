import { createLocalClient, createTokenStore, readEnv } from '@karaoke/api-client';
import type { DeviceSession } from '@karaoke/api-client';

export const env = readEnv();

export const tokenStore = createTokenStore();

export const api = createLocalClient({ baseUrl: env.localApiUrl });

export function applyDeviceSession(session: DeviceSession | null): void {
  api.setToken(session?.token ?? null);
}

// Hydrate synchronously so the first RoomPage request already carries the device token.
const persisted = tokenStore.getDeviceSession();
if (persisted?.deviceType === 'tablet') {
  applyDeviceSession(persisted);
}
