import { describe, expect, it } from 'vitest';
import { ApiError } from './errors';
import type { FetchLike } from './http';
import { LocalClient, pairDevice } from './local';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

interface Captured {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
  form?: string;
  formData?: FormData;
}

function captureFetch(responses: Array<{ status?: number; body: unknown }> = []): {
  fetchImpl: FetchLike;
  calls: Captured[];
} {
  const calls: Captured[] = [];
  const fetchImpl: FetchLike = async (url, init) => {
    const headers = (init?.headers ?? {}) as Record<string, string>;
    const rawBody = init?.body ?? undefined;
    const isForm = headers['Content-Type'] === 'application/x-www-form-urlencoded';
    const isFormData = typeof FormData !== 'undefined' && rawBody instanceof FormData;
    calls.push({
      url,
      method: init?.method ?? 'GET',
      headers,
      body: rawBody && !isForm && !isFormData ? JSON.parse(String(rawBody)) : undefined,
      form: rawBody && isForm ? String(rawBody) : undefined,
      formData: isFormData ? (rawBody as FormData) : undefined,
    });
    const next = responses.shift() ?? { body: { ok: true } };
    return jsonResponse(next.body, next.status ?? 200);
  };
  return { fetchImpl, calls };
}

describe('LocalClient auth and pairing', () => {
  it('logs in, validates /me with bearer token and logs out', async () => {
    const { fetchImpl, calls } = captureFetch([
      { body: { token: '2|xyz', user: { id: 'u1', role: 'owner' } } },
      { body: { user: { id: 'u1', role: 'owner' }, license: { status: 'active' } } },
      { body: { message: 'Logged out.' } },
    ]);
    const client = new LocalClient({ baseUrl: 'http://localhost:8080', fetchImpl });
    const login = await client.login('owner@karaoke.local', 'password');
    expect(login.token).toBe('2|xyz');
    expect(calls[0].url).toBe('http://localhost:8080/api/local/login');
    expect(calls[0].headers.Authorization).toBeUndefined();

    client.setToken(login.token);
    const me = await client.me();
    expect(me.user.id).toBe('u1');
    expect(me.license.status).toBe('active');
    await client.logout();

    expect(calls[1].url).toBe('http://localhost:8080/api/local/me');
    expect(calls[1].headers.Authorization).toBe('Bearer 2|xyz');
    expect(calls[2].url).toBe('http://localhost:8080/api/local/logout');
    expect(calls[2].method).toBe('POST');
  });

  it('pairs a tablet device without a portal token', async () => {
    const pairPayload = {
      device_token: 'dev_abc',
      device_type: 'tablet',
      room_id: 'room-1',
      room_name: 'Ruang 1',
      site_name: 'Karaoke Harmoni',
    };
    const { fetchImpl, calls } = captureFetch([{ status: 200, body: pairPayload }]);
    const client = new LocalClient({ baseUrl: 'http://localhost:8080', fetchImpl, token: 'should-not-be-sent' });
    const result = await client.pairDevice({ pairing_code: '123456', device_type: 'tablet' });

    expect(result).toEqual(pairPayload);
    expect(calls[0].url).toBe('http://localhost:8080/api/local/devices/pair');
    expect(calls[0].method).toBe('POST');
    expect(calls[0].body).toEqual({ pairing_code: '123456', device_type: 'tablet' });
    expect(calls[0].headers.Authorization).toBeUndefined();
  });

  it('exposes a standalone pairDevice auth helper', async () => {
    const { fetchImpl, calls } = captureFetch([
      { body: { device_token: 'dev_x', device_type: 'room_client' } },
    ]);
    await pairDevice({ pairing_code: '654321', device_type: 'room_client' }, { baseUrl: '', fetchImpl });
    expect(calls[0].url).toBe('/api/local/devices/pair');
    expect(calls[0].body).toEqual({ pairing_code: '654321', device_type: 'room_client' });
  });
});

