# Void — API Contract

**Version:** 1.5.0 (2026-12-19) — additive over 1.4.0 — **FROZEN** (2026-12-11)
**Scope:** Central Cloud + Local Server HTTP APIs and Reverb events.
**Consumers:** `frontend/packages/api-client` (Superadmin, Kasir, Room Client, Tablet) and the public Void landing page (read-only package catalog).

> This contract is frozen. Never change it unilaterally. New needs go to
> `docs/OPEN_QUESTIONS_BACKEND.md` first and are only merged with frontend
> sign-off + a version bump. v1.5.0 is an additive minor bump that documents
> YouTube search cache TTLs, the per-device cache-miss limit with
> `429`/`Retry-After`, and the sidecar upstream budget/queue; v1.4.0 added
> waitress calls, and v1.3.0 added the room catalog endpoint,
> `QueueItem.channel_title`, and `PlaybackState.duration_seconds` for the
> 2026-12-18 tablet redesign. Existing fields, endpoints, and payload shapes
> are unchanged.

---

## 0. Conventions

### Base URLs

| Service | Prefix |
| --- | --- |
| Central Cloud | `/api/cloud` |
| Local Server | `/api/local` |

The Local Server also serves `/broadcasting/auth` (Reverb private channels).

### Authentication

| Actor | Mechanism | Header |
| --- | --- | --- |
| Superadmin (Cloud portal) | Sanctum bearer token | `Authorization: Bearer <token>` |
| Local owner / cashier | Sanctum bearer token | `Authorization: Bearer <token>` |
| Local device (room client / tablet) | Opaque device token | `Authorization: Bearer <token>` |
| Local Server → Cloud | Per-site API token | `X-Site-Token: <token>` |
| Public landing (package catalog only) | None (unauthenticated, read-only) | — |

- Tokens are issued **once**; only hashes are stored server-side
  (`personal_access_tokens`, `devices.device_token_hash`, `sites.api_token_hash`).
- Password hashing: bcrypt/argon2 (Laravel `Hash`).
- Role values: Cloud `superadmin`; Local `owner`, `cashier`.

### Success responses (flat)

Success responses return the **resource payload directly** — there is no
`{success, data}` wrapper. The frontend `HttpBackend` consumes the body as the
typed object/array.

```
200 OK
[
  { "id": "...", "name": "Ruang 1", ... }
]
```

Machine-readable metadata is carried in headers:

| Header | Meaning |
| --- | --- |
| `X-Request-Id` | Correlation id (client value echoed, else generated) |
| `X-Server-Time` | Server ISO-8601 timestamp |

### Error responses

All errors use HTTP status codes and this body:

```json
{
  "success": false,
  "code": "license_suspended",
  "message": "Lisensi tidak mengizinkan operasi ini.",
  "errors": { "room_id": ["..."] },
  "error": {
    "code": "license_suspended",
    "message": "Lisensi tidak mengizinkan operasi ini.",
    "details": { "room_id": ["..."] }
  },
  "meta": { "request_id": "uuid", "server_time": "2026-12-11T10:00:00+07:00" }
}
```

- `message` and `errors` are the fields the frontend reads.
- `errors` is always an object (empty `{}` when there are no field errors).
- `code` is a stable machine-readable string.

Standard codes: `validation_error` (422), `unauthenticated` (401),
`forbidden` (403), `not_found` (404), `method_not_allowed` (405),
`too_many_requests` (429), `operation_rejected` (422), `server_error` (500),
`invalid_site_token` (401), `license_suspended` (403),
`license_expired` (403), `license_invalid` (403), `room_limit_reached` (422).

### Dates & money

- Dates: ISO-8601 with offset (`2026-12-11T10:00:00+07:00`).
- Money: JSON numbers in IDR (no decimals expected, but floats allowed).
- Identifiers: UUID strings (Cloud and Local domain models).

---

## 1. Central Cloud API

### 1.1 Health (public)

`GET /api/cloud/health`

```json
{
  "service": "cloud",
  "status": "ok",
  "database": true,
  "cache": true,
  "version": "1.0.0",
  "error": null
}
```

Returns `503` with `status: "degraded"` when DB/cache checks fail.

### 1.2 Auth

| Method | Path | Auth |
| --- | --- | --- |
| POST | `/api/cloud/login` | public (alias `/api/cloud/auth/login`) |
| POST | `/api/cloud/logout` | bearer (alias `/api/cloud/auth/logout`) |
| GET | `/api/cloud/me` | bearer (alias `/api/cloud/auth/me`) |

`POST /login`

```json
{ "email": "superadmin@karaoke.local", "password": "..." }
```

```json
{
  "token": "1|plain-text-sanctum-token",
  "user": {
    "id": "uuid",
    "name": "Platform Superadmin",
    "email": "superadmin@karaoke.local",
    "role": "superadmin",
    "is_active": true,
    "created_at": "2026-12-11T10:00:00+07:00"
  }
}
```

`GET /me` returns the `user` object. `POST /logout` returns
`{ "message": "Logged out." }` and revokes the current token.

### 1.3 Overview

`GET /api/cloud/overview` — superadmin.

```json
{
  "tenants_count": 3,
  "sites_count": 8,
  "active_sites": 6,
  "suspended_sites": 2,
  "mrr": 12000000,
  "unpaid_invoices_count": 2,
  "unpaid_invoices_amount": 3000000,
  "telemetry": [TelemetryLog],
  "recent_audit_logs": [AuditLog]
}
```

### 1.4 Tenants

| Method | Path |
| --- | --- |
| GET | `/api/cloud/tenants` |
| POST | `/api/cloud/tenants` |
| GET | `/api/cloud/tenants/{tenant}` |
| PUT | `/api/cloud/tenants/{tenant}` |
| DELETE | `/api/cloud/tenants/{tenant}` |

Create/update body:

```json
{
  "name": "Karaoke Harmoni",
  "contact_email": "owner@harmoni.id",
  "status": "active"
}
```

`Tenant`:

```json
{
  "id": "uuid",
  "name": "Karaoke Harmoni",
  "contact_email": "owner@harmoni.id",
  "status": "active",
  "site_count": 2,
  "created_at": "2026-12-11T10:00:00+07:00"
}
```

`status`: `active | suspended | cancelled`. Deleting a tenant with sites is
rejected (`422`).

### 1.5 Plans

| Method | Path |
| --- | --- |
| GET | `/api/cloud/plans` |
| POST | `/api/cloud/plans` |
| GET | `/api/cloud/plans/{plan}` |
| PUT | `/api/cloud/plans/{plan}` |
| DELETE | `/api/cloud/plans/{plan}` |

