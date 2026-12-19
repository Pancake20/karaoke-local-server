# YouTube search sidecar

Internal Node service for keyword search through `youtubei.js`. It runs as the
Compose service `youtube-search`, is reachable only on the internal Docker
network, and is consumed by the Local Server route
`GET /api/local/room/youtube/search` (response shape unchanged, see
`docs/API_CONTRACT.md` §2.7).

## Endpoints

- `GET /health` → `{ "status": "ok" }`.
- `GET /search?q=<query>&maxResults=<1..10>` → `{ "results": [{ "video_id",
  "title", "channel_title", "thumbnail_url", "youtube_url" }] }`.
  `maxResults` defaults to 5 and is clamped to 1–10. Empty queries return
  `400 { "error": "invalid_query" }`.
- Upstream failures return `502 { "error": "search_failed" }`.
- When the global upstream budget or the per-device queue slot is exhausted,
  the response is `429` with a `Retry-After` header (whole seconds) and
  `{ "error": "rate_limited", "retry_after": <whole seconds >= 1> }`.

The sidecar checks playability per result on a best-effort basis and drops only
videos with an explicit unavailable/blocked player status; timeouts and network
errors leave playability unknown, matching the API contract. `youtubei.js` is
an unofficial library, so results are not a guarantee that a video can be
embedded or played.

## Upstream budget, queue, and fairness

- One global token bucket per process. Default 60 upstream attempts/minute
  (`YOUTUBE_UPSTREAM_PER_MINUTE`) with smooth continuous refill (1 token/second
  at 60/minute) and a small burst (`YOUTUBE_UPSTREAM_BURST`, default 5).
- Every real upstream search attempt consumes one token, including a
  fresh-session retry and the general fallback search.
- Concurrent identical searches (same `lower(trim(q))` and `maxResults`) share
  one upstream job (singleflight); waiters make no extra calls. The in-flight
  map is cleaned on success and failure.
- A cache-miss job with no token waits up to `YOUTUBE_SEARCH_QUEUE_MAX_WAIT_MS`
  (default 2000 ms). If no token becomes available it returns `429`;
  `retry_after` is computed from the refill/queue position.
- Queueing is fair per device. The Local Server sends an opaque, non-secret
  `X-Device-Key` header (the internal device identifier). A device may have at
  most one waiting job; additional queued requests from the same device get
  `429` immediately. Without a device key, a single fallback key is used.
- The whole search (queue wait + attempts) is bounded internally so the Local
  Server's HTTP timeout is not exceeded.

## Retry, fallback, and playability cache

- On a search error or zero candidates, the cached `youtubei.js` instance is
  reset and the search is retried once with a fresh session. A newer instance
  created by another request is not clobbered. The retry is skipped when the
  error is clearly a rate-limit/challenge (for example `429` or a "confirm
  you're not a bot" message).
- If a typed `type: 'video'` search yields zero valid video results, the
  sidecar makes one general `innertube.search(query)` call without
  `type: 'video'`, extracts valid video results, and keeps the same
  conservative playability filter. The log distinguishes "no video results",
  "playability-dropped", and "upstream error".
- Playability decisions are cached per `video_id` for
  `YOUTUBE_PLAYABILITY_CACHE_SECONDS` (default 21600 = 6 hours) in a bounded,
  evicting map. Only available and explicitly blocked decisions are cached;
  network errors and timeouts are not.
- Candidate coverage stays `maxResults + 5`; the final response contains at
  most `maxResults`.

## Logging

One concise line per search: normalized/trimmed query, candidates, playability
dropped, result count, duration in ms, upstream attempts, and outcome
(`ok`, `empty`, `rate_limited`, `error`). Cookies, tokens, session tokens, and
authorization headers are never logged. A rate-limit warning/backoff indication
may be logged when the budget is exhausted.

## Environment

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `8080` | HTTP listen port (Compose internal). |
| `YOUTUBE_UPSTREAM_PER_MINUTE` | `60` | Global upstream search attempts per minute. |
| `YOUTUBE_UPSTREAM_BURST` | `5` | Token bucket burst size. |
| `YOUTUBE_SEARCH_QUEUE_MAX_WAIT_MS` | `2000` | Maximum queue wait for a token before `429`. |
| `YOUTUBE_PLAYABILITY_CACHE_SECONDS` | `21600` | Playability cache TTL (6 hours). |
| `YOUTUBE_PLAYABILITY_TIMEOUT_MS` | `2500` | Per-video playability check timeout. |

## Local development

```bash
cd youtube-sidecar
npm ci
npm test
PORT=8099 npm start
curl 'http://127.0.0.1:8099/search?q=lagu%20dangdut&maxResults=3'
```

The Compose stack starts it automatically. The Local Server selects it with
`YOUTUBE_SEARCH_PROVIDER=sidecar` (default) and `YOUTUBE_SEARCH_URL`, or uses
the official YouTube Data API with `YOUTUBE_SEARCH_PROVIDER=dataapi` and
`YOUTUBE_DATA_API_KEY`.
