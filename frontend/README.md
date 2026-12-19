# Frontend — Karaoke KiosK

npm workspaces untuk tiga webapp browser (React 19 + Vite + TypeScript strict) dan tiga
paket bersama, dibangun terhadap `docs/API_CONTRACT.md` v1.0.0. Room Client **bukan**
bagian dari folder ini — Room Client adalah aplikasi Electron di `../electron/` yang
didistribusikan sebagai `karaoke-room-<versi>.AppImage`.

## Workspace

| Workspace | Base path | Port dev | Target API | Proxy Vite dev |
| --- | --- | --- | --- | --- |
| `apps/superadmin` (`@karaoke/superadmin`) | `/admin/` | 5176 | Cloud API (`/api/cloud`) | `/api` → `http://localhost:8081` |
| `apps/cashier` (`@karaoke/cashier`) | `/cashier/` | 5175 | Local Server API (`/api/local`) | `/api`, `/broadcasting` → `http://localhost:8080` |
| `apps/tablet` (`@karaoke/tablet`) | `/tablet/` | 5174 | Local Server API (`/api/local`) | `/api`, `/broadcasting` → `http://localhost:8080` |
| `packages/shared` (`@karaoke/shared`) | — | — | — | Tipe DTO, konstanta, label, formatter, validasi, RBAC, logika sesi/antrean/room-state |
| `packages/api-client` (`@karaoke/api-client`) | — | — | — | HTTP client Cloud/Local, token store, realtime Reverb, pembaca env |
| `packages/ui` (`@karaoke/ui`) | — | — | — | CSS global, komponen UI, router history ringan, hook, toast |

## Prasyarat & perintah

Prasyarat: Node.js 20+ dan npm (workspace memakai npm workspaces).

```bash
cd frontend
npm install
npm run dev        # 3 Vite dev server paralel
npm run build      # build produksi semua app ke apps/*/dist
npm run test       # Vitest (paket bersama)
npm run lint       # ESLint
npm run typecheck  # TypeScript strict per workspace
```

Menjalankan satu app: `npm run dev --workspace @karaoke/cashier` (atau `@karaoke/superadmin`,
`@karaoke/tablet`).

## Environment variables

Semua variabel opsional (template: `frontend/.env.example`). Salin ke
`apps/<app>/.env.local` untuk app terkait (Vite membaca env dari folder root app), atau
ekspor langsung di shell sebelum menjalankan dev/build.

| Variabel | Default development | Default build produksi | Dipakai oleh | Keterangan |
| --- | --- | --- | --- | --- |
| `VITE_CLOUD_API_URL` | `''` (same-origin, lewat proxy `/api`) | `''` | superadmin | Base URL Cloud API, mis. `https://cloud.example.id` |
| `VITE_LOCAL_API_URL` | `''` (same-origin, lewat proxy `/api` + `/broadcasting`) | `''` | cashier, tablet | Base URL Local Server API, mis. `http://localhost:8080` |
| `VITE_LOCAL_WS_URL` | `ws://localhost:8083` | `''` (realtime off → polling) | cashier, tablet | Base WebSocket Reverb local server (protokol Pusher v7) |
| `VITE_REVERB_APP_KEY` | `dev-local-key` | `''` (realtime off → polling) | cashier, tablet | Harus sama dengan `REVERB_APP_KEY` local server |

Catatan:

- Default dev `ws://localhost:8083` dan `dev-local-key` mengikuti `docker-compose.yml`
  (`LOCAL_WS_PORT`, `REVERB_LOCAL_APP_KEY`). Bila backend memakai key lain, set
  `VITE_REVERB_APP_KEY` agar sama.
- Build produksi tidak memakai default dev. Bila `VITE_LOCAL_WS_URL` atau
  `VITE_REVERB_APP_KEY` kosong, koneksi realtime dinonaktifkan dan UI otomatis memakai
  polling. Isi dengan URL `wss://` dan app key backend untuk mengaktifkan realtime.
- Proxy Vite hanya berlaku saat `npm run dev`/`vite preview`; build produksi membutuhkan
  serving satu origin dengan API (reverse proxy) atau konfigurasi CORS backend (termasuk
  endpoint `/broadcasting/auth`). Backend sekarang menyediakan allowlist
  `CORS_ALLOWED_ORIGINS` di `cloud/` dan `local-server/` (dev compose default:
  `http://localhost:5174,http://localhost:5175,http://localhost:5176`); isi dengan origin
  portal sebenarnya untuk produksi.

## Arsitektur singkat

- **`packages/shared`** — DTO tipe untuk seluruh kontrak, label Bahasa Indonesia,
  formatter (`formatIDR`, tanggal `Asia/Jakarta`, `formatCountdown`, durasi), validasi
  form (`validateLogin`, `validateRoomForm`, `validateSessionEnd`, `validateYouTubeQuery`,
  dst.), RBAC `can(role, permission)`, helper sesi/antrean (`computeLiveRemainingSeconds`,
  `getSessionWarningLevel`, `activeQueue`, `canRemoveQueueItem`), dan reducer room
  (`roomViewReducer`, `buildPlaybackCommand`, `canControlPlayback`, `isTabletLocked`).