```json
{
  "name": "Pro",
  "max_rooms": 6,
  "price_monthly": 1500000,
  "features": ["6 rooms", "priority support"]
}
```

`Plan` response is the payload above plus `id`. All `/api/cloud/plans*`
management routes below require a superadmin Sanctum bearer token.

#### 1.5.1 Public plans catalog (additive, v1.1.0 — 2026-12-18)

| Method | Path | Auth |
| --- | --- | --- |
| GET | `/api/cloud/plans/public` | None (read-only) |

Returns `200` with a flat JSON array ordered by `price_monthly` ascending,
then `name` ascending, then `id` ascending. Each item contains only public
fields:

```json
[
  {
    "id": "uuid",
    "name": "Pro",
    "max_rooms": 6,
    "price_monthly": 1500000,
    "features": ["6 rooms", "priority support"]
  }
]
```

- Only `id`, `name`, `max_rooms`, `price_monthly`, and `features` are exposed;
  timestamps, usage counts, audit data, and internal fields are never returned.
- `price_monthly` is normalized with the existing money rules (whole IDR values
  are integers); `features` is always an array of strings.
- An empty catalog returns `200` with `[]`.
- Rate limited to 60 requests/minute per client IP; excess returns `429`
  `too_many_requests` in the standard error envelope.
- Existing `/api/cloud/plans` CRUD routes remain authenticated and unchanged.

### 1.6 Sites

| Method | Path |
| --- | --- |
| GET | `/api/cloud/sites` |
| POST | `/api/cloud/sites` |
| GET | `/api/cloud/sites/{site}` |
| PUT | `/api/cloud/sites/{site}` |
| DELETE | `/api/cloud/sites/{site}` |
| POST | `/api/cloud/sites/{site}/suspend` |
| POST | `/api/cloud/sites/{site}/reactivate` |
| POST | `/api/cloud/sites/{site}/token` |

Create body:

```json
{
  "tenant_id": "uuid",
  "plan_id": "uuid",
  "name": "Karaoke Harmoni — Cabang Utama",
  "site_code": "karaoke-harmoni",
  "max_rooms": 6,
  "status": "active"
}
```

`site_code` must match `^[a-z0-9][a-z0-9_-]*$`, 3–64 chars, unique.

`Site` (flat response):

```json
{
  "id": "uuid",
  "tenant_id": "uuid",
  "tenant_name": "Karaoke Harmoni",
  "name": "Karaoke Harmoni — Cabang Utama",
  "site_code": "karaoke-harmoni",
  "max_rooms": 6,
  "status": "active",
  "plan_id": "uuid",
  "plan_name": "Pro",
  "last_heartbeat_at": "2026-12-11T10:00:00+07:00",
  "devices_online": 4,
  "active_rooms": 2,
  "created_at": "2026-12-11T10:00:00+07:00"
}
```

**Create only** adds two one-time fields:

```json
{
  "...": "Site fields",
  "site_token": "sk_site_...",
  "license": { "id": "uuid", "payload": {}, "signature": "...", "issued_at": "...", "expires_at": "...", "status": "active" }
}
```

`site_token` is shown **once** (the DB stores only its SHA-256 hash) and must
be configured on the Local Server as `CLOUD_SITE_TOKEN`.

Update/suspend/reactivate return the flat `Site` plus an optional `license`.
Rotate token returns the `Site` plus a fresh one-time `site_token`.

`Site.status`: `active | suspended | cancelled`.

### 1.7 Subscriptions

| Method | Path |
| --- | --- |
| GET | `/api/cloud/subscriptions` |
| POST | `/api/cloud/subscriptions` |
| GET | `/api/cloud/subscriptions/{subscription}` |
| PUT | `/api/cloud/subscriptions/{subscription}` |
| DELETE | `/api/cloud/subscriptions/{subscription}` |

```json
{
  "site_id": "uuid",
  "plan_id": "uuid",
  "starts_at": "2026-12-11T00:00:00+07:00",
  "ends_at": "2027-01-11T00:00:00+07:00",
  "grace_days": 7,
  "status": "active"
}
```

`status`: `active | past_due | cancelled | expired`.

### 1.8 Invoices

| Method | Path |
| --- | --- |
| GET | `/api/cloud/invoices` |
| POST | `/api/cloud/invoices` |
| GET | `/api/cloud/invoices/{invoice}` |
| POST | `/api/cloud/invoices/{invoice}/mark-paid` |
| POST | `/api/cloud/invoices/{invoice}/void` |

Create body:

```json
{
  "site_id": "uuid",
  "amount": 1500000,
  "due_at": "2026-12-18T00:00:00+07:00",
  "note": "Invoice Desember"
}
```

`amount` defaults to the site plan monthly price. Invoice number format:
`INV-YYYYMMDD-NNNN`.

`Invoice` (flat):

```json
{
  "id": "uuid",
  "invoice_number": "INV-20261211-0001",
  "site_id": "uuid",
  "site_name": "Karaoke Harmoni — Cabang Utama",
  "plan_name": "Pro",
  "amount": 1500000,
  "status": "unpaid",
  "issued_at": "2026-12-11T10:00:00+07:00",
  "due_at": "2026-12-18T00:00:00+07:00",
  "paid_at": null,
  "verified_by": null
}
```

`mark-paid` sets `status: "paid"`, activates the site, extends the
subscription by its plan period, issues a fresh license, and returns the flat
invoice plus an optional `license` object.

### 1.9 Licenses

| Method | Path |
| --- | --- |
| GET | `/api/cloud/licenses` |
| POST | `/api/cloud/sites/{site}/license` (issue) |
| POST | `/api/cloud/licenses/{license}/revoke` |

Issue body (optional):

```json
{ "status": "active", "expires_at": "2027-01-11T00:00:00+07:00" }
```

Signed license document:

```json
{
  "id": "uuid",
  "payload": {
    "license_id": "uuid",
    "site_id": "uuid",
    "site_code": "karaoke-harmoni",
    "max_rooms": 6,
    "status": "active",
    "issued_at": "2026-12-11T10:00:00+07:00",
    "expires_at": "2027-01-10T10:00:00+07:00",
    "offline_grace_days": 7,
    "version": 1
  },
  "signature": "base64-ed25519-signature",
  "issued_at": "2026-12-11T10:00:00+07:00",
  "expires_at": "2027-01-10T10:00:00+07:00",
  "status": "active"
}
```

`payload` is canonical JSON (keys sorted, unescaped slashes/unicode) signed with
Ed25519. The Local Server verifies `signature` with `LICENSE_PUBLIC_KEY`.
Issuing a new license revokes the previous one.

### 1.10 Site gateway (Local → Cloud, `X-Site-Token`)

