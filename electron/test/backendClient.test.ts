import { describe, expect, it } from 'vitest';
import {
  BackendClient,
  MAX_BRANDING_LOGO_BYTES,
  BackendError,
  deriveRealtimeWsUrl,
  describeBackendError,
  parseRealtimeConfig,
} from '../main/backendClient';
import { normalizeServerUrl } from '../shared/validation';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

type FetchCall = { url: string; init?: RequestInit };

function makeFetch(handler: (url: string, init: RequestInit) => Response | Promise<Response>): {
  fetchImpl: typeof fetch;
  calls: FetchCall[];
} {
  const calls: FetchCall[] = [];
  const fetchImpl = (async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    return handler(url, init ?? {});
  }) as typeof fetch;
  return { fetchImpl, calls };
}

function makeRoomBody() {
  return {
    room: { id: 'room-1', name: 'Ruang 1' },
    session: { id: 'session-1', status: 'active' },
    remaining_seconds: 600,
    queue: [],
    playback: { status: 'idle', current_item: null, position_seconds: 0, volume: 70 },
  };
}

describe('BackendClient.pair', () => {
  it('mengirim body pairing yang benar dan memetakan respons', async () => {
    const { fetchImpl, calls } = makeFetch(() =>
      jsonResponse({
        device_token: 'dev_1234567890abcdef',
        device_type: 'room_client',
        room_id: 'room-uuid-1',
        room_name: 'Ruang 1',
        site_name: 'Karaoke Harmoni',
      }),
    );
    const client = new BackendClient({ baseUrl: 'http://localhost:8080/', fetchImpl });
    const result = await client.pair('123456');

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('http://localhost:8080/api/local/devices/pair');
    expect(calls[0].init?.method).toBe('POST');
    const body = JSON.parse(String(calls[0].init?.body));
    expect(body).toEqual({ pairing_code: '123456', device_type: 'room_client' });
    expect(result).toEqual({
      deviceToken: 'dev_1234567890abcdef',
      roomId: 'room-uuid-1',
      roomName: 'Ruang 1',
      siteName: 'Karaoke Harmoni',
    });
  });

  it('memetakan 422/429/500 ke pesan yang ramah', async () => {
    const cases: Array<[number, unknown, string]> = [
      [422, { success: false, message: 'Kode kedaluwarsa' }, 'Kode kedaluwarsa'],
      [422, { success: false, errors: { pairing_code: ['Format salah'] } }, 'Format salah'],
      [429, {}, 'Terlalu banyak percobaan pairing. Coba lagi sebentar lagi.'],
      [500, {}, 'Local Server menolak pairing (HTTP 500).'],
    ];
    for (const [status, body, expected] of cases) {
      const { fetchImpl } = makeFetch(() => jsonResponse(body, status));
      const client = new BackendClient({ baseUrl: 'http://localhost:8080', fetchImpl });
      await expect(client.pair('123456')).rejects.toMatchObject({ kind: 'http', message: expected });
    }
  });

  it('menolak respons pairing tanpa token/room dan error jaringan', async () => {
    const { fetchImpl: badFetch } = makeFetch(() => jsonResponse({ room_id: 'r' }));
    const badClient = new BackendClient({ baseUrl: 'http://localhost:8080', fetchImpl: badFetch });
    await expect(badClient.pair('123456')).rejects.toMatchObject({ kind: 'parse' });

    const { fetchImpl: netFetch } = makeFetch(() => {
      throw new TypeError('fetch failed');
    });
    const netClient = new BackendClient({ baseUrl: 'http://localhost:8080', fetchImpl: netFetch });
    await expect(netClient.pair('123456')).rejects.toMatchObject({ kind: 'network' });
  });

  it('menolak baseUrl tidak valid saat konstruksi', () => {
    expect(() => new BackendClient({ baseUrl: 'ftp://x' })).toThrow(BackendError);
  });
});