describe('LocalClient waitress calls', () => {
  const call = {
    id: 'wc1',
    room_id: 'r1',
    room_name: 'Ruang 1',
    session_id: 's1',
    device_id: 'd1',
    status: 'pending',
    requested_at: '2026-12-19T10:00:00+07:00',
    resolved_at: null,
    resolved_by_user_id: null,
    resolved_by_name: null,
    resolution: null,
  };

  it('calls the waitress with the tablet device token and reports idempotency', async () => {
    const { fetchImpl, calls } = captureFetch([
      { status: 201, body: { ...call, already_pending: false } },
      { status: 200, body: { ...call, already_pending: true } },
    ]);
    const client = new LocalClient({ baseUrl: 'http://localhost:8080', fetchImpl, token: 'dev_token' });

    const created = await client.callWaitress();
    const existing = await client.callWaitress();

    expect(calls.map((entry) => `${entry.method} ${entry.url}`)).toEqual([
      'POST http://localhost:8080/api/local/room/waitress-calls',
      'POST http://localhost:8080/api/local/room/waitress-calls',
    ]);
    expect(created.already_pending).toBe(false);
    expect(existing.already_pending).toBe(true);
    for (const entry of calls) {
      expect(entry.headers.Authorization).toBe('Bearer dev_token');
    }
  });

  it('lists calls by status and resolves by id', async () => {
    const { fetchImpl, calls } = captureFetch([
      { body: [call] },
      { body: [] },
      { body: [call] },
      { body: { ...call, status: 'resolved', resolution: 'resolved_by_staff' } },
    ]);
    const client = new LocalClient({ baseUrl: 'http://localhost:8080', fetchImpl, token: 'tok' });

    await client.listWaitressCalls();
    await client.listWaitressCalls('resolved');
    await client.listWaitressCalls('all');
    const resolved = await client.resolveWaitressCall('wc/1');

    expect(calls.map((entry) => `${entry.method} ${entry.url}`)).toEqual([
      'GET http://localhost:8080/api/local/waitress-calls',
      'GET http://localhost:8080/api/local/waitress-calls?status=resolved',
      'GET http://localhost:8080/api/local/waitress-calls?status=all',
      'POST http://localhost:8080/api/local/waitress-calls/wc%2F1/resolve',
    ]);
    expect(resolved.resolution).toBe('resolved_by_staff');
  });
});

describe('LocalClient rooms, devices and branding', () => {
  it('covers room, room type and device management endpoints', async () => {
    const { fetchImpl, calls } = captureFetch();
    const client = new LocalClient({ fetchImpl, token: 'tok' });

    await client.getDashboard();
    await client.getLicense();
    await client.refreshLicense();
    await client.listRooms();
    await client.createRoom({ name: 'Ruang 1', room_type_id: 'rt1', hourly_rate: 75000, status: 'available' });
    await client.updateRoom('r1', { hourly_rate: 80000 });
    await client.toggleRoomLock('r1');
    await client.deleteRoom('r1');
    await client.listRoomTypes();
    await client.createRoomType({ name: 'VIP', hourly_rate: 120000, description: 'Besar' });
    await client.updateRoomType('rt1', { hourly_rate: 90000 });
    await client.deleteRoomType('rt1');
    await client.createPairingCode('r1');
    await client.listDevices();
    await client.revokeDevice('r1', 'tablet');

    expect(calls.map((call) => `${call.method} ${call.url}`)).toEqual([
      'GET /api/local/dashboard',
      'GET /api/local/license',
      'POST /api/local/license/refresh',
      'GET /api/local/rooms',
      'POST /api/local/rooms',
      'PATCH /api/local/rooms/r1',
      'POST /api/local/rooms/r1/toggle-lock',
      'DELETE /api/local/rooms/r1',
      'GET /api/local/room-types',
      'POST /api/local/room-types',
      'PATCH /api/local/room-types/rt1',
      'DELETE /api/local/room-types/rt1',
      'POST /api/local/rooms/r1/pairing-code',
      'GET /api/local/devices',
      'DELETE /api/local/rooms/r1/devices/tablet',
    ]);
    expect(calls[4].body).toEqual({ name: 'Ruang 1', room_type_id: 'rt1', hourly_rate: 75000, status: 'available' });
    expect(calls[5].body).toEqual({ hourly_rate: 80000 });
  });

  it('returns branding data and surfaces 404 clearly', async () => {
    const { fetchImpl, calls } = captureFetch([
      {
        body: {
          site_name: 'Karaoke Harmoni',
          tagline: '',
          logo_url: '',
          primary_color: '#7c5cff',
          secondary_color: '#22d3ee',
          receipt_footer: 'Terima kasih',
        },
      },
      { status: 404, body: { success: false, code: 'not_found', message: 'Not found.', errors: {} } },
    ]);
    const client = new LocalClient({ fetchImpl, token: 'tok' });
    const branding = await client.getBranding();
    expect(branding.site_name).toBe('Karaoke Harmoni');
    expect(calls[0].url).toBe('/api/local/branding');

    const error = (await client.getBranding().catch((caught: unknown) => caught)) as ApiError;
    expect(error).toBeInstanceOf(ApiError);
    expect(error.isNotFound).toBe(true);

    await client.updateBranding({
      site_name: 'Baru',
      tagline: 'Karaoke seru',
      primary_color: '#111111',
      secondary_color: '#222222',
      receipt_footer: 'Sampai jumpa',
    });
    expect(calls[2].method).toBe('PUT');
    expect(calls[2].url).toBe('/api/local/branding');
  });

  it('uploads and deletes the branding logo with multipart form data', async () => {
    const { fetchImpl, calls } = captureFetch([
      {
        body: {
          site_name: 'Karaoke Harmoni',
          tagline: '',
          logo_url: 'https://local.test/api/local/branding/logo?v=abc123def456',
          primary_color: '#111111',
          secondary_color: '#222222',
          receipt_footer: '',
        },
      },
      {
        body: {
          site_name: 'Karaoke Harmoni',
          tagline: '',
          logo_url: '',
          primary_color: '#111111',
          secondary_color: '#222222',
          receipt_footer: '',
        },
      },
    ]);
    const client = new LocalClient({ fetchImpl, token: 'tok' });
    const file = new File([new Uint8Array([137, 80, 78, 71])], 'logo.png', { type: 'image/png' });

    const uploaded = await client.uploadBrandingLogo(file);
    expect(uploaded.logo_url).toContain('/api/local/branding/logo?v=');
    expect(calls[0].method).toBe('POST');
    expect(calls[0].url).toBe('/api/local/branding/logo');
    expect(calls[0].headers['Content-Type']).toBeUndefined();
    expect(calls[0].formData).toBeInstanceOf(FormData);
    const sent = calls[0].formData?.get('logo');
    expect(sent).toBeInstanceOf(File);
    expect((sent as File).name).toBe('logo.png');
    expect((sent as File).type).toBe('image/png');

    const removed = await client.deleteBrandingLogo();
    expect(removed.logo_url).toBe('');
    expect(calls[1].method).toBe('DELETE');
    expect(calls[1].url).toBe('/api/local/branding/logo');
  });
});

