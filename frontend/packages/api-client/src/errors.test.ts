import { describe, expect, it } from 'vitest';
import { ApiError, DEFAULT_RETRY_AFTER_SECONDS, parseApiError } from './errors';
import { HttpClient } from './http';

function jsonResponse(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

describe('parseApiError Retry-After', () => {
  it('prefers the Retry-After response header over the payload', () => {
    const error = parseApiError(
      429,
      { code: 'too_many_requests', message: 'Coba lagi.', retry_after: 12 },
      new Headers({ 'Retry-After': '4' }),
    );

    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(429);
    expect(error.retryAfter).toBe(4);
  });

  it('falls back to payload retry_after when the header is missing', () => {
    const body = parseApiError(429, { code: 'too_many_requests', retry_after: 9 }, new Headers());
    expect(body.retryAfter).toBe(9);

    const nested = parseApiError(
      429,
      { error: { code: 'too_many_requests', retry_after: 6 } },
      new Headers(),
    );
    expect(nested.retryAfter).toBe(6);

    const meta = parseApiError(
      429,
      { meta: { retry_after: '8' } },
      new Headers(),
    );
    expect(meta.retryAfter).toBe(8);
  });

  it('accepts a request id string plus response headers as separate arguments', () => {
    const error = parseApiError(
      429,
      { message: 'Coba lagi.', retry_after: 12 },
      'req-header-id',
      new Headers({ 'Retry-After': '3', 'X-Request-Id': 'req-alt' }),
    );

    expect(error.retryAfter).toBe(3);
    expect(error.requestId).toBe('req-header-id');
  });

  it('uses a safe default when a 429 has no usable Retry-After', () => {
    expect(parseApiError(429, { code: 'too_many_requests' }, new Headers()).retryAfter).toBe(
      DEFAULT_RETRY_AFTER_SECONDS,
    );
    expect(
      parseApiError(429, { retry_after: 'nope' }, new Headers({ 'Retry-After': 'invalid' }))
        .retryAfter,
    ).toBe(DEFAULT_RETRY_AFTER_SECONDS);
    expect(parseApiError(429, { retry_after: 0 }, new Headers()).retryAfter).toBe(
      DEFAULT_RETRY_AFTER_SECONDS,
    );
  });

  it('ceils fractional seconds and clamps values below one second', () => {
    expect(parseApiError(429, {}, new Headers({ 'Retry-After': '2.2' })).retryAfter).toBe(3);
    expect(parseApiError(429, { retry_after: 0.1 }, new Headers()).retryAfter).toBe(1);
  });

  it('leaves retryAfter unset for non-429 errors without a Retry-After header', () => {
    const error = parseApiError(503, { code: 'youtube_search_unavailable' }, new Headers());
    expect(error.retryAfter).toBeUndefined();
  });
});

describe('HttpClient Retry-After propagation', () => {
  it('passes response headers through on success', async () => {
    const http = new HttpClient({
      fetchImpl: async () =>
        jsonResponse({ items: [] }, 200, { 'X-Request-Id': 'ok-1', 'Retry-After': '5' }),
    });

    const result = await http.requestWithMeta<{ items: unknown[] }>({ path: '/room/catalog' });
    expect(result.headers.get('X-Request-Id')).toBe('ok-1');
    expect(result.headers.get('Retry-After')).toBe('5');
  });

  it('throws ApiError with retryAfter parsed from headers or payload on 429', async () => {
    const fromHeader = new HttpClient({
      fetchImpl: async () =>
        jsonResponse(
          { success: false, code: 'too_many_requests', message: 'Coba lagi nanti.', retry_after: 20 },
          429,
          { 'Retry-After': '7', 'X-Request-Id': 'rl-1' },
        ),
    });

    const headerError = (await fromHeader
      .request({ path: '/room/youtube/search' })
      .catch((caught: unknown) => caught)) as ApiError;
    expect(headerError).toBeInstanceOf(ApiError);
    expect(headerError.status).toBe(429);
    expect(headerError.retryAfter).toBe(7);
    expect(headerError.requestId).toBe('rl-1');

    const fromPayload = new HttpClient({
      fetchImpl: async () =>
        jsonResponse(
          { success: false, code: 'too_many_requests', message: 'Coba lagi nanti.', retry_after: 11 },
          429,
        ),
    });

    const payloadError = (await fromPayload
      .request({ path: '/room/youtube/search' })
      .catch((caught: unknown) => caught)) as ApiError;
    expect(payloadError.retryAfter).toBe(11);
  });
});
