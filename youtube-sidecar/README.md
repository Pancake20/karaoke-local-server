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
  `maxResults` defaults to 5. Upstream failures return `502`.

The sidecar checks playability per result on a best-effort basis and drops only
videos with an explicit unavailable/blocked player status; timeouts and network
errors leave playability unknown, matching the API contract. `youtubei.js` is
an unofficial library, so results are not a guarantee that a video can be
embedded or played.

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
