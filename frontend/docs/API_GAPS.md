# API Gaps & Asumsi Frontend

Dokumen ini mencatat asumsi dan celah integrasi antara frontend (`frontend/`) dan
`docs/API_CONTRACT.md` v1.0.0. Frontend tidak mengubah kontrak; seluruh endpoint yang
dipakai mengikuti kontrak tersebut beserta klarifikasi aditif yang sudah disepakati.

## 1. Ringkasan implementasi terhadap kontrak

- Body sukses berupa JSON datar (tanpa amplop `success`/`data`); error memakai envelope
  `{ "success": false, "code": "...", "message": "...", "errors": {...}, "meta": {...} }`.
- Portal superadmin memakai bearer token Sanctum cloud; portal kasir memakai bearer token
  Sanctum local; tablet memakai device token pada header `Authorization: Bearer`.
- Base path API: `/api/cloud` (port dev 8081) dan `/api/local` (port dev 8080); auth
  broadcasting memakai `POST /broadcasting/auth`.
- Daftar endpoint yang dipakai:
  - **Cloud**: `POST /api/cloud/login`, `POST /api/cloud/logout`, `GET /api/cloud/me`,
    `GET /api/cloud/overview`; CRUD `/api/cloud/tenants`, `/api/cloud/plans`,
    `/api/cloud/sites`; `POST /api/cloud/sites/{id}/suspend|reactivate|token`;
    CRUD `/api/cloud/subscriptions`; `GET/POST /api/cloud/invoices`,
    `POST /api/cloud/invoices/{id}/mark-paid|void`; `GET /api/cloud/licenses`,
    `GET /api/cloud/licenses/{id}/download`,
    `POST /api/cloud/sites/{site}/license`,
    `POST /api/cloud/sites/{site}/license/ensure`,
    `POST /api/cloud/licenses/{id}/revoke`;
    `GET /api/cloud/telemetry`, `GET /api/cloud/audit-logs`.
  - **Local**: `POST /api/local/login`, `POST /api/local/logout`, `GET /api/local/me`
    (respons `{ user, license }`);
    `GET /api/local/license`, `POST /api/local/license/refresh`; `GET /api/local/dashboard`;
    CRUD `/api/local/rooms` + `POST /api/local/rooms/{id}/toggle-lock` +
    `POST /api/local/rooms/{id}/pairing-code`; CRUD `/api/local/room-types`;
    `GET /api/local/devices`, `DELETE /api/local/rooms/{id}/devices/{deviceType}`;
    `POST /api/local/devices/pair`; `GET /api/local/room/state`,
    `GET /api/local/room/youtube/search`, `POST /api/local/room/queue`,
    `DELETE /api/local/room/queue/{item}`,
    `POST /api/local/room/playback`, `GET /api/local/room/playback/source/{videoId}`;
    `POST /api/local/sessions/start`, `POST /api/local/sessions/{id}/extend`,
    `POST /api/local/sessions/{id}/end`; `GET /api/local/transactions`,
    `GET /api/local/reports`; CRUD `/api/local/users`; `GET/PUT /api/local/branding`.

## 2. Asumsi & penyimpangan yang perlu dikonfirmasi

