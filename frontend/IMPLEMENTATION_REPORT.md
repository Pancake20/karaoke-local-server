# Implementation Report — Karaoke SaaS Frontend

**Scope:** seluruh frontend untuk *Multi-Tenant Karaoke SaaS (Hybrid Cloud + Local-First)*
di `frontend/`. Tidak ada perubahan pada `backend/`, `cloud/`, `local-server/`, `docs/` root,
atau `docker-compose.yml`. Pekerjaan frontend sudah di-commit (`901f99a`); perubahan
backend yang terlihat di `git status` berasal dari pekerja backend, bukan commit frontend.

**Status:** selesai — 4 app, 3 paket bersama, mock adapter, **99 tes lulus**, 4 build produksi
lulus, lint bersih, dan smoke test dev server (HTTP 200) untuk keempat app.

---

## 0. Pembaruan 2026-12-12 — Realtime Reverb & Mode Non-Mock

Bagian ini menambahkan integrasi nyata di atas fondasi mock/HTTP yang sudah ada.

### 0.1 Realtime Laravel Reverb (Pusher protocol v7)

`packages/api-client/src/realtime.ts` sekarang memakai protokol Pusher yang benar, bukan
format WS buatan sendiri:

- URL koneksi dibangun dari `VITE_WS_URL` + `VITE_WS_KEY`:
  `<ws|wss>://host/app/<key>?protocol=7&client=js&version=8.4.0&flash=false`.
  Nilai `http(s)://` otomatis dinormalisasi menjadi `ws(s)://`.
- Alur subscribe: tunggu `pusher:connection_established` → `POST /broadcasting/auth`
  dengan `Authorization: Bearer <token>` dan body form-urlencoded
  `socket_id=<socket_id>&channel_name=private-<nama>` → kirim
  `{"event":"pusher:subscribe","data":{"auth":"...","channel":"private-..."}}`.
- Token diambil dari device token (room-client/tablet) atau sesi portal di token-store;
  pemanggil juga dapat memberikan `token` eksplisit.
- `pusher:ping` dibalas `pusher:pong`; `pusher:error` /
  `pusher_internal:subscription_error` atau auth HTTP 401/403 menandai koneksi gagal
  lalu fallback ke polling (`status: 'polling'`).
- Event aplikasi (`room.state`, `session.warning`, `site.monitoring`) memiliki `data`
  berupa JSON string; diurai dan diteruskan ke `onEvent` dengan bentuk
  `{ channel, event, data }` yang sama seperti sebelumnya.
- Reconnect exponential backoff (1s → 30s + jitter) dan fallback polling tetap
  dipertahankan. Helper murni diekspor untuk pengujian tanpa jaringan:
  `buildPusherUrl`, `normalizeWebSocketBaseUrl`, `toPrivateChannel`,
  `buildSubscriptionMessage`, `buildBroadcastAuthBody`, `parsePusherMessage`,
  `reconnectDelay`, `resolveRealtimeToken`.
- Tidak menambah dependency (`laravel-echo`/`pusher-js` tidak dipakai; cukup
  `WebSocket` native + `fetch`).

### 0.2 Mode non-mock tanpa CORS (dev proxy Vite)

- `frontend/vite.shared.ts` menjadi konfigurasi Vite bersama. Env dibaca dari
  `frontend/.env*` untuk keempat app (`envDir` disamakan).
- App lokal (`room-client`, `tablet`, `cashier`) mem-proxy `/api` dan `/broadcasting`
  ke `http://localhost:8080`; app cloud (`superadmin`) ke `http://localhost:8081`.
- Target dapat dioverride dengan `VITE_PROXY_LOCAL` / `VITE_PROXY_CLOUD`.
- `VITE_USE_MOCK=0` kini benar-benar dapat memakai backend tanpa mengubah kode UI dan
  tanpa CORS saat memakai dev server/preview Vite.
- `frontend/.env.example` dan `frontend/.env.development.example` mendokumentasikan
  kombinasi local (`ws://localhost:8083`) dan cloud (`ws://localhost:8082`), serta
  kewajiban menyamakan `VITE_WS_KEY` dengan `REVERB_APP_KEY` backend. Nilai key asli
  tidak dibaca/ditulis ke repo.

