# Local Server — Karaoke KiosK

Laravel 13 (PHP 8.3+) application untuk **Local Karaoke Server** on-premise.
Mengimplementasikan kontrak `docs/API_CONTRACT.md` v1.0.0 (§0, §2, §3, §4):
auth/RBAC kasir, pairing perangkat, ruangan & sesi, antrean + playback YouTube,
broadcast Reverb real-time, transaksi + struk, branding site, verifikasi lisensi
offline (warning hari ke-5, suspend mulai hari ke-7), heartbeat/telemetry sync ke
Central Cloud. API prefix: `/api/local`.

## Stack

- Laravel 13 + Sanctum + Laravel Reverb (WebSocket)
- PostgreSQL 16 (`DB_*`), Redis 7 (`CACHE_STORE` / `SESSION_DRIVER` / `QUEUE_CONNECTION=redis`, client `predis`)
- Edge: nginx + PHP-FPM; queue worker, scheduler, dan Reverb berjalan sebagai container terpisah
- Test suite: SQLite `:memory:` (butuh ekstensi `pdo_sqlite` + `sodium`)

## Menjalankan

```bash
cp .env.example .env
php artisan key:generate

# dari root repo, dengan PostgreSQL & Redis aktif:
docker compose up -d local-app local-nginx local-queue local-scheduler local-reverb
docker compose exec local-app php artisan migrate --seed --force
```

Tanpa Docker:

```bash
composer install
cp .env.example .env && php artisan key:generate
php artisan migrate --seed
php artisan serve --port=8080
```

Port dev: API `http://localhost:8080`, Reverb WS `ws://localhost:8083`.
Proses pendukung: `php artisan queue:work`, `php artisan schedule:work` (atau cron
`* * * * * php artisan schedule:run`), `php artisan reverb:start --port=8083`.

### Akun seed (`DatabaseSeeder`)

| Role | Email | Password |
| --- | --- | --- |
| owner | `owner@karaoke.local` | `password` |
| cashier | `kasir@karaoke.local` | `password` |

Seed juga membuat room type `Reguler` (Rp 50.000/jam) & `VIP` (Rp 100.000/jam),
3 room (`Room 1`, `Room 2`, `Room 3`), dan branding `Karaoke Harmoni`.

## Environment penting

| Key | Keterangan |
| --- | --- |
| `APP_TIMEZONE` | default `Asia/Jakarta`; semua timestamp API ISO-8601 dengan offset `+07:00` |
| `APP_VERSION` | default `1.0.0`, dikembalikan di `/api/local/health` |
| `CLOUD_API_URL` | base URL Central Cloud (default `http://localhost:8081`) |
| `SITE_CODE` | kode site untuk path cloud `/api/cloud/sites/{siteCode}/...` |
| `SITE_API_TOKEN` / `CLOUD_SITE_TOKEN` | token header `X-Site-Token` untuk cloud gateway |
| `LICENSE_PUBLIC_KEY` | Ed25519 public key (base64/hex 32 byte); hanya public key |
| `PAIRING_CODE_TTL_MINUTES` | TTL pairing code, default `10` menit |
| `CLOUD_HTTP_TIMEOUT` | timeout HTTP cloud sync (detik), default `10` |
| `YOUTUBE_SEARCH_ENABLED` | `.env.example` default `false` → 503 `youtube_search_unavailable`; Compose dev default `true` |
| `YOUTUBE_SEARCH_PROVIDER` | `sidecar` (default) atau `dataapi` (YouTube Data API v3 resmi) |
| `YOUTUBE_SEARCH_URL` (alias `YOUTUBE_SIDECAR_URL`) | URL sidecar pencarian; Compose default `http://youtube-search:8080` |
| `YOUTUBE_DATA_API_KEY` | API key opsional untuk provider `dataapi`; hanya dari environment, jangan di-commit |
| `YOUTUBE_STREAM_ENABLED` / `YOUTUBE_STREAM_URL` | proxy sumber playback (tetap nonaktif di Compose) |
| `YOUTUBE_SIDECAR_TIMEOUT` | timeout HTTP Laravel→sidecar (detik), default `14`; mencakup tunggu antrean 2 dtk + percobaan upstream |
| `YOUTUBE_SEARCH_CACHE_SECONDS` | TTL cache hasil sukses tidak kosong, default `600` detik; key `sha1(lower(trim(q)).'\|'.maxResults)` dipakai bersama semua ruangan |
| `YOUTUBE_SEARCH_EMPTY_CACHE_SECONDS` | TTL cache hasil sukses kosong, default `30` detik; error tidak pernah di-cache |
| `YOUTUBE_SEARCH_PER_DEVICE_PER_MINUTE` | batas cache-miss yang memanggil sidecar per perangkat per menit, default `60`; melebihi batas → `429` + `Retry-After` |
| `REVERB_APP_ID`, `REVERB_APP_KEY`, `REVERB_APP_SECRET`, `REVERB_HOST`, `REVERB_PORT`, `REVERB_SCHEME` | konfigurasi Reverb server & client |
| `FRONTEND_URL` | origin webapp Kasir (link tablet; fallback CORS bila `CORS_ALLOWED_ORIGINS` kosong) |
| `CORS_ALLOWED_ORIGINS` | daftar origin dipisah koma untuk `/api/*` dan `/broadcasting/*`; contoh dev `http://localhost:5174,http://localhost:5175` |