describe('BackendClient.getRoomState & broadcastingAuth', () => {
  it('mengambil state dengan Bearer token dan menormalkannya', async () => {
    const { fetchImpl, calls } = makeFetch(() => jsonResponse(makeRoomBody()));
    const client = new BackendClient({ baseUrl: 'http://localhost:8080', fetchImpl });
    const state = await client.getRoomState('dev_token_abc');
    expect(calls[0].url).toBe('http://localhost:8080/api/local/room/state');
    expect(calls[0].init?.method).toBe('GET');
    expect((calls[0].init?.headers as Record<string, string>).Authorization).toBe(
      'Bearer dev_token_abc',
    );
    expect(state.room).toEqual({ id: 'room-1', name: 'Ruang 1' });
    expect(state.remaining_seconds).toBe(600);
  });

  it('memetakan 401 ke auth_error, 500 ke http, body rusak ke parse', async () => {
    const { fetchImpl: authFetch } = makeFetch(() =>
      jsonResponse({ success: false, code: 'INVALID_DEVICE_TOKEN', message: 'x' }, 401),
    );
    const authClient = new BackendClient({ baseUrl: 'http://localhost:8080', fetchImpl: authFetch });
    await expect(authClient.getRoomState('t')).rejects.toMatchObject({
      kind: 'auth',
      status: 401,
    });

    const { fetchImpl: httpFetch } = makeFetch(() => jsonResponse({}, 500));
    const httpClient = new BackendClient({ baseUrl: 'http://localhost:8080', fetchImpl: httpFetch });
    await expect(httpClient.getRoomState('t')).rejects.toMatchObject({ kind: 'http', status: 500 });

    const { fetchImpl: parseFetch } = makeFetch(() => new Response('<html>oops</html>', { status: 200 }));
    const parseClient = new BackendClient({
      baseUrl: 'http://localhost:8080',
      fetchImpl: parseFetch,
    });
    await expect(parseClient.getRoomState('t')).rejects.toMatchObject({ kind: 'parse' });
  });

  it('broadcastingAuth mengirim form socket_id/channel_name dengan Bearer token', async () => {
    const { fetchImpl, calls } = makeFetch(() => jsonResponse({ auth: 'key:sig' }));
    const client = new BackendClient({ baseUrl: 'http://localhost:8080', fetchImpl });
    const res = await client.broadcastingAuth('dev_tok', '123.456', 'private-room.r1');
    expect(res).toEqual({ auth: 'key:sig' });
    expect(calls[0].url).toBe('http://localhost:8080/broadcasting/auth');
    expect(calls[0].init?.method).toBe('POST');
    const headers = calls[0].init?.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer dev_tok');
    expect(headers['Content-Type']).toBe('application/x-www-form-urlencoded');
    const form = new URLSearchParams(String(calls[0].init?.body));
    expect(form.get('socket_id')).toBe('123.456');
    expect(form.get('channel_name')).toBe('private-room.r1');
  });

  it('broadcastingAuth menolak 403 dan respons tanpa auth', async () => {
    const { fetchImpl: denyFetch } = makeFetch(() => jsonResponse({}, 403));
    const denyClient = new BackendClient({ baseUrl: 'http://localhost:8080', fetchImpl: denyFetch });
    await expect(denyClient.broadcastingAuth('t', 's', 'c')).rejects.toMatchObject({ kind: 'auth' });

    const { fetchImpl: badFetch } = makeFetch(() => jsonResponse({ auth: '' }));
    const badClient = new BackendClient({ baseUrl: 'http://localhost:8080', fetchImpl: badFetch });
    await expect(badClient.broadcastingAuth('t', 's', 'c')).rejects.toMatchObject({ kind: 'parse' });
  });
});

