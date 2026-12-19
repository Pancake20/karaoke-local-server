import { createCloudClient, createTokenStore, readEnv } from '@karaoke/api-client';
import type { CloudSession } from '@karaoke/api-client';

export const env = readEnv();

export const tokenStore = createTokenStore();

export const api = createCloudClient({ baseUrl: env.cloudApiUrl });

export function applySession(session: CloudSession | null): void {
  api.setToken(session?.token ?? null);
}