## Daftar endpoint

Publik:

- `GET /api/local/health` — status service, DB, cache, lisensi; `503` + `status: degraded` bila DB/cache gagal.
- `GET /api/local/branding` — branding publik *(additive)*.
- `POST /api/local/devices/pair` — pair tablet/room-client dengan pairing code.
- `POST /api/local/login` — `{email, password}` → `{token, user}` (akun nonaktif → `403 account_disabled`).

Auth portal (Sanctum bearer, middleware `active`):

- `POST /api/local/logout`, `GET /api/local/me`
- `GET /api/local/license` (owner, cashier), `POST /api/local/license/refresh` (owner)
- `GET /api/local/dashboard` (owner, cashier)
- `GET/POST/PUT/PATCH/DELETE /api/local/rooms`, `POST /api/local/rooms/{room}/toggle-lock` (tulis owner; list/show & toggle-lock owner+cashier)
- `GET/POST/PUT/PATCH/DELETE /api/local/room-types` (tulis owner; list owner+cashier)
- `POST /api/local/rooms/{room}/pairing-code` (owner, cashier), `DELETE /api/local/rooms/{room}/devices/{deviceType}` (owner), `GET /api/local/devices` (owner)
- `GET/POST /api/local/sessions`, `POST /api/local/sessions/start` (alias), `GET /api/local/sessions/{session}`, `POST /api/local/sessions/{session}/extend`, `POST /api/local/sessions/{session}/end` (owner, cashier; end selalu diizinkan meski lisensi suspended/expired, mendukung header `Idempotency-Key` *(additive)*)
- `GET /api/local/reports?from=&to=&group_by=` (owner, cashier)
- `GET/POST/PUT/PATCH/DELETE /api/local/users` + `GET /api/local/users/{user}` (owner) *(additive)*
- `GET /api/local/audit-logs` (owner) *(additive)*
- `GET /api/local/transactions`, `POST /api/local/transactions` (pembayaran manual sesi auto-ended), `GET /api/local/transactions/{transaction}`, `GET /api/local/transactions/{transaction}/receipt`, `GET /api/local/transactions/{transaction}/print` (HTML termal 58/80mm) *(additive)*
- `PUT /api/local/branding` (owner) *(additive)*

Device / kiosk (device token bearer, middleware `auth.device`):

- `GET /api/local/room/state`
- `POST /api/local/room/queue`, `DELETE /api/local/room/queue/{itemId}`
- `POST /api/local/room/playback`, `POST /api/local/room/playback/state`
- `GET /api/local/room/youtube/search?q=&maxResults=`
- `GET /api/local/room/playback/source/{videoId}`
- `GET /api/local/realtime/config` *(additive)* — `{ key }` app key Reverb; `503 realtime_unavailable` bila kosong

Realtime:

- `POST /broadcasting/auth` — menerima Sanctum bearer token portal (owner/cashier) **atau** device token; channel `private-room.{roomId}` (portal user atau device milik room tersebut) dan `private-site.monitoring` (portal user saja).
- Event: `room.state` di `room.{roomId}`, `session.warning` di `room.{roomId}`, `site.monitoring` di `site.monitoring`.

Semua respons sukses berupa JSON flat (tanpa wrapper `{success,data}`). Respons error
memakai envelope `{success:false, code, message, errors, error:{code,message,details}, meta:{request_id,server_time}}`. Header `X-Request-Id` (echo dari request atau UUID) dan
`X-Server-Time` selalu dikirim. Pagination opt-in lewat `?page=&per_page=` → `{data, meta}`.

## Scheduler

Didefinisikan di `routes/console.php`:

| Command | Jadwal | Perilaku |
| --- | --- | --- |
| `sessions:warning` | tiap menit | Kirim `SessionWarning` pada window 5 menit sebelum `scheduled_end_at`, sekali per sesi (`warning_sent_at`) |
| `sessions:expire` | tiap menit | Auto-end sesi `active` yang melewati `scheduled_end_at` (tanpa transaksi; pembayaran manual via `POST /api/local/transactions`) |
| `cloud:sync` | tiap 5 menit | Heartbeat + telemetry/audit log outbox ke cloud (`X-Site-Token`), retry exponential backoff `min(3600, 30 * 2^attempts)` dtk, simpan license dari heartbeat |
| `license:refresh` | tiap jam | Ambil license terbaru dari `GET /api/cloud/sites/{siteCode}/license`, reset offline counter, store dokumen |

## Lisensi offline