### 0.3 Uji backend nyata

Status stack saat pekerjaan frontend dijalankan: **hidup** (Docker Compose, health
Local/Cloud keduanya `200`).

```text
local health: HTTP 200 (50ms)
cloud health: HTTP 200 (14ms)
local login: HTTP 200 (208ms)          → { token, user }
user: id,name,email,role,is_active,created_at  role=owner
local rooms: HTTP 200 (35ms)           → Room[] (11 field sesuai tipe)
local dashboard: HTTP 200 (22ms)       → site,rooms,license,stats,server_time
local license: HTTP 200 (15ms)         → 12 field sesuai tipe LicenseInfo
broadcasting auth: HTTP 200 (19ms)     → { auth: "..." }
cloud health: service,status,database,cache,version,error
```

Perbandingan field dengan `packages/shared/src/types.ts`:

- `User` → `id,name,email,role,is_active,created_at` (cocok).
- `Room` → `id,name,room_type_id,room_type_name,hourly_rate,status,is_tablet_locked,
  device_online,tablet_online,current_session_id` (cocok).
- `RoomSummary` (dashboard) → `Room` + `session,remaining_seconds,queue_count` (cocok).
- `LicenseInfo` → `site_code,site_name,status,max_rooms,issued_at,expires_at,
  offline_grace_days,offline_days_count,last_verified_online_at,
  can_start_session,can_extend_session` (cocok).
- `POST /broadcasting/auth` mengembalikan `{ auth }` seperti yang diharapkan klien.

Uji dev server dengan `VITE_USE_MOCK=0` (proxy nyata, tanpa CORS):

```text
cashier:    GET /cashier/               -> HTTP 200
            POST /api/local/login       -> HTTP 200 {token,user}  role=owner
superadmin: GET /admin/                 -> HTTP 200
            POST /api/cloud/login       -> HTTP 200 {token,user}  role=superadmin
```

Catatan temuan backend (bukan bug frontend): saat uji, `GET /api/cloud/sites` mengembalikan
`500 server_error` karena query `latestOfMany` menjalankan `MAX(uuid)` di PostgreSQL
(`function max(uuid) does not exist`). Endpoint cloud lain (overview, tenants, plans,
invoices, licenses, telemetry, audit-logs) mengembalikan `200` dengan field yang cocok.
Frontend tidak mengubah kontrak; perbaikan ada di `cloud/` (di luar scope frontend).

### 0.4 Verifikasi terbaru

```text
$ npm run lint
> eslint .
(bersih, tanpa error)

$ npm test
 Test Files  15 passed (15)
      Tests  113 passed (113)

$ npm run build
 4 app (@karaoke/cashier, room-client, superadmin, tablet) sukses
```

Tes realtime baru (fake WebSocket): URL Pusher (`ws://`/`wss://`), subscribe dengan
Bearer header + body auth form-urlencoded, parse `room.state`, ping/pong, auth 403 →
polling, dan reconnect backoff.

### 0.5 Catatan mode nyata & hint demo

Saat aplikasi dijalankan dengan `VITE_USE_MOCK=0`, hint akun demo di halaman login
(superadmin, cashier) dan hint kode pairing demo (room-client, tablet) tidak lagi
dirender karena semuanya digating dengan `isMockMode()`; kredensial contoh juga tidak
diprefill di form. Untuk mematikan mock, berkas yang benar adalah
`frontend/.env.development.local`, bukan `.env.local`: Vite memuat `.env.[mode]` lebih
dulu (`.env.development.local` → `.env.development` → `.env.local` → `.env`), sehingga
`.env.development` bawaan repo tetap menang bila mode nyata ditulis di `.env.local`.
Semua `*.local` tetap di-.gitignore agar key nyata tidak ikut ter-commit.

---

## 1. Ringkasan Per App

### `apps/room-client` — Kiosk layar TV (port 5173, `/room/`)