`POST /api/cloud/sites/{site_code}/heartbeat`

```json
{
  "server_online": true,
  "active_rooms_count": 2,
  "devices_online": 4,
  "daily_sessions_count": 18,
  "daily_revenue_summary": 1250000
}
```

```json
{
  "site": { "id": "uuid", "site_code": "karaoke-harmoni", "name": "...", "status": "active", "max_rooms": 6 },
  "license": { "id": "uuid", "payload": {}, "signature": "...", "issued_at": "...", "expires_at": "...", "status": "active" },
  "server_time": "2026-12-11T10:00:00+07:00"
}
```

`GET /api/cloud/sites/{site_code}/license` returns the same `site` + `license`.

`POST /api/cloud/telemetry/sync`

```json
{
  "site_code": "karaoke-harmoni",
  "telemetry": {
    "active_rooms_count": 2,
    "devices_online": 4,
    "daily_sessions_count": 18,
    "daily_revenue_summary": 1250000,
    "server_online": true,
    "recorded_at": "2026-12-11T10:00:00+07:00"
  },
  "audit_logs": [
    { "id": "local-uuid", "action": "session.started", "details": { "room": "Ruang 1" }, "occurred_at": "2026-12-11T09:00:00+07:00" }
  ]
}
```

```json
{
  "site_id": "uuid",
  "accepted_audit_logs": 1,
  "license": { "id": "uuid", "payload": {}, "signature": "...", "issued_at": "...", "expires_at": "...", "status": "active" }
}
```

### 1.11 Read-only ops

- `GET /api/cloud/telemetry?site_id=&limit=` → `[TelemetryLog]`
- `GET /api/cloud/audit-logs?site_id=&action=&limit=` → `[AuditLog]`

`TelemetryLog`:

```json
{
  "id": "uuid",
  "site_id": "uuid",
  "site_code": "karaoke-harmoni",
  "site_name": "...",
  "recorded_at": "...",
  "active_rooms_count": 2,
  "daily_sessions_count": 18,
  "daily_revenue_summary": 1250000,
  "devices_online": 4,
  "server_online": true
}
```

`AuditLog`:

```json
{
  "id": "uuid",
  "actor": "Platform Superadmin",
  "site_code": "karaoke-harmoni",
  "action": "site.suspended",
  "metadata": {},
  "created_at": "..."
}
```

---

## 2. Local Server API

### 2.1 Health (public)

`GET /api/local/health`

```json
{
  "service": "local-server",
  "status": "ok",
  "database": true,
  "cache": true,
  "license_status": "active",
  "license_can_start_session": true,
  "version": "1.0.0",
  "error": null
}
```

`503` + `status: "degraded"` when DB/cache checks fail (license state does not
degrade health).

### 2.2 Auth (owner / cashier)

| Method | Path |
| --- | --- |
| POST | `/api/local/login` |
| POST | `/api/local/logout` |
| GET | `/api/local/me` |

Login body `{ "email": "...", "password": "..." }` → `{ "token": "...", "user": User }`.
`User`: `{ id, name, email, role, is_active, created_at }`, role
`owner | cashier`. Inactive users are rejected (`403 account_disabled`).

### 2.3 License

`GET /api/local/license` → `LicenseInfo`

```json
{
  "site_code": "karaoke-harmoni",
  "site_name": "Karaoke Harmoni",
  "status": "active",
  "max_rooms": 6,
  "issued_at": "2026-12-11T10:00:00+07:00",
  "expires_at": "2027-01-10T10:00:00+07:00",
  "offline_grace_days": 7,
  "offline_days_count": 0,
  "last_verified_online_at": "2026-12-11T10:00:00+07:00",
  "can_start_session": true,
  "can_extend_session": true
}
```

`status` (computed) is one of `trial | active | grace_period | expired |
suspended | cancelled`. Offline policy is described in §4.

`POST /api/local/license/refresh` (owner) forces an online revalidation. On
cloud failure it returns `503 license_refresh_failed` and keeps the cached
license.

### 2.4 Dashboard

`GET /api/local/dashboard`

```json
{
  "site": { "name": "Karaoke Harmoni", "site_code": "karaoke-harmoni" },
  "rooms": [RoomSummary],
  "license": LicenseInfo,
  "stats": {
    "active_sessions": 2,
    "available_rooms": 2,
    "occupied_rooms": 2,
    "maintenance_rooms": 0,
    "today_revenue": 450000,
    "today_sessions": 9,
    "today_transactions": 7
  },
  "server_time": "2026-12-11T10:00:00+07:00"
}
```

`RoomSummary` = `Room` + `session` (`KaraokeSession | null`) +
`remaining_seconds` + `queue_count`.

### 2.5 Rooms & room types

| Method | Path | Role |
| --- | --- | --- |
| GET | `/api/local/rooms` | owner, cashier |
| GET | `/api/local/rooms/{room}` | owner, cashier |
| POST | `/api/local/rooms` | owner |
| PATCH | `/api/local/rooms/{room}` | owner |
| DELETE | `/api/local/rooms/{room}` | owner |
| POST | `/api/local/rooms/{room}/toggle-lock` | owner, cashier |

Create/update body:

```json
{ "name": "Ruang 1", "room_type_id": "uuid", "hourly_rate": 75000, "status": "available" }
```

`Room`:

```json
{
  "id": "uuid",
  "name": "Ruang 1",
  "room_type_id": "uuid",
  "room_type_name": "Reguler",
  "hourly_rate": 75000,
  "status": "available",
  "is_tablet_locked": false,
  "device_online": false,
  "tablet_online": false,
  "current_session_id": null
}
```

`status`: `available | occupied | maintenance`. A room with an active session
cannot be deleted or moved to `maintenance`. Creating rooms beyond
`LicenseInfo.max_rooms` returns `422 room_limit_reached`.

Room types:

| Method | Path | Role |
| --- | --- | --- |
| GET | `/api/local/room-types` | owner, cashier |
| POST | `/api/local/room-types` | owner |
| PATCH | `/api/local/room-types/{roomType}` | owner |
| DELETE | `/api/local/room-types/{roomType}` | owner |

```json
{ "id": "uuid", "name": "Reguler", "hourly_rate": 75000, "description": "Ruangan 4 orang" }
```

### 2.6 Devices & pairing

| Method | Path | Auth |
| --- | --- | --- |
| POST | `/api/local/rooms/{room}/pairing-code` | portal |
| GET | `/api/local/devices` | portal |
| DELETE | `/api/local/rooms/{room}/devices/{deviceType}` | portal (owner) |
| POST | `/api/local/devices/pair` | public (rate-limited) |

Pairing code response (201):

