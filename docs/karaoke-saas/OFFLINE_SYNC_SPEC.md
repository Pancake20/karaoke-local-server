# Offline & Synchronization Specification

## 1. Prinsip Local-First
Seluruh operasional inti (buka/tutup sesi, timer, antrean lagu di LAN, pencatatan transaksi kasir, cetak struk) disimpan dan diproses di **Local Karaoke Server** tanpa bergantung pada koneksi ke Central Cloud.
*Catatan:* Pemutaran video YouTube di Room Client tetap memerlukan koneksi internet aktif di site.

## 2. Mekanisme Heartbeat & Sync (Opsi A — Minimalis)
- **Heartbeat:** Local Server mengirim `POST /api/cloud/sites/{site_code}/heartbeat` setiap **15 menit** saat online.
- **Data yang Dikirim (Minimalis):**
  - Status server & jumlah perangkat (Mini PC/Tablet) yang online.
  - Jumlah ruangan aktif & ringkasan jumlah sesi/pendapatan harian (agregat).
  - Audit log penting yang belum tersinkronisasi (`synced_to_cloud_at IS NULL`).
- **Queue & Retry:** Jika internet terputus, job sinkronisasi disimpan di Redis/PostgreSQL lokal dan otomatis dikirim ulang secara berurutan (*batching*) ketika koneksi pulih.
- **Ekspansi Masa Depan:** Struktur tabel `local_audit_logs` dan `transactions` sudah memiliki kolom `synced_to_cloud_at` untuk memudahkan migrasi ke *Full Mirroring* (Opsi B) di fase berikutnya.