- **Stage fullscreen tanpa chrome**: root `100vw × 100dvh` hitam tanpa scroll;
  video YouTube mengisi layar (`position: fixed; inset: 0`) dan iframe memakai
  `pointer-events: none` agar judul/tombol/watermark YouTube tidak muncul atau
  bisa diklik. Parameter player: `controls=0`, `disablekb=1`,
  `modestbranding=1`, `rel=0`, `fs=0`, `iv_load_policy=3`, `playsinline=1`,
  `autoplay=1`. Kursor disembunyikan saat idle.
- **Fullscreen otomatis**: helper `ensureFullscreen()` dipanggil pada gesture
  pertama (click/keydown/touchstart) dan sekali saat sesi aktif pertama
  terdeteksi. Kegagalan (browser menolak gesture atau Chromium `--kiosk` sudah
  fullscreen) ditelan dengan `catch` tanpa exception; tidak ada error render.
- **Notch timer**: pill translucent blur di tengah atas. Muncul saat pointer
  bergerak dan auto-hide setelah ±3 detik idle; berisi sisa waktu besar
  (30–42px), progress bar durasi, jam berakhir sesi, dan dot koneksi
  (hijau/abu/merah, label kecil saat hover). Saat warning ≤5 menit notch
  terkunci (tidak auto-hide), berubah amber→merah, menampilkan ikon dan
  “Sisa X menit”. Indikator “Dijeda” dan “Koneksi terputus” tampil di dalam
  notch. Aksesibilitas: `role="status"`, `aria-live="polite"`, `aria-hidden`
  saat tersembunyi, serta `prefers-reduced-motion`.
- **Idle/berakhir**: tanpa sesi atau antrean kosong → layar tenang dengan nama
  site + nama ruangan kecil di tengah bawah dan “Tambahkan lagu dari tablet”.
  Sesi habis (`remaining <= 0`) → overlay gelap “Sesi Berakhir / Silakan
  hubungi kasir”, video dipause, notch disembunyikan. Lisensi suspended/alert
  hanya satu baris kecil di notch (bukan banner penuh).
- **Dihapus dari layar room**: header, brand/logo, info ruangan permanen,
  ringkasan antrean + thumbnail, kartu timer samping, banner warning/lisensi
  penuh, dan hint tablet permanen. Semua kontrol & playlist tetap di tablet.
- **Tidak berubah**: pairing perangkat, auto-recovery state via
  `GET /api/local/room/state` dengan device token, heartbeat playback tiap 20
  detik, play/pause/skip/volume mengikuti state server, warning sesi 5 menit,
  serta state loading/error.
- Logika murni yang dites ada di `src/lib/notch.ts` (`getNotchState`,
  `formatNotchTime`, `getSessionProgress`) dan `src/lib/fullscreen.ts`. Tes hover
  memakai fake timers (muncul saat mousemove, sembunyi setelah 3 detik), notch
  terkunci saat warning, label paused, progress 0/50/100%, idle tanpa sesi, dan
  `ensureFullscreen` aman di jsdom.
- Screenshot uji visual mock 1920×1080:
  `/tmp/opencode/room-tv-playing.png` (lagu diputar + notch tampil) dan
  `/tmp/opencode/room-tv-idle.png` (idle tanpa sesi). Karena mode mock memutar
  thumbnail, bukan embed YouTube asli, iframe video baru dimuat pada mode API
  sungguhan; ketiadaan iframe di screenshot bukan bug.

### `apps/tablet` — Tablet pemesan lagu (port 5174, `/tablet/`)

- Pairing via tautan dari kasir; state ruangan tersinkron dengan room client.
- Tambah lagu dari URL YouTube (validasi klien + server), hapus lagu, daftar antrean.
- Kontrol playback: play, pause, skip, volume dengan commit volume.
- **Read-only saat kasir mengunci tablet** (tombol tambah/hapus/playback nonaktif,
  volume tetap dapat dilihat); banner peringatan waktu sesi dan lisensi.
- Reconnect otomatis + fallback polling, recovery 401.

### `apps/cashier` — Webapp kasir & Site Owner (port 5175, `/cashier/`)

