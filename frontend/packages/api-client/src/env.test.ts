import { afterEach, describe, expect, it, vi } from 'vitest';
import { readEnv } from './env';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('readEnv', () => {
  it('uses explicit overrides verbatim', () => {
    const env = readEnv({
      cloudApiUrl: 'https://cloud.example.test',
      localApiUrl: 'https://local.example.test',
      localWsUrl: 'wss://local.example.test:8083',
      reverbAppKey: 'prod-key',
    });
    expect(env).toEqual({
      cloudApiUrl: 'https://cloud.example.test',
      localApiUrl: 'https://local.example.test',
      localWsUrl: 'wss://local.example.test:8083',
      reverbAppKey: 'prod-key',
    });
  });

  it('allows disabling realtime with an empty override', () => {
    const env = readEnv({ localWsUrl: '', reverbAppKey: '' });
    expect(env.localWsUrl).toBe('');
    expect(env.reverbAppKey).toBe('');
  });

  it('provides dev defaults for the local Reverb connection', () => {
    const env = readEnv();
    expect(env.cloudApiUrl).toBe('');
    expect(env.localApiUrl).toBe('');
    expect(env.localWsUrl).toBe('ws://localhost:8083');
    expect(env.reverbAppKey).toBe('dev-local-key');
  });

  it('reads and trims VITE_* values from import.meta.env', () => {
    vi.stubEnv('VITE_LOCAL_WS_URL', '  ws://realtime.example.test:8083  ');
    vi.stubEnv('VITE_REVERB_APP_KEY', ' local-key ');
    const env = readEnv();
    expect(env.localWsUrl).toBe('ws://realtime.example.test:8083');
    expect(env.reverbAppKey).toBe('local-key');
  });

  it('lets explicit overrides, including empty strings, win over environment values', () => {
    vi.stubEnv('VITE_LOCAL_WS_URL', 'ws://realtime.example.test:8083');
    vi.stubEnv('VITE_REVERB_APP_KEY', 'local-key');
    const env = readEnv({ localWsUrl: '', reverbAppKey: '' });
    expect(env.localWsUrl).toBe('');
    expect(env.reverbAppKey).toBe('');
  });

  it('keeps realtime disabled in production when VITE_* values are missing', () => {
    vi.stubEnv('DEV', false);
    vi.stubEnv('VITE_LOCAL_WS_URL', undefined);
    vi.stubEnv('VITE_REVERB_APP_KEY', undefined);
    const env = readEnv();
    expect(env.localWsUrl).toBe('');
    expect(env.reverbAppKey).toBe('');
  });
});