- Verifikasi signature Ed25519 dokumen license dengan `LICENSE_PUBLIC_KEY`; dokumen invalid → `403 license_invalid` / publik `expired`.
- Status: `trial | active | grace_period | expired | suspended | cancelled`.
- `offline_days_count` dihitung dari selisih hari sejak `last_verified_online_at`:
  - 0–4 hari → status dasar (`active`/`trial`)
  - 5–6 hari → `grace_period` (masih boleh mulai sesi, warning)
  - ≥7 hari, payload `suspended`, atau `cancelled` → `suspended`/`cancelled` (mulai/extend → `403 license_suspended`); end sesi selalu boleh
- `POST /api/local/license/refresh` gagal cloud → `503 license_refresh_failed` dan cache lama dipertahankan.

## Testing

```bash
php artisan test
```

Suite menggunakan SQLite `:memory:`, cache `array`, queue `sync`, broadcast `null`
(lihat `phpunit.xml`). Coverage: auth/RBAC & rate limiter, lisensi offline (17+ skenario),
pairing & device, room/room-type, sesi + command warning/expire + idempotency, room
client (queue/playback/state), YouTube URL, pencarian sidecar/Data API, source, transaksi + struk +
laporan + user + audit log + branding, realtime broadcast auth & event payload, cloud
sync outbox/backoff/license refresh.

## Catatan integrasi, additive & gap

- **Additive di luar kontrak beku**: `GET/PUT /api/local/branding`, CRUD
  `/api/local/users`, `GET /api/local/audit-logs`, `GET /api/local/sessions` &
  `GET /api/local/sessions/{id}`, alias `POST /api/local/sessions`, endpoint
  `/api/local/transactions*` + `/print`, `GET /api/local/realtime/config`,
  field `expires_in` pada respons pairing, `Idempotency-Key` pada end sesi,
  pagination opt-in `page`/`per_page`, kolom branding aditif
  (`tagline`/`secondary_color`/`receipt_footer`). Field `branding` ditambahkan
  pada `RoomState` dengan semua field teks selalu string + `updated_at` ISO.
- **CORS**: allowlist `CORS_ALLOWED_ORIGINS` (dipisah koma) untuk `api/*` dan
  `broadcasting/*`, `supports_credentials=false`, header terekspos
  `X-Request-Id`/`X-Server-Time`. Request tanpa kredensial selalu mendapat
  `401` envelope JSON (bukan redirect/500).
- **Pairing TTL**: default `10` menit sesuai task (`PAIRING_CODE_TTL_MINUTES`), berbeda
  dari catatan 30 menit di open questions; dapat diubah lewat env.
- **Delete yang ditolak**: room dengan sesi/riwayat, room type yang dipakai, user
  dengan riwayat → `409 operation_rejected`; `last_owner` dan `cannot_delete_self` →
  `422`. Status room `occupied` tidak bisa diset manual → `422 operation_rejected`.
- **Tablet terkunci**: `is_tablet_locked` memblokir write queue/playback dari device
  tablet → `422 operation_rejected`; room client tetap diizinkan.
- **YouTube search**: Compose menjalankan service internal `youtube-search`
  (Node + `youtubei.js` pinned) dengan healthcheck; route publik tidak berubah.
  Provider dipilih lewat `YOUTUBE_SEARCH_PROVIDER` (`sidecar` default atau
  `dataapi` + `YOUTUBE_DATA_API_KEY`). Hasil sukses di-cache lintas ruangan
  (tidak kosong 600 dtk, kosong 30 dtk) dan cache hit gratis; hanya cache-miss
  yang memanggil sidecar yang dibatasi 60/menit per perangkat (`429` +
  `Retry-After`). Sidecar membatasi percobaan upstream global 60/menit (burst
  5), menggabungkan pencarian identik, dan mengantrekan maksimal 2 dtk sebelum
  `429`; `429` sidecar dipetakan ke `429` lokal tanpa cache. Search
  disabled/tidak terkonfigurasi → `503 youtube_search_unavailable`, kegagalan
  upstream lain → `502 youtube_search_failed`.
- **YouTube adaptive mux tidak diimplementasikan**: source membutuhkan sidecar
  (`YOUTUBE_STREAM_ENABLED` + URL). Bila disabled atau respons adaptive → `503
  stream_unavailable`.
- **Sesi auto-ended** (`sessions:expire`) tidak membuat transaksi; kasir mencatat
  pembayaran lewat `POST /api/local/transactions` (`session_id`, `payment_method`,
  opsional `amount`, `cash_received`, `note`). End normal menghitung tagihan
  proporsional (`hourly_rate × elapsed_minutes / 60`, minimum 1 menit) dan
  mengembalikan `{session, transaction, receipt}`.
- **Struk**: nomor `INV-YYYYMMDD-NNNN`; `GET .../receipt` JSON terstruktur, `GET .../print`
  HTML siap cetak termal (`resources/views/receipt-print.blade.php`).
- Kontrak REST lengkap: `docs/API_CONTRACT.md`; pertanyaan terbuka backend:
  `docs/OPEN_QUESTIONS_BACKEND.md`.