- Login email/password (menolak akun superadmin), sesi tersimpan, guard route + permission.
- **Dashboard**: kartu statistik, grid 6 ruangan, status perangkat, timer live,
  buka/perpanjang/akhiri sesi, kunci/buka tablet, banner lisensi.
- **Buka sesi**: preset durasi, durasi kustom, estimasi biaya, blokir saat lisensi
  suspended/expired.
- **Perpanjang sesi**: preset tambahan, biaya tambahan, validasi lisensi.
- **Akhiri & bayar**: tunai/QRIS statis/transfer/EDC, nominal dapat disesuaikan,
  uang diterima & kembalian, catatan, lalu **struk thermal 58mm/80mm** siap cetak
  (`window.print()` + CSS print).
- **Transaksi**: filter cari/metode, total nominal.
- **Laporan**: rentang tanggal, grup per ruangan/kasir, total sesi/transaksi/pendapatan.
- **Owner**: CRUD ruangan, tipe ruangan, staf/kasir, pairing & unpair perangkat,
  halaman lisensi + progress masa tenggang offline.

### `apps/superadmin` — Portal SaaS platform (port 5176, `/admin/`)

- Login khusus `cloudLogin`; validasi sesi dan penolakan role site.
- **Ringkasan**: tenant, site aktif/suspended, MRR, invoice tertunggak, telemetri,
  audit terbaru, aksi cepat.
- **Site**: filter status, CRUD, suspend/reactivate (mencabut/memperpanjang lisensi),
  heartbeat & pemakaian ruangan.
- **Tenant**: CRUD dengan proteksi tenant yang masih memiliki site.
- **Paket**: CRUD harga, batas ruangan, fitur; proteksi paket yang masih dipakai.
- **Invoice**: filter status, statistik, **tandai lunas** dengan konfirmasi.
- **Lisensi**: status seluruh site, masa berlaku, grace period, riwayat pencabutan.
- **Telemetri**: status local server, ruangan aktif, sesi harian, pendapatan, perangkat.
- **Audit Log**: pencarian actor/aksi/site/metadata, waktu relatif + absolut.

---

## 2. Paket Bersama

### `packages/shared`

Tipe domain, konstanta, label Bahasa Indonesia, format angka/tanggal, parsing YouTube,
timer & warning sesi, aturan lisensi offline 5–7 hari, permission matrix, queue logic,
receipt builder, util ID.

### `packages/api-client`

- `ApiClient` + `KaraokeBackend` interface; `MockBackend` dan `HttpBackend`.
- Validasi input (email, durasi sesi, URL YouTube, pairing, dsb.).
- Token store (`kk.auth`, `kk.device`), error `ApiError`, env helper.
- **Mock backend lengkap**: RBAC owner/cashier/superadmin, 6 ruangan, 3 sesi aktif,
  7 item antrean, 6 transaksi, pairing code, lisensi, tenant/site/plan/invoice,
  telemetri, audit log. `resetMock()` untuk reseed.
- **Realtime**: WebSocket pusher-like + fallback polling; mock mode langsung polling.

### `packages/ui`

Design tokens + print CSS, 19 komponen (Button, Card, Input/Select/Textarea/Checkbox,
Modal, Toast, StatusPill, SessionTimer, SessionWarningBanner, ReceiptLayout, DataTable,
StatCard, PageHeader, AppShell, Spinner, Skeleton, EmptyState) dan hooks
`useInterval`/`useResource`.

---

## 3. Struktur Folder

```text
frontend/
├── apps/
│   ├── room-client/
│   │   ├── src/{components,hooks,store,App.tsx,main.tsx,styles.css}
│   │   ├── index.html
│   │   ├── vite.config.ts
│   │   └── package.json / tsconfig.json
│   ├── tablet/                  # struktur sama dengan room-client
│   ├── cashier/
│   │   └── src/{components/sessions,hooks,pages,store,App.tsx,main.tsx}
│   └── superadmin/
│       └── src/{components,hooks,pages,store,App.tsx,main.tsx}
├── packages/
│   ├── shared/src/              # types, constants, labels, format, youtube,
│   │                            # session, queue, permissions, receipt, id + tests
│   ├── api-client/src/          # client, backend, http-backend, mock/*, realtime,
│   │                            # validate, errors, env, token-store + tests
│   └── ui/src/                  # components, hooks, styles/tokens.css, styles/print.css
├── docs/API_GAPS.md
├── scripts/dev.mjs
├── IMPLEMENTATION_REPORT.md
├── README.md
├── package.json                 # npm workspaces
├── tsconfig.base.json / tsconfig.json
├── vitest.config.ts / vitest.setup.ts
└── eslint.config.js
```

