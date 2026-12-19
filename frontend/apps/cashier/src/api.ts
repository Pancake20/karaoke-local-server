import { createLocalClient, createTokenStore, readEnv } from '@karaoke/api-client';
import type { LocalSession } from '@karaoke/api-client';

export const env = readEnv();

export const tokenStore = createTokenStore();

export const api = createLocalClient({ baseUrl: env.localApiUrl });

export function applySession(session: LocalSession | null): void {
  api.setToken(session?.token ?? null);
}