- **`packages/api-client`** — `createCloudClient` / `createLocalClient` membungkus `fetch`
  dengan timeout, bearer token, body sukses datar (flat), dan parsing error envelope
  `{ success: false, code, message, errors, meta? }` menjadi `ApiError`. `createTokenStore`
  menyimpan sesi di `localStorage` dengan key `kk.cloud.session` (superadmin),
  `kk.local.session` (cashier), dan `kk.device.session` (tablet). `createRealtime`
  mengimplementasikan protokol Pusher v7/Laravel Reverb tanpa dependency tambahan
  (`pusher:connection_established` → `POST /broadcasting/auth` →
  `pusher:subscribe` privat, `pusher:ping/pong`, reconnect backoff eksponensial, status
  `polling` saat WS gagal/kosong).
- **`packages/ui`** — `styles.css` global (dark theme, print CSS struk `.kk-receipt`,
  layout responsif), komponen (`AppShell`, `PageHeader`, `Card`, `StatCard`, `DataTable`,
  `Modal`, `ConfirmDialog`, `Alert`, `Badge`, `Button`, field form, `ToastProvider`,
  `LoadingState`, `EmptyState`), hook (`useResource`, `useInterval`, `useToast`), dan
  `RouterProvider`/`useRouter` berbasis History API dengan `basePath` (tanpa react-router).

## Fitur per aplikasi

### Superadmin — `apps/superadmin` (`/admin/`)

- Login/logout portal cloud dengan verifikasi sesi `GET /api/cloud/me` saat load.
- Overview agregat cloud.
- Manajemen Tenants, Plans, Sites (CRUD, suspend/reactivate, rotate site token yang
  ditampilkan sekali), Subscriptions, Invoices (buat, tandai lunas, void).
- Licenses: terbitkan, cabut, unduh dokumen lisensi (JSON), dan tombol **Pastikan Lisensi
  Site** yang memanggil `POST /api/cloud/sites/{site}/license/ensure` (idempoten).
- Telemetry dan Audit Logs (baca-saja) dengan filter site/action/limit.
- State loading/error/empty yang jelas dan dialog konfirmasi untuk aksi destruktif.

### Kasir & Site Admin — `apps/cashier` (`/cashier/`)

- Login/logout akun `owner` atau `cashier`; navigasi dan aksi dibatasi RBAC
  (`can(role, permission)`).
- Dashboard: statistik hari ini, status lisensi (dan sinkronisasi lisensi owner),
  kartu ruangan dengan aksi mulai/perpanjang/akhiri sesi, peringatan 5 menit terakhir
  (`SESSION_WARNING_SECONDS = 300`), toggle kunci tablet.
- Pembayaran saat mengakhiri sesi: `cash`, `qris_static`, `transfer`, `edc`; validasi uang
  tunai dan kembalian; `Idempotency-Key` dikirim pada `POST /api/local/sessions/{id}/end`;
  struk tampil di modal dan dapat dicetak via dialog print browser (CSS 80mm).
- Ruangan (CRUD owner, tarif flat per jam, toggle kunci), Tipe Ruangan (CRUD owner),
  Perangkat (daftar status online/offline, buat kode pairing 6 digit dengan hitung mundur
  TTL dari `expires_in`/`expires_at` + salin `tablet_url`, cabut perangkat owner).
- Transaksi (filter tanggal + limit), Laporan owner (`group_by=room|cashier`), Pengguna
  owner (CRUD `owner`/`cashier`), Branding owner (`GET/PUT /api/local/branding`; respons
  404 ditampilkan sebagai state "fitur belum tersedia" yang jelas).
- Realtime `private-site.monitoring` dengan polling fallback (5 detik saat realtime tidak
  aktif, 30 detik saat aktif).

### Tablet — `apps/tablet` (`/tablet/`)

- Pairing lewat `POST /api/local/devices/pair` dengan `device_type: "tablet"`; kode 6
  digit (bisa di-prefill dari `?code=` atau `?pair=`); device token disimpan di
  `kk.device.session`.
- Status ruangan dari `GET /api/local/room/state`: hitung mundur selaras `server_time`,
  peringatan akhir sesi, progress bar.
- Cari lagu di YouTube (`GET /api/local/room/youtube/search`), tempel URL YouTube, tambah
  ke antrean, hapus item antrean (item yang sedang diputar tidak dapat dihapus).
- Kontrol pemutaran: putar/jeda, lewati, volume slider melalui
  `POST /api/local/room/playback` (`buildPlaybackCommand`).
- Banner dan penonaktifan kontrol saat `tablet_locked` atau belum ada sesi aktif.
- Realtime channel privat `room.<room_id>` (`room.state`, `session.warning`) dengan
  polling fallback 5 detik; tombol sentuh besar dan input `inputmode="numeric"`.
- Lepas tablet / pindah ruangan: menghapus sesi perangkat lokal lalu pairing ulang dengan
  kode baru dari kasir.

## Testing & check

- `npm run test` menjalankan Vitest untuk `packages/**/*.test.{ts,tsx}`: API client
  (envelope sukses/error, header auth, pairing, token store, protokol realtime, env),
  utilitas shared (IDR, tanggal/durasi, validasi YouTube/form, RBAC, sesi, antrean,
  reducer room-state/playback), dan komponen UI minimal dengan
  `@testing-library/react` + `jsdom`.
- `npm run lint`, `npm run typecheck`, dan `npm run build` harus lulus di ketiga app dan
  paket.

## Known gaps

Lihat `docs/API_GAPS.md` untuk asumsi endpoint aditif (branding), alur "Pastikan Lisensi
Site" sisi klien, detail realtime, dan catatan integrasi lainnya.
