# Subscription & License Specification

## 1. Status Lisensi
1. `trial`: Masa uji coba aktif.
2. `active`: Langganan aktif dan terbayar.
3. `grace_period`: Masa tenggang setelah tanggal berakhirnya langganan.
4. `expired`: Masa berlaku & grace period habis.
5. `suspended`: Dinonaktifkan manual oleh Superadmin atau otomatis karena offline > 7 hari.
6. `cancelled`: Langganan dibatalkan permanen.

## 2. Verifikasi Kriptografis (Asimetris Ed25519)
- **Private Key:** Hanya disimpan di Central Cloud Server (tidak pernah dikirim ke site).
- **Public Key:** Ditanam (*embedded*) di Local Karaoke Server.
- **License Payload:** Berisi `site_code`, `max_rooms`, `status`, `issued_at`, `expires_at`, dan `offline_grace_days` (7 hari), ditandatangani dengan Private Key.
- Local Server memverifikasi *signature* setiap kali membuka sesi baru, bukan sekadar membaca flag boolean di database.

## 3. Aturan Offline Policy (5–7 Hari)
- **Hari 0–4 Offline:** Operasional berjalan normal.
- **Hari 5–6 Offline:** Sistem menampilkan **banner warning** di Site Admin/Cashier Webapp agar segera menghubungkan internet untuk sinkronisasi lisensi.
- **Hari ke-7 Offline:** Local Server otomatis masuk status `suspended` (offline limit exceeded).
  - Admin/Kasir **tidak dapat membuka sesi baru** atau memperpanjang sesi.
  - Sesi yang **sedang berjalan** dibiarkan selesai (*graceful finish*) hingga timer habis.
  - Halaman informasi lisensi & status tetap dapat diakses.