describe('konfigurasi realtime & heartbeat', () => {
  it('fetchRealtimeConfig mengurai format signed host/port', async () => {
    const { fetchImpl, calls } = makeFetch(() =>
      jsonResponse({ reverb_app_key: 'kunci-asli', reverb_host: '127.0.0.1', reverb_port: 8083 }),
    );
    const client = new BackendClient({ baseUrl: 'http://localhost:8080', fetchImpl });
    await expect(client.fetchRealtimeConfig('dev_tok')).resolves.toEqual({
      key: 'kunci-asli',
      wsUrl: 'ws://127.0.0.1:8083',
    });
    expect(calls[0].url).toBe('http://localhost:8080/api/local/realtime/config');
    expect((calls[0].init?.headers as Record<string, string>).Authorization).toBe('Bearer dev_tok');
  });

  it('fetchRealtimeConfig mengembalikan null saat gagal/non-2xx', async () => {
    const { fetchImpl } = makeFetch(() => jsonResponse({}, 404));
    const client = new BackendClient({ baseUrl: 'http://localhost:8080', fetchImpl });
    await expect(client.fetchRealtimeConfig('dev_tok')).resolves.toBeNull();

    const { fetchImpl: netFetch } = makeFetch(() => {
      throw new Error('down');
    });
    const netClient = new BackendClient({ baseUrl: 'http://localhost:8080', fetchImpl: netFetch });
    await expect(netClient.fetchRealtimeConfig('dev_tok')).resolves.toBeNull();
  });

  it('parseRealtimeConfig menerima ws_url, http url, host+port, dan data terbungkus', () => {
    expect(parseRealtimeConfig({ data: { key: 'k', url: 'https://rt.test:9000' } }, 'https://srv.test')).toEqual(
      { key: 'k', wsUrl: 'wss://rt.test:9000' },
    );
    expect(parseRealtimeConfig({ app_key: 'k2', port: '9001' }, 'https://srv.test')).toEqual({
      key: 'k2',
      wsUrl: 'wss://srv.test:9001',
    });
    expect(parseRealtimeConfig({ key: 'k3', host: '10.0.0.5', port: 8083 }, 'http://srv.test')).toEqual({
      key: 'k3',
      wsUrl: 'ws://10.0.0.5:8083',
    });
    expect(parseRealtimeConfig({ key: '' }, 'http://srv.test')).toBeNull();
    expect(parseRealtimeConfig('x', 'http://srv.test')).toBeNull();
  });

  it('deriveRealtimeWsUrl memetakan http→ws dan https→wss', () => {
    expect(deriveRealtimeWsUrl('http://localhost:8080')).toBe('ws://localhost:8083');
    expect(deriveRealtimeWsUrl('https://karaoke.example')).toBe('wss://karaoke.example:8083');
    expect(deriveRealtimeWsUrl('http://10.0.0.2', 9000)).toBe('ws://10.0.0.2:9000');
    expect(normalizeServerUrl('https://karaoke.example/').ok).toBe(true);
  });

  it('reportPlaybackState mengirim heartbeat opsional', async () => {
    const { fetchImpl, calls } = makeFetch(() => jsonResponse({ success: true }));
    const client = new BackendClient({ baseUrl: 'http://localhost:8080', fetchImpl });
    await client.reportPlaybackState('dev_tok', {
      status: 'playing',
      positionSeconds: 42,
      videoId: 'dQw4w9WgXcQ',
    });
    expect(calls[0].url).toBe('http://localhost:8080/api/local/room/playback/state');
    expect(calls[0].init?.method).toBe('POST');
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({
      status: 'playing',
      position_seconds: 42,
      video_id: 'dQw4w9WgXcQ',
    });
    expect((calls[0].init?.headers as Record<string, string>).Authorization).toBe('Bearer dev_tok');
  });

  it('sendPlaybackCommand mengirim aksi playback ke endpoint lokal', async () => {
    const { fetchImpl, calls } = makeFetch(() => jsonResponse({ success: true }));
    const client = new BackendClient({ baseUrl: 'http://localhost:8080', fetchImpl });
    await client.sendPlaybackCommand('dev_tok', { action: 'skip' });
    await client.sendPlaybackCommand('dev_tok', {
      action: 'volume',
      volume: 150,
      positionSeconds: 12.9,
      videoId: 'dQw4w9WgXcQ',
    });
    expect(calls).toHaveLength(2);
    expect(calls[0].url).toBe('http://localhost:8080/api/local/room/playback');
    expect(calls[0].init?.method).toBe('POST');
    expect((calls[0].init?.headers as Record<string, string>).Authorization).toBe('Bearer dev_tok');
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({ action: 'skip' });
    expect(JSON.parse(String(calls[1].init?.body))).toEqual({
      action: 'volume',
      volume: 100,
      position_seconds: 12,
      video_id: 'dQw4w9WgXcQ',
    });
  });

  it('sendPlaybackCommand melempar BackendError saat ditolak server', async () => {
    const { fetchImpl } = makeFetch(() =>
      jsonResponse({ success: false, message: 'Aksi ditolak' }, 422),
    );
    const client = new BackendClient({ baseUrl: 'http://localhost:8080', fetchImpl });
    await expect(client.sendPlaybackCommand('dev_tok', { action: 'skip' })).rejects.toMatchObject({
      kind: 'http',
      status: 422,
      message: 'Aksi ditolak',
    });
  });

  it('describeBackendError mengenali BackendError dan Error', () => {
    expect(describeBackendError(new BackendError('http', 'rusak'))).toBe('rusak');
    expect(describeBackendError(new Error('boom'))).toBe('boom');
    expect(describeBackendError('aneh')).toBe('Terjadi kesalahan tidak dikenal.');
  });
});