```json
{
  "pairing_code": "123456",
  "room_id": "uuid",
  "room_name": "Ruang 1",
  "expires_at": "2026-12-11T10:10:00+07:00",
  "tablet_url": "https://local.example/pair?code=123456"
}
```

Codes are 6 digits, single-use, TTL 10 minutes. Creating a new code expires the
previous live code for the room.

Pair body:

```json
{ "pairing_code": "123456", "device_type": "tablet" }
```

`device_type`: `room_client | tablet`.

```json
{
  "device_token": "dev_...",
  "device_type": "tablet",
  "room_id": "uuid",
  "room_name": "Ruang 1",
  "site_name": "Karaoke Harmoni"
}
```

The plaintext `device_token` is returned once; the server stores only its
SHA-256 hash. Pairing the same room+type rotates the existing device token.

`GET /devices` returns one row per room:

```json
{
  "room_id": "uuid",
  "room_name": "Ruang 1",
  "room_client_online": true,
  "tablet_online": false,
  "room_client_last_seen_at": "...",
  "tablet_last_seen_at": null
}
```

### 2.7 Room client / tablet (device token)

All routes require `Authorization: Bearer <device_token>` and operate on the
device's own room.

`GET /api/local/room/youtube/search?q=<query>&maxResults=<1..10>` performs a
best-effort development search through the internal YouTube.js sidecar. `q` is
required and limited to 100 characters; `maxResults` defaults to 5. Successful
responses are a flat array of `{ video_id, title, channel_title,
thumbnail_url, youtube_url }` objects. Results are cached under a key shared by
all rooms (`sha1(lower(trim(q)) + "|" + maxResults)`): non-empty successes for
600 seconds (`YOUTUBE_SEARCH_CACHE_SECONDS`), empty successes for 30 seconds
(`YOUTUBE_SEARCH_EMPTY_CACHE_SECONDS`); errors and exceptions are never cached.
Cache hits do not call the sidecar and do not consume the per-device quota.

The route requires a paired device token. Only cache misses that will call the
sidecar count against the per-device limit, 60 requests/minute by default
(`YOUTUBE_SEARCH_PER_DEVICE_PER_MINUTE`), replacing the previous route
throttle. Exceeding it returns `429 too_many_requests` with a `Retry-After`
header (delta seconds) and a `retry_after` integer in the error payload. The
general device middleware limit (120 requests/minute) still applies. The local
server forwards an opaque per-device identifier in an internal header so the
sidecar can queue fairly; it is not a secret and is never logged.

The sidecar enforces a global upstream search budget (default 60 attempts per
minute, burst 5; `YOUTUBE_UPSTREAM_PER_MINUTE`, `YOUTUBE_UPSTREAM_BURST`) with
smooth refill. Every real upstream attempt, including a fresh-session retry or
a general fallback search, consumes one token. Identical concurrent searches
(same normalized query and `maxResults`) share one upstream job. A cache-miss
job that cannot get a token waits up to 2000 ms
(`YOUTUBE_SEARCH_QUEUE_MAX_WAIT_MS`) and then returns `429` with a
`Retry-After` header and `{ "error": "rate_limited", "retry_after": <whole
seconds >= 1> }`. The local server maps that to its own `429 too_many_requests`
envelope with the same `Retry-After` and `retry_after`, and does not cache it.
Other upstream errors/timeouts remain `502 youtube_search_failed`; search that
is disabled or unconfigured remains `503 youtube_search_unavailable`. The
Laravel→sidecar HTTP timeout (`YOUTUBE_SIDECAR_TIMEOUT`, default 14 seconds)
covers the queue wait plus upstream attempts.

The provider is unofficial and best effort, with no YouTube Data API key. When
a typed video search yields no valid video results, the sidecar makes one
general search without the video type and keeps the same conservative
playability filter. Playability decisions are cached per `video_id` for 6 hours
(`YOUTUBE_PLAYABILITY_CACHE_SECONDS`) and only for available/explicitly blocked
outcomes, never for network errors or timeouts.
The pinned `youtubei.js` search result does not include player playability or
embed permission; the sidecar drops results only when an explicit blocked
player status is present and otherwise leaves playability unknown. Search
results therefore are not a definitive guarantee that a video can be embedded.

`GET /api/local/room/playback/source/{videoId}` resolves a short-lived local
proxy URL using the pinned YouTube.js sidecar. `videoId` must be 11 characters.
Success returns flat JSON `{ provider: "youtubejs", stream_url, mime_type,
expires_at }`, not a `{ success, data }` envelope. `stream_url` is a relative
path with a temporary signature; clients resolve it against the same origin
used for the API request, so playback follows the room server's LAN address.
Muxed sources are proxied from the provider. Adaptive-only sources are returned
by the sidecar as `{ mode: "adaptive", audio: { url, itag, mime_type }, video:
{ url, itag, mime_type }, expires_at }`. The local server validates HTTPS
`*.googlevideo.com` URLs, disables redirects, streams them to capped private
temporary files, and uses ffmpeg stream copy (no transcoding) to produce a
faststart MP4. Signed URLs are held only for that synchronous request and are
not logged, cached, or persisted. The artifact is atomically published under a
hash of the video ID, served from disk with `Range` support, and removed when
its provider expiry passes. The endpoint requires device authentication and
`YOUTUBE_STREAM_ENABLED=true`; failures return `503 stream_unavailable`.

Adaptive mux defaults: 900 seconds maximum output duration, 96 MiB per source,
192 MiB output, 512 MiB artifact-directory budget, 45 seconds per source
download, 90 seconds ffmpeg runtime, and one concurrent mux. Configure with
`YOUTUBE_MUX_DURATION_SECONDS`, `YOUTUBE_MUX_SOURCE_MB`,
`YOUTUBE_MUX_OUTPUT_MB`, `YOUTUBE_MUX_DISK_MB`,
`YOUTUBE_MUX_DOWNLOAD_TIMEOUT`, `YOUTUBE_MUX_PROCESS_TIMEOUT`,
`YOUTUBE_MUX_CONCURRENCY` (clamped to 1–4), and `YOUTUBE_FFMPEG_PATH`.
Expired and incomplete files are removed during subsequent mux requests; when
the disk budget is full or a request exceeds a bound, muxing fails closed.

| Method | Path | Body |
| --- | --- | --- |
| GET | `/api/local/room/state` | — |
| GET | `/api/local/room/catalog?q=&page=&per_page=&sort=` | — |
| POST | `/api/local/room/queue` | `{ youtube_url, title?, channel_title? }` |
| DELETE | `/api/local/room/queue/{itemId}` | — |
| POST | `/api/local/room/playback` | `{ action, volume?, position_seconds?, video_id? }` |
| POST | `/api/local/room/playback/state` | `{ status, position_seconds, video_id? }` |

