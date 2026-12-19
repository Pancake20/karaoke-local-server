# API Specification (Ringkasan Kontrak Utama)

## 1. Central Cloud API (`/api/cloud/...`)
- `POST /api/cloud/sites/{site_code}/heartbeat`: Menerima status kesehatan Local Server, jumlah ruangan aktif, dan ringkasan harian; mengembalikan status lisensi terbaru.
- `GET /api/cloud/sites/{site_code}/license`: Mengunduh signed license payload terbaru.
- `POST /api/cloud/telemetry/sync`: Mengirim batch telemetry & audit log dari Local Server.
- **Superadmin Endpoints:** CRUD Tenants, Sites, Plans, Invoices (mark as paid), dan Manual Suspend/Reactivate Site.

## 2. Local Karaoke Server API (`/api/local/...`)
- **Auth & Users:** `POST /api/local/login`, `POST /api/local/logout`, CRUD Kasir (Owner only).
- **Device Pairing:**
  - `POST /api/local/rooms/{id}/pairing-code`: Generate pairing code sementara (Owner/Cashier).
  - `POST /api/local/devices/pair`: Tukar `pairing_code` dengan `device_token`.
- **Room & Session Operations:**
  - `POST /api/local/sessions/start`: Buka sesi (validasi lisensi lokal aktif/warning; tolak jika suspended/expired).
  - `POST /api/local/sessions/{id}/extend`: Perpanjang durasi sesi.
  - `POST /api/local/sessions/{id}/end`: Akhiri sesi & catat transaksi pembayaran + generate data struk.
  - `POST /api/local/rooms/{id}/toggle-lock`: Kunci/buka kontrol Tablet.
- **Queue & Playback (Room Client & Tablet):**
  - `GET /api/local/room/state`: Ambil state sesi, sisa waktu, dan antrean (untuk auto-recovery).
  - `POST /api/local/room/queue`: Tambah URL YouTube ke antrean.
  - `DELETE /api/local/room/queue/{item_id}`: Hapus lagu dari antrean.
  - `POST /api/local/room/playback`: Kirim perintah (`play`, `pause`, `skip`, `volume`) yang di-broadcast via Laravel Reverb.
- **Waitress Call (Tablet & Portal Kasir/Owner):**
  - `POST /api/local/room/waitress-calls`: Device token tipe `tablet` (bukan `room_client`) dengan sesi aktif dan tablet tidak terkunci memanggil waitress; idempoten 200 bila panggilan `pending` sudah ada (`already_pending: true`), 201 untuk panggilan baru; satu `pending` per ruangan.
  - `GET /api/local/waitress-calls?status=pending|resolved|all`: Owner/Kasir melihat daftar panggilan (default `pending`).
  - `POST /api/local/waitress-calls/{id}/resolve`: Owner/Kasir menandai panggilan selesai (`resolved_by_staff`); sudah resolved → `409 operation_rejected`; broadcast `waitress.call` di channel privat `site.waitress`; auto-resolve `session_ended` saat sesi berakhir/kedaluwarsa.