describe('BackendClient.fetchPlaybackSource', () => {
  const VID = 'dQw4w9WgXcQ';
  const SIGNED_PATH =
    '/api/local/room/playback/stream/dQw4w9WgXcQ?expires=1790000000&signature=abc123';

  it('mengambil sumber dengan Bearer token dan me-resolve stream_url relatif ke origin server', async () => {
    const { fetchImpl, calls } = makeFetch(() =>
      jsonResponse({
        provider: 'youtubejs',
        stream_url: SIGNED_PATH,
        mime_type: 'video/mp4',
        expires_at: '2026-12-18T12:00:00+07:00',
      }),
    );
    const client = new BackendClient({
      baseUrl: 'http://192.168.1.10:8080',
      fetchImpl,
      sourceTimeoutMs: 123_000,
    });
    const result = await client.fetchPlaybackSource('dev_tok', VID);

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(`http://192.168.1.10:8080/api/local/room/playback/source/${VID}`);
    expect(calls[0].init?.method).toBe('GET');
    expect((calls[0].init?.headers as Record<string, string>).Authorization).toBe('Bearer dev_tok');
    expect(result).toEqual({
      provider: 'youtubejs',
      streamUrl: `http://192.168.1.10:8080${SIGNED_PATH}`,
      mimeType: 'video/mp4',
      expiresAt: '2026-12-18T12:00:00+07:00',
    });
  });

  it('menerima URL absolut same-origin dan menolak origin/skema lain', async () => {
    const ok = makeFetch(() =>
      jsonResponse({
        stream_url: `http://localhost:8080${SIGNED_PATH}`,
        mime_type: 'video/mp4',
      }),
    );
    const okClient = new BackendClient({ baseUrl: 'http://localhost:8080', fetchImpl: ok.fetchImpl });
    await expect(okClient.fetchPlaybackSource('t', VID)).resolves.toMatchObject({
      streamUrl: `http://localhost:8080${SIGNED_PATH}`,
      expiresAt: null,
    });

    for (const streamUrl of [
      'https://evil.test/stream.mp4',
      'http://localhost:9999/stream.mp4',
      'file:///etc/passwd',
      'javascript:alert(1)',
      '',
    ]) {
      const bad = makeFetch(() => jsonResponse({ stream_url: streamUrl, mime_type: 'video/mp4' }));
      const client = new BackendClient({ baseUrl: 'http://localhost:8080', fetchImpl: bad.fetchImpl });
      await expect(client.fetchPlaybackSource('t', VID)).rejects.toMatchObject({ kind: 'parse' });
    }
  });

  it('menolak respons tanpa stream_url/mime_type, body rusak, dan videoId tidak valid', async () => {
    const cases: unknown[] = [
      { mime_type: 'video/mp4' },
      { stream_url: SIGNED_PATH },
      { stream_url: SIGNED_PATH, mime_type: '' },
      [],
      null,
    ];
    for (const payload of cases) {
      const { fetchImpl } = makeFetch(() => jsonResponse(payload));
      const client = new BackendClient({ baseUrl: 'http://localhost:8080', fetchImpl });
      await expect(client.fetchPlaybackSource('t', VID)).rejects.toMatchObject({ kind: 'parse' });
    }

    const { fetchImpl: htmlFetch } = makeFetch(
      () => new Response('<html>error</html>', { status: 200 }),
    );
    const htmlClient = new BackendClient({ baseUrl: 'http://localhost:8080', fetchImpl: htmlFetch });
    await expect(htmlClient.fetchPlaybackSource('t', VID)).rejects.toMatchObject({ kind: 'parse' });

    const { fetchImpl, calls } = makeFetch(() => jsonResponse({}));
    const client = new BackendClient({ baseUrl: 'http://localhost:8080', fetchImpl });
    await expect(client.fetchPlaybackSource('t', '../admin')).rejects.toMatchObject({
      kind: 'validation',
    });
    expect(calls).toHaveLength(0);
  });

  it('memetakan 503 stream_unavailable, 422, 401/403, dan 500 ke BackendError', async () => {
    const { fetchImpl: unavailable } = makeFetch(() =>
      jsonResponse(
        { success: false, code: 'stream_unavailable', message: 'Sumber tidak tersedia.' },
        503,
      ),
    );
    const client503 = new BackendClient({ baseUrl: 'http://localhost:8080', fetchImpl: unavailable });
    await expect(client503.fetchPlaybackSource('t', VID)).rejects.toMatchObject({
      kind: 'http',
      status: 503,
      code: 'stream_unavailable',
      message: 'Sumber tidak tersedia.',
    });

    const { fetchImpl: invalid } = makeFetch(() =>
      jsonResponse({ success: false, errors: { video_id: ['Format salah'] } }, 422),
    );
    const client422 = new BackendClient({ baseUrl: 'http://localhost:8080', fetchImpl: invalid });
    await expect(client422.fetchPlaybackSource('t', VID)).rejects.toMatchObject({
      kind: 'http',
      status: 422,
      message: 'Format salah',
    });

    for (const status of [401, 403]) {
      const { fetchImpl } = makeFetch(() => jsonResponse({ message: 'Token ditolak' }, status));
      const client = new BackendClient({ baseUrl: 'http://localhost:8080', fetchImpl });
      await expect(client.fetchPlaybackSource('t', VID)).rejects.toMatchObject({
        kind: 'auth',
        status,
      });
    }

    const { fetchImpl: serverError } = makeFetch(() => jsonResponse({}, 500));
    const client500 = new BackendClient({ baseUrl: 'http://localhost:8080', fetchImpl: serverError });
    await expect(client500.fetchPlaybackSource('t', VID)).rejects.toMatchObject({
      kind: 'http',
      status: 500,
      message: 'Gagal menyiapkan sumber video (HTTP 500).',
    });
  });

  it('membedakan timeout dari error jaringan', async () => {
    const net = makeFetch(() => {
      throw new TypeError('fetch failed');
    });
    const netClient = new BackendClient({ baseUrl: 'http://localhost:8080', fetchImpl: net.fetchImpl });
    await expect(netClient.fetchPlaybackSource('t', VID)).rejects.toMatchObject({
      kind: 'network',
    });

    const timeoutFetch = ((_input: unknown, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('The operation timed out.', 'TimeoutError'));
        });
      })) as typeof fetch;
    const timeoutClient = new BackendClient({
      baseUrl: 'http://localhost:8080',
      fetchImpl: timeoutFetch,
      sourceTimeoutMs: 5,
    });
    await expect(timeoutClient.fetchPlaybackSource('t', VID)).rejects.toMatchObject({
      kind: 'timeout',
    });
  });
});