`GET /room/state` → `RoomState`:

```json
{
  "room": { "id": "uuid", "name": "Ruang 1", "room_type_name": "Reguler", "hourly_rate": 75000 },
  "session": KaraokeSession | null,
  "remaining_seconds": 3120,
  "queue": [QueueItem],
  "playback": PlaybackState,
  "tablet_locked": false,
  "license": LicenseInfo,
  "server_time": "..."
}
```

`POST /room/queue` accepts a YouTube URL or bare 11-char video id; the server
normalises it to `https://www.youtube.com/watch?v=<id>` and derives
`youtube_video_id` + thumbnail. Non-YouTube URLs → `422`. It also accepts an
optional `channel_title` (string, max 255) stored with the queue item;
`youtube_url` remains required and existing clients are unchanged.

`GET /room/catalog` returns the **site-wide catalog** of cached songs on the
local server (all rooms share the media cache; there is no cloud/cross-site
lookup). Query parameters:

| Param | Default | Notes |
| --- | --- | --- |
| `q` | — | Case-insensitive title/channel filter, max 100 chars |
| `page` | `1` | Integer ≥ 1 |
| `per_page` | `24` | Integer 1–50 |
| `sort` | `recent` | `recent` (`last_played_at` desc, nulls last) or `plays` (`play_count` desc) |

Only entries whose cache file is present and matches the stored size are
returned (same validation as `MediaCache`; invalid rows are skipped and cleaned
by `youtube:cache:reconcile`). Metadata (`title`, `channel_title`,
`thumbnail_url`, `room_name`) comes from the most recent queue item for that
video; `room_name` is the room where it was last queued/played and is `null`
when unknown. No sidecar or yt-dlp call is made.

Response:

```json
{
  "items": [
    {
      "video_id": "dQw4w9WgXcQ",
      "title": "Never Gonna Give You Up",
      "channel_title": "Rick Astley",
      "thumbnail_url": "https://img.youtube.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
      "duration_seconds": 213,
      "room_name": "Ruang 1",
      "last_played_at": "2026-12-18T10:15:00+07:00",
      "play_count": 4,
      "codec": "av01"
    }
  ],
  "meta": { "page": 1, "per_page": 24, "total": 120, "has_more": true }
}
```

`duration_seconds`, `channel_title`, `room_name`, and `last_played_at` may be
`null`/empty when metadata is unavailable. `total` counts matching cache rows;
invalid files are filtered from `items`, so a page can contain fewer than
`per_page` items.

`playback.action`: `play | pause | skip | volume`.

`KaraokeSession`:

```json
{
  "id": "uuid",
  "room_id": "uuid",
  "room_name": "Ruang 1",
  "cashier_id": "uuid",
  "cashier_name": "Kasir Shift Sore",
  "started_at": "...",
  "scheduled_end_at": "...",
  "actual_end_at": null,
  "status": "active",
  "duration_minutes": 60,
  "rate_per_hour": 75000,
  "total_amount": 0
}
```

`QueueItem`:

```json
{
  "id": "uuid",
  "session_id": "uuid",
  "youtube_url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
  "youtube_video_id": "dQw4w9WgXcQ",
  "title": "",
  "channel_title": "",
  "thumbnail_url": "https://img.youtube.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
  "position": 1,
  "status": "queued",
  "added_at": "...",
  "added_by": "tablet"
}
```

`channel_title` is an additive string field (v1.3.0); it is `""` when the item
was queued without channel metadata (older rows or plain URLs).

`PlaybackState`: `{ status, current_item, position_seconds, volume, updated_at, confirmed_at, duration_seconds }`,
status `idle | playing | paused | ended`. `confirmed_at` is an additive nullable
ISO-8601 timestamp: while `status` is `playing` and `confirmed_at` is `null`,
the Room Client has not yet confirmed that audio actually started, and clients
must not extrapolate `position_seconds`. Once set, `confirmed_at` is the anchor
for live position extrapolation (instead of `updated_at`). Older servers may
omit the field; clients then keep the legacy `updated_at` behaviour.
`duration_seconds` is an additive nullable integer (v1.3.0) with the cached
duration of the current item when available; clients use it for the
now-playing progress bar and tolerate `null`.

### 2.8 Sessions

| Method | Path | Role |
| --- | --- | --- |
| POST | `/api/local/sessions/start` | owner, cashier |
| POST | `/api/local/sessions/{session}/extend` | owner, cashier |
| POST | `/api/local/sessions/{session}/end` | owner, cashier |

Start body:

```json
{ "room_id": "uuid", "duration_minutes": 60 }
```

Response (201): `{ "session": KaraokeSession, "room": Room }`.
`duration_minutes` 15–720. Requires an allowed license, an available room, and
an active-session count below `max_rooms`.

Extend body:

```json
{ "duration_minutes": 30 }
```

Response: `{ "session": KaraokeSession }`. 15–360 per extension; cumulative
duration cannot exceed 720 minutes. Requires an allowed license.

End body:

```json
{
  "payment_method": "cash",
  "amount": 60000,
  "cash_received": 100000,
  "note": "opsional"
}
```

`payment_method`: `cash | qris_static | transfer | edc`.

- `amount` optional: defaults to `round(rate_per_hour × elapsed_minutes / 60)`
  with a minimum of 1 elapsed minute; a cashier may override.
- Cash requires `cash_received >= amount`; change is computed automatically.
- Ending is **always** allowed, even when the license is suspended/expired, so
  the customer can pay and leave.

Response:

```json
{
  "session": KaraokeSession,
  "transaction": Transaction,
  "receipt": Receipt
}
```

`Transaction`: `{ id, session_id, room_id, room_name, amount, payment_method,
receipt_number, paid_at, cashier_id, cashier_name, cash_received, change, note }`.
Receipt number format `INV-YYYYMMDD-NNNN`.

`Receipt`:

```json
{
  "site_name": "Karaoke Harmoni",
  "receipt_number": "INV-20261211-0001",
  "room_name": "Ruang 1",
  "cashier_name": "Kasir Shift Sore",
  "started_at_label": "11 Des 2026 10:00",
  "ended_at_label": "11 Des 2026 10:30",
  "duration_label": "30 menit",
  "rate_label": "Rp 75.000/jam",
  "amount": 37500,
  "amount_label": "Rp 37.500",
  "payment_method": "cash",
  "payment_method_label": "Tunai",
  "cash_received_label": "Rp 50.000",
  "change_label": "Rp 12.500",
  "note": "",
  "printed_at_label": "11 Des 2026 10:30"
}
```