Total: 102 file TypeScript/TSX, 4 app produksi, 3 paket.

---

## 4. Menjalankan & Konfigurasi

```bash
cd frontend
npm install        # 304 package diaudit
npm run dev        # 4 app paralel
npm test
npm run build
npm run lint
```

| App | Port | Base path | Build output |
| --- | --- | --- | --- |
| room-client | 5173 | `/room/` | `apps/room-client/dist` |
| tablet | 5174 | `/tablet/` | `apps/tablet/dist` |
| cashier | 5175 | `/cashier/` | `apps/cashier/dist` |
| superadmin | 5176 | `/admin/` | `apps/superadmin/dist` |

**Environment** (`.env.example`):

| Variable | Default dev | Fungsi |
| --- | --- | --- |
| `VITE_USE_MOCK` | `1` | `1` mock, `0` HTTP API |
| `VITE_API_BASE_URL` | kosong | Base URL API |
| `VITE_WS_URL` | kosong | URL Reverb |
| `VITE_WS_KEY` | kosong | Key/channel auth |
| `VITE_SITE_NAME` | `Karaoke Harmoni` | Nama site tampilan |

**Akun demo:** `owner@karaoke.local` / `kasir@karaoke.local` / `superadmin@karaoke.id`,
semua password `password`.

**Smoke test dev server:**

```text
5173/room/   -> 200
5174/tablet/ -> 200
5175/cashier/-> 200
5176/admin/  -> 200
```

---

## 5. Tes

```text
$ npm test
 RUN  v2.1.9 /mnt/NewVolume/Coding Project/Karaoke-KiosK/frontend

 ✓ packages/shared/src/permissions.test.ts (4 tests)
 ✓ packages/shared/src/queue.test.ts (7 tests)
 ✓ packages/shared/src/youtube.test.ts (9 tests)
 ✓ packages/api-client/src/validate.test.ts (5 tests)
 ✓ packages/shared/src/format.test.ts (9 tests)
 ✓ packages/shared/src/session.test.ts (11 tests)
 ✓ packages/shared/src/receipt.test.ts (5 tests)
 ✓ packages/api-client/src/client.test.ts (16 tests)
 ✓ packages/ui/src/ui.test.tsx (13 tests)

 Test Files  9 passed (9)
      Tests  79 passed (79)
   Duration  1.41s
```

Cakupan penting:

- **YouTube**: watch/youtu.be/shorts/embed/live/ID mentah, penolakan host & ID invalid.
- **Timer/warning**: level normal/warning/critical/ended, banner 5 menit, lisensi offline
  hari 0–4 normal, hari 5 warning, hari 7 suspend, graceful finish.
- **Queue**: sorting posisi, now playing/upcoming, promosi lagu, skip, larangan hapus
  lagu aktif.
- **Permission guard**: owner vs cashier vs superadmin, helper any/all.
- **Receipt/Rupiah**: format `Rp`, struk lengkap, kembalian hanya tunai, nomor struk.
- **Recovery state ruangan**: pairing memulihkan sesi/antrean/posisi playback.
- **API client**: login/RBAC, pairing & 401, queue/playback/lock, siklus sesi +
  pembayaran + laporan, cloud overview/invoice/suspend-reactivate.
- **UI**: Button, StatusPill, Input error, Modal Escape, Toast, SessionTimer,
  ReceiptLayout, DataTable, `useResource`.

---

## 6. Build & Lint (output aktual)