describe('BackendClient.fetchBrandingLogo', () => {
  const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

  function imageResponse(bytes: Uint8Array, contentType = 'image/png', status = 200): Response {
    return new Response(bytes, {
      status,
      headers: { 'Content-Type': contentType, 'Content-Length': String(bytes.byteLength) },
    });
  }

  it('mengambil byte logo dari baseUrl memakai path+query logo_url dan mengembalikan data URL', async () => {
    const { fetchImpl, calls } = makeFetch(() => imageResponse(PNG_BYTES, 'image/png; charset=binary'));
    const client = new BackendClient({ baseUrl: 'http://localhost:8080', fetchImpl });
    const result = await client.fetchBrandingLogo(
      'https://public.example.com/api/local/branding/logo?v=abc123def456',
    );

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('http://localhost:8080/api/local/branding/logo?v=abc123def456');
    expect(calls[0].init?.method).toBe('GET');
    expect((calls[0].init?.headers as Record<string, string>).Accept).toBe(
      'image/png, image/jpeg, image/webp',
    );
    expect(result).toEqual({
      mimeType: 'image/png',
      dataUrl: `data:image/png;base64,${Buffer.from(PNG_BYTES).toString('base64')}`,
    });
  });

  it('menerima logo_url relatif dan tipe image/jpeg atau image/webp', async () => {
    for (const mime of ['image/jpeg', 'image/webp']) {
      const { fetchImpl, calls } = makeFetch(() => imageResponse(PNG_BYTES, mime));
      const client = new BackendClient({ baseUrl: 'http://localhost:8080', fetchImpl });
      const result = await client.fetchBrandingLogo('/api/local/branding/logo?v=v1');
      expect(calls[0].url).toBe('http://localhost:8080/api/local/branding/logo?v=v1');
      expect(result?.mimeType).toBe(mime);
      expect(result?.dataUrl.startsWith(`data:${mime};base64,`)).toBe(true);
    }
  });

  it('menolak Content-Type non-gambar walau status 200', async () => {
    for (const contentType of ['text/html', 'application/json', 'image/svg+xml', 'image/gif', '']) {
      const { fetchImpl } = makeFetch(() =>
        new Response('<html>bukan logo</html>', {
          status: 200,
          headers: contentType ? { 'Content-Type': contentType } : {},
        }),
      );
      const client = new BackendClient({ baseUrl: 'http://localhost:8080', fetchImpl });
      await expect(
        client.fetchBrandingLogo('/api/local/branding/logo?v=x'),
      ).resolves.toBeNull();
    }
  });

  it('menolak respons yang melebihi batas ukuran (header maupun byte aktual)', async () => {
    const big = new Uint8Array(MAX_BRANDING_LOGO_BYTES + 1);
    const { fetchImpl: bigFetch } = makeFetch(() => imageResponse(big));
    const bigClient = new BackendClient({ baseUrl: 'http://localhost:8080', fetchImpl: bigFetch });
    await expect(bigClient.fetchBrandingLogo('/api/local/branding/logo?v=big')).resolves.toBeNull();

    const { fetchImpl: headerFetch } = makeFetch(() =>
      new Response(new Uint8Array([1, 2, 3]), {
        status: 200,
        headers: {
          'Content-Type': 'image/png',
          'Content-Length': String(MAX_BRANDING_LOGO_BYTES + 1),
        },
      }),
    );
    const headerClient = new BackendClient({
      baseUrl: 'http://localhost:8080',
      fetchImpl: headerFetch,
    });
    await expect(
      headerClient.fetchBrandingLogo('/api/local/branding/logo?v=header'),
    ).resolves.toBeNull();

    const empty = new Response(new Uint8Array(0), {
      status: 200,
      headers: { 'Content-Type': 'image/png' },
    });
    const { fetchImpl: emptyFetch } = makeFetch(() => empty);
    const emptyClient = new BackendClient({
      baseUrl: 'http://localhost:8080',
      fetchImpl: emptyFetch,
    });
    await expect(emptyClient.fetchBrandingLogo('/api/local/branding/logo?v=empty')).resolves.toBeNull();
  });

  it('mengembalikan null tanpa throw untuk 404/500, timeout, dan error jaringan', async () => {
    for (const status of [404, 500, 503]) {
      const { fetchImpl } = makeFetch(() => new Response('{}', { status }));
      const client = new BackendClient({ baseUrl: 'http://localhost:8080', fetchImpl });
      await expect(client.fetchBrandingLogo('/api/local/branding/logo?v=a')).resolves.toBeNull();
    }

    const { fetchImpl: netFetch } = makeFetch(() => {
      throw new TypeError('fetch failed');
    });
    const netClient = new BackendClient({ baseUrl: 'http://localhost:8080', fetchImpl: netFetch });
    await expect(netClient.fetchBrandingLogo('/api/local/branding/logo?v=a')).resolves.toBeNull();

    const timeoutFetch = ((_input: unknown, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('The operation timed out.', 'TimeoutError'));
        });
      })) as typeof fetch;
    const timeoutClient = new BackendClient({
      baseUrl: 'http://localhost:8080',
      fetchImpl: timeoutFetch,
      timeoutMs: 5,
    });
    await expect(
      timeoutClient.fetchBrandingLogo('/api/local/branding/logo?v=a'),
    ).resolves.toBeNull();
  });

  it('menolak URL kosong, skema non-http, dan path di luar endpoint logo tanpa fetch', async () => {
    const { fetchImpl, calls } = makeFetch(() => imageResponse(PNG_BYTES));
    const client = new BackendClient({ baseUrl: 'http://localhost:8080', fetchImpl });
    for (const logoUrl of [
      '',
      '   ',
      'javascript:alert(1)',
      'https://public.example.com/api/local/branding/other?v=1',
      'https://public.example.com/logo.png',
    ]) {
      await expect(client.fetchBrandingLogo(logoUrl)).resolves.toBeNull();
    }
    expect(calls).toHaveLength(0);
  });
});