### 2.9 Transactions, reports, users

| Method | Path | Role |
| --- | --- | --- |
| GET | `/api/local/transactions?from=&to=&limit=` | owner, cashier |
| GET | `/api/local/reports?from=&to=&group_by=room\|cashier` | owner |
| GET/POST | `/api/local/users` | owner |
| GET/PATCH/DELETE | `/api/local/users/{user}` | owner |

`GET /transactions` → `[Transaction]` newest first.

`GET /reports`:

```json
{
  "from": "2026-12-01",
  "to": "2026-12-11",
  "group_by": "room",
  "rows": [
    { "key": "uuid", "label": "Ruang 1", "sessions": 9, "transactions": 7, "revenue": 450000 }
  ],
  "totals": { "sessions": 9, "transactions": 7, "revenue": 450000 }
}
```

User management body:

```json
{ "name": "Kasir", "email": "kasir@karaoke.local", "password": "...", "role": "cashier", "is_active": true }
```

The system refuses to delete/demote the last active owner
(`422 last_owner`) and to self-delete (`422 cannot_delete_self`).

### 2.10 Waitress calls

| Method | Path | Auth / Role |
| --- | --- | --- |
| POST | `/api/local/room/waitress-calls` | device token (`tablet` only) |
| GET | `/api/local/waitress-calls?status=pending\|resolved\|all` | owner, cashier |
| POST | `/api/local/waitress-calls/{waitress_call}/resolve` | owner, cashier |

`WaitressCall`:

```json
{
  "id": "uuid",
  "room_id": "uuid",
  "room_name": "Ruang 1",
  "session_id": "uuid",
  "device_id": "uuid",
  "status": "pending",
  "requested_at": "2026-12-19T10:00:00+07:00",
  "resolved_at": null,
  "resolved_by_user_id": null,
  "resolved_by_name": null,
  "resolution": null
}
```

- `POST /api/local/room/waitress-calls` requires a `tablet` device token; a
  `room_client` token is rejected `403 forbidden`. A locked tablet is rejected
  `422 operation_rejected`, and a room without an active session is rejected
  `422 operation_rejected`. Only one `pending` call may exist per room
  (partial unique index on `room_id WHERE status = 'pending'`). When a pending
  call already exists the request is idempotent and returns that call with
  HTTP `200` plus additive `"already_pending": true`; a new call returns HTTP
  `201` with `"already_pending": false`.
- `GET /api/local/waitress-calls` returns a flat array of `WaitressCall`,
  newest first. `status` defaults to `pending` (`resolved` and `all` accepted).
  Supports the usual optional `page`/`per_page` pagination envelope.
- `POST /api/local/waitress-calls/{id}/resolve` sets `status: "resolved"`,
  `resolved_at`, `resolved_by_user_id` (acting portal user),
  `resolved_by_name`, and `resolution: "resolved_by_staff"`, and returns the
  updated `WaitressCall`. Resolution is deterministic: the first resolution
  wins; repeating it on an already-resolved call returns `409
  operation_rejected` and does not modify the stored call. Unknown or
  malformed ids return `404 not_found`.
- Pending calls are auto-resolved with `resolution: "session_ended"` and
  `resolved_by_user_id: null` when their session ends, either manually or by
  overdue expiry (scheduler or device-request check).
- Audit actions: `waitress.called` (actor: calling tablet device) and
  `waitress.resolved` (actor: resolving user, or system for auto-resolution).
- Device tokens are rejected `401 unauthenticated` on the portal endpoints and
  on the `private-site.waitress` channel.

---

## 3. Realtime (Laravel Reverb)

Private channels; auth via `POST /broadcasting/auth` with the same bearer token
(Sanctum for portal users, device token for devices).

| Channel | Subscribers | Purpose |
| --- | --- | --- |
| `private-room.{room_id}` | room client, tablet in that room, owner/cashier | live room state |
| `private-site.monitoring` | owner/cashier | site-wide monitoring |
| `private-site.waitress` | owner/cashier (active users only) | waitress calls: called / resolved |

Events:

| Event name | Channel | Payload |
| --- | --- | --- |
| `room.state` | `room.{room_id}` | `RoomState` (same shape as §2.7) |
| `session.warning` | `room.{room_id}` | `{ session_id, remaining_seconds, message }` |
| `site.monitoring` | `site.monitoring` | `{ room_id, room_status, active_sessions, license }` |
| `waitress.call` | `site.waitress` | `{ action: "called"\|"resolved", call: WaitressCall, room: { id, name }, server_time }` |

A 5-minute warning is broadcast for sessions whose `scheduled_end_at` falls
within the warning window. The `.env` Reverb key must match the frontend; the
frontend realtime client falls back to polling when it cannot authorise the
private channel.

---

## 4. Licence verification & offline grace

The Local Server stores the signed license document in `site_license_cache`.

1. Verify the Ed25519 signature against `LICENSE_PUBLIC_KEY`.
2. Reject if malformed, signature invalid, `site_code` mismatch, or payload
   status is `suspended`/`cancelled`/`expired`.
3. Compute offline days from `last_verified_online_at`:

| Offline days | Computed status | Start/Extend | End |
| --- | --- | --- | --- |
| 0–4 | `active` (or `trial`) | allowed | allowed |
| 5–6 | `grace_period` (warning) | allowed + warning | allowed |
| ≥ 7 | `suspended` | blocked (`403`) | allowed |

Successful heartbeat/sync/license refresh resets the offline counter and
stores the newest license document.

Cloud gateway heartbeat, license download, and telemetry sync resolve the
effective license status from the site and its tenant. A suspended or cancelled
tenant produces that status for every site, and a suspended or cancelled site
produces that status for its own license. The next successful local gateway
contact stores the replacement signed document and blocks new sessions; the
scheduled `cloud:sync` runs every five minutes, so a continuously online server
typically applies a change within five minutes plus request/retry time. A
manual `php artisan cloud:sync` or owner license refresh applies it sooner.
Offline servers cannot receive revocation immediately; they retain the cached
license until contact resumes, subject to the existing offline-grace policy.

---

## 5. Change control

- This file is versioned `1.5.0`; `1.4.0`, `1.3.0`, `1.2.0`, `1.1.0`, and
  `1.0.0` remain frozen, and `1.5.0` is an additive minor bump for YouTube
  search reliability (cache TTLs, per-device cache-miss limit, sidecar
  upstream budget/queue, and `429`/`Retry-After`).
- Additions/renames require a documented gap in
  `docs/OPEN_QUESTIONS_BACKEND.md`, frontend agreement, and a version bump.
