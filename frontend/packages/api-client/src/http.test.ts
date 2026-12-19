import { describe, expect, it, vi } from 'vitest';
import { ApiError } from './errors';
import { HttpClient, buildQueryString, joinUrl } from './http';
import type { FetchLike } from './http';

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

describe('HttpClient', () => {
  it('returns the flat success body and sends correlation + auth headers', async () => {
    const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
    const fetchImpl: FetchLike = async (url, init) => {
      calls.push({ url, init });
      return jsonResponse({ id: 'room-1', name: 'Ruang 1' }, 200, {
        'X-Request-Id': 'srv-req-1',
        'X-Server-Time': '2026-12-11T10:00:00+07:00',
      });
    };
    const http = new HttpClient({ baseUrl: 'http://localhost:8080/', fetchImpl });
    const result = await http.requestWithMeta<{ id: string; name: string }>({
      path: '/api/local/rooms/room-1',
      token: 'secret-token',
      query: { limit: 5, empty: undefined, flag: true },
    });

    expect(result.data).toEqual({ id: 'room-1', name: 'Ruang 1' });
    expect(result.requestId).toBe('srv-req-1');
    expect(result.serverTime).toBe('2026-12-11T10:00:00+07:00');
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('http://localhost:8080/api/local/rooms/room-1?limit=5&flag=true');
    const headers = calls[0].init?.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer secret-token');
    expect(headers.Accept).toBe('application/json');
    expect(headers['X-Request-Id']).toBeTruthy();
    expect(calls[0].init?.method).toBe('GET');
  });

  it('serializes JSON bodies and skips Authorization without a token', async () => {
    let capturedInit: RequestInit | undefined;
    const fetchImpl: FetchLike = async (_url, init) => {
      capturedInit = init;
      return jsonResponse({ token: 't', user: { id: 'u1' } });
    };
    const http = new HttpClient({ baseUrl: '', fetchImpl });
    await http.request({
      method: 'POST',
      path: '/api/cloud/login',
      body: { email: 'a@b.c', password: 'secret' },
    });
    const headers = capturedInit?.headers as Record<string, string>;
    expect(headers.Authorization).toBeUndefined();
    expect(headers['Content-Type']).toBe('application/json');
    expect(capturedInit?.body).toBe(JSON.stringify({ email: 'a@b.c', password: 'secret' }));
  });

  it('parses the error envelope into ApiError with code, message and field errors', async () => {
    const fetchImpl: FetchLike = async () =>
      jsonResponse(
        {
          success: false,
          code: 'validation_error',
          message: 'Data tidak valid.',
          errors: { room_id: ['Ruangan tidak tersedia.'] },
          meta: { request_id: 'req-xyz' },
        },
        422,
      );
    const http = new HttpClient({ fetchImpl });

    await expect(http.request({ path: '/api/local/sessions/start', method: 'POST', body: {} })).rejects.toMatchObject({
      name: 'ApiError',
      status: 422,
      code: 'validation_error',
      message: 'Data tidak valid.',
      errors: { room_id: ['Ruangan tidak tersedia.'] },
      requestId: 'req-xyz',
    });

    const error = await http.request({ path: '/x' }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).displayMessage()).toContain('Ruangan tidak tersedia.');
  });

  it('falls back to status-based defaults for non-envelope errors', async () => {
    const http = new HttpClient({
      fetchImpl: async () => new Response('gateway down', { status: 502 }),
    });
    const error = (await http.request({ path: '/x' }).catch((caught: unknown) => caught)) as ApiError;
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(502);
    expect(error.code).toBe('bad_gateway');
    expect(error.message).toBe('gateway down');
  });

  it('maps network failures and timeouts to ApiError status 0', async () => {
    const offline = new HttpClient({
      fetchImpl: async () => {
        throw new TypeError('fetch failed');
      },
    });
    const networkError = (await offline.request({ path: '/x' }).catch((caught: unknown) => caught)) as ApiError;
    expect(networkError).toBeInstanceOf(ApiError);
    expect(networkError.status).toBe(0);
    expect(networkError.code).toBe('network_error');

    const hanging: FetchLike = (_url, init) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('Aborted', 'AbortError'));
        });
      });
    const slow = new HttpClient({ fetchImpl: hanging, timeoutMs: 20 });
    const timeoutError = (await slow.request({ path: '/x' }).catch((caught: unknown) => caught)) as ApiError;
    expect(timeoutError).toBeInstanceOf(ApiError);
    expect(timeoutError.status).toBe(0);
    expect(timeoutError.code).toBe('request_timeout');
  });

  it('supports aborting an in-flight request with an external signal', async () => {
    const controller = new AbortController();
    const hanging: FetchLike = (_url, init) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      });
    const http = new HttpClient({ fetchImpl: hanging, timeoutMs: 5000 });
    const pending = http.request({ path: '/x', signal: controller.signal });
    controller.abort();
    const error = (await pending.catch((caught: unknown) => caught)) as ApiError;
    expect(error.code).toBe('request_aborted');
  });

  it('builds urls and query strings', () => {
    expect(joinUrl('', '/api/local/health')).toBe('/api/local/health');
    expect(joinUrl('http://localhost:8080/', '/api/local/health')).toBe('http://localhost:8080/api/local/health');
    expect(buildQueryString({ a: 1, b: 'x', c: undefined, d: null, e: '' })).toBe('?a=1&b=x');
    expect(buildQueryString({})).toBe('');
  });

  it('uses a global fetch fallback when no fetch implementation is injected', async () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse({ ok: true }));
    try {
      const http = new HttpClient();
      await expect(http.request({ path: '/api/local/health' })).resolves.toEqual({ ok: true });
      expect(spy).toHaveBeenCalledOnce();
    } finally {
      spy.mockRestore();
    }
  });
});