| # | Area | Asumsi frontend | Dampak / rekomendasi |
| --- | --- | --- | --- |
| 1 | Branding (aditif) | `GET/PUT /api/local/branding` (owner, bearer portal) menerima/mengembalikan `{ site_name, tagline, logo_url, logo_type, primary_color (#RRGGBB), secondary_color (#RRGGBB), receipt_footer, theme, updated_at }`; semua field teks selalu string (default `''`, `#7C3AED`, `#22D3EE`, `logo_type: "image"`). | ✅ Direkonsiliasi fase 3: backend menambah kolom aditif `tagline`/`secondary_color`/`receipt_footer` dan `Presented::branding()` selalu mengembalikan string + `updated_at` ISO; objek yang sama ada di `RoomState.branding`. State "belum tersedia" bila 404 tetap ada sebagai fallback. |
| 2 | "Pastikan Lisensi Site" | Memanggil `POST /api/cloud/sites/{site}/license/ensure` lewat `api.ensureLicense(siteId)`; respons berupa dokumen lisensi (`LicenseDocument`). | ✅ Selesai fase 3: endpoint ensure idempoten tersedia di backend (interpretasi §1.9) dan sudah dipakai halaman Licenses; tidak lagi menerbitkan lewat loop `POST /sites/{site}/license`. |
| 3 | Status langganan `past_due` | Form subscription mengirim `past_due`; backend memetakannya ke kolom internal `grace_period` dan mempresentasikannya kembali sebagai `past_due`. | ✅ Terkonfirmasi fase 3 (smoke live + `TenantPlanSiteTest`): nilai yang dikembalikan server adalah `past_due`, label frontend memakai enum yang sama. |
| 4 | Nama channel & event realtime | Cashier berlangganan `private-site.monitoring` (event `site.monitoring` berisi `SiteMonitoringEvent`); tablet berlangganan `private-room.{room_id}` (event `room.state` berisi `RoomState`, `session.warning` berisi `{ session_id, remaining_seconds, message }`). Auth privat memakai `POST /broadcasting/auth` dengan bearer token portal (cashier) atau device token (tablet). | Terverifikasi fase 3 lewat WebSocket nyata: auth device→room 200, owner→monitoring 200, device→monitoring 403, tanpa token 401; subscribe berhasil dan event `room.state`/`site.monitoring` diterima. Fallback polling tetap ada saat realtime gagal. |
| 5 | TTL kode pairing | Kode pairing 6 digit memakai TTL default 10 menit (kontrak §2.6; `PAIRING_CODE_TTL_MINUTES`), respons menyertakan `expires_in=600`. Hitung mundur memakai `expires_in` (detik) bila ada; jika tidak ada, frontend menghitung dari `expires_at`. | Catatan: blok "Additive implementation clarifications" di akhir kontrak menyebut 30 menit — kontradiksi dengan §2.6; implementasi mengikuti §2.6 (10 menit), lihat `docs/OPEN_QUESTIONS_BACKEND.md` A12. |
| 6 | Unpair / pindah ruangan tablet | Tablet melepas dirinya dengan menghapus device token lokal lalu pairing ulang; tidak ada endpoint self-unpair di kontrak. Pencabutan token server-side hanya lewat halaman Perangkat kasir (owner): `DELETE /api/local/rooms/{room}/devices/{deviceType}`. | Device token lama tetap valid di server sampai dicabut owner. Rekomendasi: endpoint self-unpair atau TTL/rotasi device token. Tablet menangani 401/403 dari server dengan menghapus sesi lokal dan kembali ke layar pairing. |
| 7 | Daftar perangkat per ruangan | `GET /api/local/devices` mengembalikan baris per ruangan yang punya data perangkat. Frontend menggabungkan dengan `GET /api/local/rooms` sehingga ruangan tanpa entri ditampilkan offline (belum pernah terlihat). | Bila backend mengembalikan baris untuk semua ruangan, penggabungan tetap idempoten. |
| 8 | Streaming pemutaran di tablet | Tablet adalah permukaan kontrol (play/pause/skip/volume via `POST /api/local/room/playback`); rendering audio/video berada di Room Client Electron. Method `getPlaybackSource` (`GET /api/local/room/playback/source/{videoId}`) tersedia di `@karaoke/api-client` tetapi belum dipakai UI tablet. | Konfirmasi apakah tablet perlu memutar stream secara langsung (`provider: youtubejs`/mux adaptif) atau cukup mengirim perintah playback. |
| 9 | Pembayaran & struk (prepaid) | Mulai sesi dan perpanjangan dibayar di muka per jam utuh (kelipatan 60 menit; total maksimal 720 menit). Body `start`/`extend` mengirim `payment_method`, `cash_received` (khusus tunai), dan `note` opsional; nominal dihitung server (`tarif/jam × menit ÷ 60`) dan respons berisi `{ session, transaction, receipt }` sehingga struk langsung ditampilkan. `Idempotency-Key` dikirim pada `start`, `extend`, dan `end` (key unik dibuat saat modal dibuka). Mengakhiri sesi prepaid hanya mengirim `{}` tanpa tagihan/refund; sesi legacy tanpa transaksi tetap memakai form prorata (`amount`, `payment_method`, `cash_received`). QRIS statis, transfer, dan EDC diverifikasi manual oleh kasir (tanpa callback payment gateway). Struk ditampilkan di modal dan dicetak dengan dialog print browser memakai CSS `.kk-receipt` 80mm. | Perpanjangan juga dibayar di muka (transaksi kedua per sesi); keluar lebih awal tidak ada refund. Replay idempotency mengembalikan respons awal untuk key dan operasi yang sama; key yang dipakai untuk operasi/room berbeda ditolak 422. Belum ada integrasi printer ESC/POS native maupun verifikasi pembayaran otomatis. |
| 10 | Filter transaksi & laporan | Query `from`/`to` dikirim sebagai tanggal `YYYY-MM-DD` dari input tanggal (laporan memakai rentang default 7 hari terakhir); `limit` transaksi dibatasi pilihan klien 50/100/200. Tidak ada pagination offset. | Bila backend menafsirkan `from`/`to` sebagai ISO datetime atau zona waktu berbeda, sesuaikan format di `TransactionsPage`/`ReportsPage`. |
| 11 | Format error & sukses | Parser `ApiError` menerima envelope kontrak dan tetap toleran terhadap body `{ message }` atau respons non-JSON untuk error 4xx/5xx; error jaringan dipetakan ke `status: 0` (`isNetworkError`). Body sukses dianggap datar, termasuk `DELETE` tanpa isi. `409` dipakai untuk operasi ditolak (konflik/constraint), `422` untuk validasi field. | Bila backend menambahkan envelope sukses `{ success: true, data }`, seluruh client perlu penyesuaian. |
| 12 | Penyimpanan token | Token disimpan di `localStorage` (`kk.cloud.session`, `kk.local.session`, `kk.device.session`) agar cocok dengan kiosk tanpa cookie lintas origin. Sesi portal diverifikasi ke `/me` saat load (401/403 membersihkan sesi): cloud `/me` mengembalikan objek user datar, local `/me` mengembalikan `{ user, license }` dan client mengambil `.user`. Device token divalidasi lewat panggilan `GET /room/state` pertama. | Token rentan XSS; pertimbangkan cookie `HttpOnly` atau token berumur pendek untuk produksi. Semua otorisasi tetap divalidasi backend. |
| 13 | Realtime & CORS produksi | Dev proxy Vite hanya untuk pengembangan (`/api` ke 8081 atau 8080, `/broadcasting` ke 8080). Backend kini punya allowlist CORS lewat `CORS_ALLOWED_ORIGINS` (dipisah koma; fallback `FRONTEND_URL`): local `api/*` + `broadcasting/*`, cloud `api/*`, compose dev default `http://localhost:5174,http://localhost:5175,http://localhost:5176`. | ✅ Terkonsiliasi fase 3 (preflight live 204 + `Access-Control-Allow-Origin`, origin ditolak tanpa header ACAO). Produksi wajib mengisi `CORS_ALLOWED_ORIGINS` dengan origin portal sebenarnya, atau menyajikan satu origin via reverse proxy. |
| 14 | Konfigurasi realtime dev | Default development `VITE_LOCAL_WS_URL=ws://localhost:8083` dan `VITE_REVERB_APP_KEY=dev-local-key` mengikuti `docker-compose.yml`. Pada build produksi nilai kosong menonaktifkan WebSocket (mode polling). | ✅ Terkonfirmasi fase 3 cocok dengan compose (`LOCAL_WS_PORT=8083`, `REVERB_LOCAL_APP_KEY=dev-local-key`); tidak ada perubahan. Pastikan `VITE_REVERB_APP_KEY` sama dengan `REVERB_APP_KEY` local server di lingkungan target. |
| 15 | Konfigurasi realtime Room Client (Electron) | `GET /api/local/realtime/config` (aditif, Bearer device token) mengembalikan `{ key }`; `503 realtime_unavailable` bila key kosong. Room Client menurunkan URL WS dari `serverUrl` (`ws://<host>:8083` dev) atau override env `KARAOKE_REVERB_URL`/`KARAOKE_REVERB_KEY`. | Bukan endpoint webapp; tidak dipakai cashier/tablet. Ditambahkan fase 3 agar Room Client bisa bootstrap Reverb tanpa key tertanam di build. |

## 3. Catatan integrasi untuk QA

- Akun kasir/owner dikelola melalui halaman Pengguna (owner) atau seed backend local
  server; tidak ada kredensial yang di-hardcode di frontend.
- Kode pairing dibuat dari menu **Perangkat** (kasir) lalu dimasukkan di tablet atau
  dibuka lewat `tablet_url` (`/tablet/?code=...` atau `?pair=...`).
- Sesi yang sedang berjalan tetap dapat diakhiri walau lisensi sedang tidak mengizinkan
  sesi baru (`can_start_session = false`); tombol mulai sesi dan perpanjangan mengikuti
  `can_start_session`/`can_extend_session` dari server.
- Saat realtime tidak aktif (WS kosong, auth gagal, atau backend tidak tersedia), UI
  menampilkan badge "Mode polling" dan menyegarkan data secara berkala, sehingga alur
  utama tetap dapat diuji tanpa Reverb.