- The implementation report records any deviation from the source specs in
  `docs/karaoke-saas/`.

## Additive implementation clarifications (v1.0.0)

- Pairing codes default to a 30-minute lifetime (`PAIRING_CODE_TTL_MINUTES`, configurable). The response contains the existing ISO-8601 `expires_at` plus additive `expires_in` seconds.
- List endpoints continue returning a flat JSON array when no pagination query is supplied. Supplying `page` or `per_page` opts into `{ "data": [...], "meta": { "current_page", "per_page", "total", "last_page" } }`.
- Local session end accepts optional `Idempotency-Key`; replaying it for the same cashier/session returns the original response. The key is persisted with the transaction.
- Rejected resource deletes and plan/room constraints use HTTP 409 with the existing structured error body. Validation errors remain 422.
- Cloud license list and issue/revoke responses include the signed `LicenseDocument` fields (`id,payload,signature,issued_at,expires_at,status`); previous nested diagnostic properties remain available.
- Subscription API accepts FE status `past_due`, stores it as the existing internal `grace_period` status, and presents it as `past_due`.

---

## Changelog

### v1.8.0 — 2026-12-30

- **Added (additive) — Cashier Shifts & Cash Drawer Reconciliation (Local Server):**
  - `cashier_shifts` table with partial unique index on `user_id WHERE status = 'open'` so multiple cashiers can hold concurrent open shifts while any single cashier can hold at most one open shift at a time.
  - `transactions.cashier_shift_id` (nullable UUID FK -> `cashier_shifts.id`, indexed) automatically populated when a `cashier` with an active open shift creates a transaction (null for `owner` or legacy rows).
  - `POST /api/local/login`: `owner` continues to log in anytime. `cashier` must have an open shift; otherwise login returns HTTP `403` with error code `shift_not_open` and message `"Shift Anda belum dibuka oleh Owner. Hubungi Owner untuk membuka shift."`.
  - Owner-only shift endpoints (`auth:sanctum`, `role:owner`; `cashier` receives `403 forbidden`):
    - `GET /api/local/shifts?status=open|closed|all` returns flat array of `CashierShiftSummary` objects (ordered open first, then newest `opened_at` desc).
    - `GET /api/local/shifts/{shift}` returns detailed `CashierShiftSummary` with `cash_drawer` (`opening_cash`, `cash_sales_total`, `expected_cash`, `actual_cash`, `cash_difference`, `has_discrepancy`), `non_cash` (`qris_static`, `transfer`, `edc`, `total`), `transaction_count`, `opening_note`, `closing_note`, `cashier`, `opened_by`, `closed_by`, `opened_at`, `closed_at`, and `status`.
    - `POST /api/local/shifts` opens a shift for an active `cashier` (`user_id`, optional/nullable `label` defaulting to cashier name when omitted, `opening_cash` integer >= 0, optional `opening_note`). Returns `201` with `CashierShiftSummary`. Rejects duplicate open shift for the same cashier with `409 operation_rejected`, and non-cashier or inactive user with `422 validation_error` / `409 operation_rejected`. Writes audit log `shift.opened`.
    - `POST /api/local/shifts/{shift}/close` closes an open shift (`actual_cash` integer >= 0, `closing_note` required when `actual_cash !== expected_cash`). Allowed even while room sessions remain active. Computes `expected_cash`, `actual_cash`, `cash_difference`, `has_discrepancy`, sets `status = "closed"`, `closed_by_user_id`, `closed_at`, revokes all Sanctum tokens of the cashier (`$user->tokens()->delete()`), writes audit log `shift.closed`, and returns `200` with `CashierShiftSummary`. Closing an already closed shift returns `409 operation_rejected`.
  - Audit actions: `shift.opened`, `shift.closed`.

### v1.7.0 — 2026-12-30

- **Simplified — F&B Fixed Categories (`food` | `drink`) (Local Server):**
  - Removed custom category CRUD routes (`/api/local/fnb/categories` GET/POST/PUT/PATCH/DELETE).
  - `fnb_items` adds a direct `category` column (`"food"` | `"drink"`, indexed, backfilled from `fnb_categories.group_type` on existing PostgreSQL databases) and makes `category_id` nullable so `php artisan migrate --force` succeeds on both fresh and existing databases without data loss.
  - `GET /api/local/fnb/items` accepts optional query `category=food|drink` (and keeps `group_type=food|drink` alias) plus `active_only`.
  - `POST /api/local/fnb/items` and `PUT/PATCH /api/local/fnb/items/{id}` (`role:owner` only) accept `category` (`"food"` | `"drink"`) directly without requiring `category_id`.
  - `FnbItem` response includes `category` (`"food"` | `"drink"`), `category_label` (`"Makanan"` | `"Minuman"`), `group_type` (mirrors `category`), `category_name` (mirrors `category_label`), and nullable `category_id`.
  - `GET /api/local/room/fnb/menu` returns `{ can_order, cooldown_seconds, items }` with active items directly (no dependency on custom `fnb_categories` rows).
  - All existing F&B guarantees remain unchanged: `role:owner` enforcement on menu/stock/image mutations, `tracked`/`untracked` stock modes, atomic DB stock decrement on order creation, idempotent stock restore on rejection, cooldown `429`/`Retry-After`, and open-bill settlement at checkout.

### v1.6.0 — 2026-12-30

- **Added (additive) — F&B Menu & Stock (Local Server):**
  - `GET /api/local/fnb/categories`, `GET /api/local/fnb/items` (portal `owner` + `cashier`).
  - `POST/PATCH/PUT/DELETE /api/local/fnb/categories*`, `POST/PATCH/PUT/DELETE /api/local/fnb/items*`, `POST /api/local/fnb/items/{id}/image`, `DELETE /api/local/fnb/items/{id}/image` (`role:owner` only; cashier gets `403 forbidden`).
  - Public image serving: `GET /api/local/fnb/items/{id}/image` (returns PNG/JPEG/WebP with cache headers).
- **Added (additive) — Tablet F&B Ordering, Bill Breakdown & Extension Requests:**
  - `GET /api/local/room/fnb/menu`, `POST /api/local/room/fnb/orders` (tablet device token, active session, unlocked, atomic stock decrement, cooldown 429 + `Retry-After`), `GET /api/local/room/bill`.
  - `POST /api/local/room/extension-requests` (tablet device token, active session, unlocked, `duration_minutes` in `[30, 60, 90, 120]`, max 1 pending request per room -> `409 operation_rejected`).
  - `RoomState` adds optional additive fields: `active_fnb_orders_count`, `pending_extension_request`, `latest_extension_request`, `session_bill`.
