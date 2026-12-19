export interface FrontendEnv {
  /** Base URL for the Cloud API (default '' → same origin, e.g. Vite dev proxy). */
  cloudApiUrl: string;
  /** Base URL for the Local Server API (default '' → same origin). */
  localApiUrl: string;
  /** Reverb WebSocket URL for the local server (e.g. ws://localhost:8083). Empty → polling only. */
  localWsUrl: string;
  /** Reverb app key; must match REVERB_APP_KEY of the local server. */
  reverbAppKey: string;
}

function readEnvVar(name: string): string {
  try {
    const viteEnv = import.meta.env as Record<string, unknown>;
    const value = viteEnv[name];
    return typeof value === 'string' ? value.trim() : '';
  } catch {
    return '';
  }
}

const DEV_WS_URL = 'ws://localhost:8083';
const DEV_REVERB_APP_KEY = 'dev-local-key';

function isDev(): boolean {
  try {
    return import.meta.env.DEV === true;
  } catch {
    return false;
  }
}

export function readEnv(overrides: Partial<FrontendEnv> = {}): FrontendEnv {
  const dev = isDev();
  // Dev defaults match docker-compose (local Reverb on :8083 with dev-local-key).
  // In production builds an empty value disables WS and keeps polling enabled.
  const resolve = (override: string | undefined, name: string, devDefault: string): string => {
    if (override !== undefined) return override;
    const fromEnv = readEnvVar(name);
    if (fromEnv) return fromEnv;
    return dev ? devDefault : '';
  };
  return {
    cloudApiUrl: overrides.cloudApiUrl ?? readEnvVar('VITE_CLOUD_API_URL'),
    localApiUrl: overrides.localApiUrl ?? readEnvVar('VITE_LOCAL_API_URL'),
    localWsUrl: resolve(overrides.localWsUrl, 'VITE_LOCAL_WS_URL', DEV_WS_URL),
    reverbAppKey: resolve(overrides.reverbAppKey, 'VITE_REVERB_APP_KEY', DEV_REVERB_APP_KEY),
  };
}