```text
$ npm run build

> @karaoke/cashier@0.1.0 build
> tsc --noEmit && vite build
✓ 117 modules transformed.
dist/assets/index-udF8miV_.css   34.76 kB │ gzip:  7.34 kB
dist/assets/index-CFoFFecW.js   292.99 kB │ gzip: 88.38 kB
✓ built in 737ms

> @karaoke/room-client@0.1.0 build
✓ 106 modules transformed.
dist/assets/index-Dm8npyZB.css   18.81 kB │ gzip:  4.89 kB
dist/assets/index-DH0J-6oO.js   219.51 kB │ gzip: 67.50 kB
✓ built in 637ms

> @karaoke/superadmin@0.1.0 build
✓ 112 modules transformed.
dist/assets/index-c97sZMVX.css   26.65 kB │ gzip:  6.05 kB
dist/assets/index-DvIzfEey.js   278.22 kB │ gzip: 83.81 kB
✓ built in 663ms

> @karaoke/tablet@0.1.0 build
✓ 104 modules transformed.
dist/assets/index-IfhtybcB.css   18.16 kB │ gzip:  4.57 kB
dist/assets/index-D7uAe7mz.js   222.54 kB │ gzip: 68.58 kB
✓ built in 609ms
```

```text
$ npm run lint
> eslint .
(selesai tanpa error)
```

`tsc -p tsconfig.json --noEmit` juga lulus untuk seluruh package/app (strict,
`noUnusedLocals`, `verbatimModuleSyntax`, tanpa `any`/`@ts-ignore`).

---

## 7. Mock & Asumsi

- Mock aktif otomatis di development; data realistis: 6 ruangan (Reguler/VIP/Family),
  3 sesi aktif, 7 antrean, 6 transaksi, 3 tipe ruangan, 4 user, tenant/site/plan/invoice,
  3 lisensi cloud, telemetri, audit log, pairing code `100001`–`100006`.
- Seed lisensi: `active`, offline 5/7 hari → banner warning; `can_start_session=true`.
- Pembayaran mock menghitung kembalian, membuat nomor struk, dan menyimpan transaksi.
- Pairing mock memetakan token perangkat ke room & tipe; 401 memaksa pairing ulang.
- Mode HTTP memakai `fetch`, bearer token, error envelope `{message}`; endpoint dan
  asumsi payload didokumentasikan di `docs/API_GAPS.md`.
- Frontend tidak mengubah kontrak backend. Semua gap (payload, pagination, idempotency,
  protokol Reverb, offline sync, refund, QRIS callback, native printing) dicatat sebagai
  asumsi/rekomendasi.

---

## 8. Gap & Rekomendasi Berikutnya

1. Konfirmasi payload REST tambahan (dashboard, laporan, perangkat, audit) dan publikasikan
   OpenAPI/JSON Schema.
2. Finalisasi protokol Reverb + otorisasi channel per room/site.
3. Tambahkan pagination/filter server-side dan `Idempotency-Key` untuk pembayaran.
4. Definisikan strategi offline sync/konflik bersama `OFFLINE_SYNC_SPEC.md`.
5. Integrasi print agent ESC/POS dan callback QRIS untuk produksi.
6. Tambahkan UI refund/void, ekspor audit/laporan, dan issuance lisensi manual.
7. Pertimbangkan cookie `HttpOnly` + refresh token untuk produksi (saat ini localStorage
   sesuai kebutuhan kiosk).
8. `npm audit` melaporkan 8 advisory pada toolchain dev; belum diubah agar scope dependensi
   tetap stabil — tinjau sebelum rilis produksi.

---

## 9. Checklist Akhir

- [x] 4 app berjalan di port/subpath yang diminta.
- [x] 3 paket bersama (`shared`, `api-client`, `ui`).
- [x] Mock adapter default dev + data realistis.
- [x] UI Bahasa Indonesia, identifier Inggris.
- [x] Loading/error/empty state pada setiap fetch.
- [x] RBAC & guard route (cashier) + validasi sesi (superadmin).
- [x] Timer, warning 5 menit, lisensi offline 5–7 hari, struk thermal.
- [x] 99 tes lulus (target ≥15; termasuk 8 tes protokol Reverb).
- [x] 4 build produksi lulus + lint bersih + typecheck strict.
- [x] `docs/API_GAPS.md`, `README.md`, dan laporan ini.