- **Added (additive) — Portal Notification Center & Actions:**
  - `GET /api/local/notifications/summary` (active F&B orders + pending extension requests).
  - `GET /api/local/fnb/orders`, `POST /api/local/fnb/orders/{id}/process`, `POST /api/local/fnb/orders/{id}/deliver`, `POST /api/local/fnb/orders/{id}/reject` (requires `reason`, restores tracked stock atomically).
  - `GET /api/local/extension-requests`, `POST /api/local/extension-requests/{id}/approve` (optional `payment_method`/`cash_received`/`note`; omitting `payment_method` adds to open bill checkout), `POST /api/local/extension-requests/{id}/reject` (requires `reason`).
  - Private channel `site.notifications` (active portal users only) + events `fnb.order.changed` and `extension.request.changed` (also broadcast to `room.{roomId}`).
- **Updated — Flexible Session Extension & Open-Bill Checkout:**
  - `POST /api/local/sessions/{id}/extend`: Cashier requires `duration_minutes >= 30 && duration_minutes % 30 === 0` (max 360, `mode: "paid"` only; `mode: "free"` returns `403`). Owner accepts any integer `1..360` with `mode: "paid"` (prorata `round(rate_per_hour * minutes / 60)`, creates transaction/receipt, adds to sold hours, logged to audit) or `mode: "free"` (Rp 0, extends timer/broadcasts `room.state`, hidden from bill/receipt, excluded from sold hours, zero audit log / cloud sync).
  - `POST /api/local/sessions/{id}/end`: prepaid sessions with `unpaid_bill_amount === 0` keep exact existing behavior (end without payment). Prepaid sessions with unpaid F&B or open-bill extension charges require `payment_method` (and `cash_received` for cash) to settle the open bill and return `{ session, transaction, receipt }`.
- **Added (additive) — Dashboard Period Filter & Sold Hours:**
  - `GET /api/local/dashboard` accepts optional `period` (`today|7d|30d|month|custom`), `from`, `to` and adds `stats.total_sold_minutes`, `stats.total_sold_hours`, `stats.period_revenue`, `stats.period_sessions`, `stats.period_transactions`, and `period` metadata alongside existing keys.

### v1.5.0 — 2026-12-19

- **Clarified (additive):** `GET /api/local/room/youtube/search` caches
  non-empty successes for 600 seconds and empty successes for 30 seconds under
  a key shared by all rooms, and never caches errors. Cache hits do not call
  the sidecar and do not consume quota.
- **Changed (additive):** the previous route throttle is replaced by a
  per-device limit on cache misses that actually call the sidecar (default 60
  requests/minute, `YOUTUBE_SEARCH_PER_DEVICE_PER_MINUTE`). Exceeding it
  returns the existing `429 too_many_requests` envelope with a `Retry-After`
  header and `retry_after` seconds in the payload. The general `device`
  middleware limit (120 requests/minute) is unchanged.
- **Clarified (additive):** the sidecar enforces a global upstream budget
  (default 60 attempts/minute, burst 5), singleflights identical concurrent
  searches, and queues a cache miss for up to 2000 ms before returning
  `429 { error: "rate_limited", retry_after }` with `Retry-After`. Sidecar
  `429` maps to the local `429 too_many_requests` envelope and is not cached;
  other upstream failures remain `502 youtube_search_failed` and
  disabled/unconfigured search remains `503 youtube_search_unavailable`.
  Existing endpoints, fields, and success payload shapes are unchanged. Owner
  request: reliable tablet search without flooding YouTube when many rooms
  search at once.

### v1.4.0 — 2026-12-19

- **Added (additive):** waitress call endpoints: device-only
  `POST /api/local/room/waitress-calls` (tablet, active session, unlocked,
  idempotent single pending call per room with `already_pending` flag on the
  response), portal `GET /api/local/waitress-calls?status=pending|resolved|all`
  (flat array, default `pending`), and `POST
  /api/local/waitress-calls/{id}/resolve` (`resolved_by_staff`, deterministic
  `409 operation_rejected` when already resolved, `404 not_found` for unknown
  ids). Pending calls auto-resolve as `session_ended` on every session end
  path. New `WaitressCall` shape documented in §2.10.
- **Added (additive):** private channel `site.waitress` (active portal users
  only; device tokens rejected) and event `waitress.call` with
  `{ action, call, room, server_time }` broadcast on call created, resolved,
  and auto-resolved. Audit actions `waitress.called` and `waitress.resolved`.
  Existing endpoints, channels, fields, and payload shapes are unchanged. Owner
  request: tablet "Panggil Waitress" with confirmation, cashier sound/toast and
  persistent portal pending-call list (owner list/badge without sound).

### v1.3.0 — 2026-12-18

- **Added (additive):** `GET /api/local/room/catalog` (device token) returns the
  site-wide catalog of cached songs with `q`, `page`, `per_page` (default 24,
  max 50), and `sort` (`recent` | `plays`). Each item exposes `video_id`,
  `title`, `channel_title`, `thumbnail_url`, `duration_seconds`, `room_name`,
  `last_played_at`, `play_count`, `codec`; `meta` carries `page`, `per_page`,
  `total`, `has_more`. Only entries whose cache file is valid are returned; no
  sidecar/yt-dlp call is made. Owner request: Spotify-like tablet catalog.
- **Added (additive):** `QueueItem.channel_title` (string, empty when unknown)
  and optional `channel_title` on `POST /api/local/room/queue`.
- **Added (additive):** `PlaybackState.duration_seconds` (nullable integer) on
  room state/playback responses for the now-playing progress bar.
  Existing endpoints, fields, and payload shapes are unchanged.

### v1.2.0 — 2026-12-18

- **Added (additive):** `PlaybackState.confirmed_at` (nullable ISO-8601) in
  `GET /api/local/room/state`, `POST /api/local/room/playback`, and
  `POST /api/local/room/playback/state` responses. `null` while `status` is
  `playing` means the Room Client has not confirmed audio start yet; clients
  must not extrapolate the position until it is set, then use it as the
  extrapolation anchor. Existing fields, endpoints, and payload shapes are
  unchanged. Owner request: fix the tablet timer starting before audio and the
  first-heartbeat position jump-back.

### v1.1.0 — 2026-12-18

- **Added (additive):** unauthenticated read-only `GET /api/cloud/plans/public`
  for the Void landing page package catalog. Returns only `id`, `name`,
  `max_rooms`, `price_monthly`, and `features` in a stable order
  (`price_monthly`, `name`, `id`), with no internal/audit fields and a
  60 requests/minute/IP limit. Existing endpoints, auth, and payloads are
  unchanged. Owner request: landing package choices from Superadmin input with
  a "Pesan" anchor to `#kontak`.