describe('LocalClient room device endpoints and sessions', () => {
  it('calls room state, youtube search, queue and playback', async () => {
    const { fetchImpl, calls } = captureFetch();
    const client = new LocalClient({ fetchImpl, token: 'dev_token' });

    await client.getRoomState();
    await client.searchYouTube('lagu dangdut', 8);
    await client.enqueueSong({ youtube_url: 'https://youtu.be/dQw4w9WgXcQ' });
    await client.sendPlaybackCommand({ action: 'volume', volume: 70 });
    await client.reportPlaybackState({ status: 'playing', position_seconds: 12, video_id: 'dQw4w9WgXcQ' });
    await client.removeQueueItem('item-1');
    await client.getPlaybackSource('dQw4w9WgXcQ');

    expect(calls.map((call) => `${call.method} ${call.url}`)).toEqual([
      'GET /api/local/room/state',
      'GET /api/local/room/youtube/search?q=lagu+dangdut&maxResults=8',
      'POST /api/local/room/queue',
      'POST /api/local/room/playback',
      'POST /api/local/room/playback/state',
      'DELETE /api/local/room/queue/item-1',
      'GET /api/local/room/playback/source/dQw4w9WgXcQ',
    ]);
    expect(calls[2].body).toEqual({ youtube_url: 'https://youtu.be/dQw4w9WgXcQ' });
    expect(calls[3].body).toEqual({ action: 'volume', volume: 70 });
    for (const call of calls) {
      expect(call.headers.Authorization).toBe('Bearer dev_token');
    }
  });

  it('sends session start, extend and end payloads (with Idempotency-Key)', async () => {
    const { fetchImpl, calls } = captureFetch([
      {
        body: {
          session: { id: 's1', is_prepaid: true },
          transaction: { id: 't1', is_prepaid: true, billing_minutes: 60 },
          receipt: { receipt_number: 'INV-20261217-0001', is_prepaid: true },
        },
      },
      {
        body: {
          session: { id: 's1', is_prepaid: true },
          transaction: { id: 't2', is_prepaid: true, billing_minutes: 60 },
          receipt: { receipt_number: 'INV-20261217-0002', is_prepaid: true },
        },
      },
      { body: { session: { id: 's1', is_prepaid: true } } },
    ]);
    const client = new LocalClient({ fetchImpl, token: 'tok' });

    const started = await client.startSession(
      {
        room_id: 'r1',
        duration_minutes: 60,
        payment_method: 'cash',
        cash_received: 100000,
        note: 'bayar di muka',
      },
      { idempotencyKey: 'start-1' },
    );
    const extended = await client.extendSession(
      's1',
      { duration_minutes: 60, payment_method: 'transfer' },
      { idempotencyKey: 'extend-1' },
    );
    const ended = await client.endSession('s1', {}, { idempotencyKey: 'end-1' });

    expect(calls.map((call) => `${call.method} ${call.url}`)).toEqual([
      'POST /api/local/sessions/start',
      'POST /api/local/sessions/s1/extend',
      'POST /api/local/sessions/s1/end',
    ]);
    expect(calls[0].body).toEqual({
      room_id: 'r1',
      duration_minutes: 60,
      payment_method: 'cash',
      cash_received: 100000,
      note: 'bayar di muka',
    });
    expect(calls[0].headers['Idempotency-Key']).toBe('start-1');
    expect(calls[1].body).toEqual({ duration_minutes: 60, payment_method: 'transfer' });
    expect(calls[1].headers['Idempotency-Key']).toBe('extend-1');
    expect(calls[2].body).toEqual({});
    expect(calls[2].headers['Idempotency-Key']).toBe('end-1');
    expect(started.transaction.id).toBe('t1');
    expect(started.receipt.receipt_number).toBe('INV-20261217-0001');
    expect(extended.receipt?.receipt_number).toBe('INV-20261217-0002');
    expect(ended.session.is_prepaid).toBe(true);
    expect(ended.receipt).toBeUndefined();
  });

  it('keeps legacy end payload fields and optional idempotency header', async () => {
    const { fetchImpl, calls } = captureFetch();
    const client = new LocalClient({ fetchImpl, token: 'tok' });

    await client.endSession('s1', {
      payment_method: 'cash',
      amount: 60000,
      cash_received: 100000,
      note: 'ok',
    });

    expect(calls[0].body).toEqual({
      payment_method: 'cash',
      amount: 60000,
      cash_received: 100000,
      note: 'ok',
    });
    expect(calls[0].headers['Idempotency-Key']).toBeUndefined();
  });

  it('covers transactions, reports, users and broadcasting auth', async () => {
    const { fetchImpl, calls } = captureFetch();
    const client = new LocalClient({ baseUrl: 'http://localhost:8080', fetchImpl, token: 'tok' });

    await client.listTransactions({ from: '2026-12-01', to: '2026-12-11', limit: 50 });
    await client.getReport({ from: '2026-12-01', to: '2026-12-11', group_by: 'room' });
    await client.listUsers();
    await client.createUser({
      name: 'Kasir',
      email: 'kasir@karaoke.local',
      password: 'password123',
      role: 'cashier',
      is_active: true,
    });
    await client.updateUser('u2', { is_active: false });
    await client.deleteUser('u2');
    await client.broadcastingAuth({ socket_id: '1.2', channel_name: 'private-room.r1' });

    expect(calls.map((call) => `${call.method} ${call.url}`)).toEqual([
      'GET http://localhost:8080/api/local/transactions?from=2026-12-01&to=2026-12-11&limit=50',
      'GET http://localhost:8080/api/local/reports?from=2026-12-01&to=2026-12-11&group_by=room',
      'GET http://localhost:8080/api/local/users',
      'POST http://localhost:8080/api/local/users',
      'PATCH http://localhost:8080/api/local/users/u2',
      'DELETE http://localhost:8080/api/local/users/u2',
      'POST http://localhost:8080/broadcasting/auth',
    ]);
    expect(calls[6].form).toBe('socket_id=1.2&channel_name=private-room.r1');
    expect(calls[6].headers['Content-Type']).toBe('application/x-www-form-urlencoded');
    expect(calls[6].headers.Authorization).toBe('Bearer tok');
  });

  it('propagates error envelopes with code lookup', async () => {
    const fetchImpl: FetchLike = async () =>
      jsonResponse(
        { success: false, code: 'room_limit_reached', message: 'Batas ruangan tercapai.', errors: {} },
        422,
      );
    const client = new LocalClient({ fetchImpl, token: 'tok' });
    const error = (await client
      .createRoom({ name: 'R7', room_type_id: 'rt', hourly_rate: 50000, status: 'available' })
      .catch((caught: unknown) => caught)) as ApiError;
    expect(error.code).toBe('room_limit_reached');
    expect(error.status).toBe(422);
    expect(error.message).toBe('Batas ruangan tercapai.');
  });
});
