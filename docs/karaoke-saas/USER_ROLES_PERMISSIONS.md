# User Roles & Permissions Matrix

## 1. Central Cloud Roles
- **Superadmin (Platform Owner):**
  - Akses penuh ke seluruh Tenant, Site, Paket, Invoice/Pembayaran Manual, Penerbitan/Suspend/Reactivate Lisensi, Monitoring, dan Audit Log.

## 2. Site-Level Roles (MVP: 2 Role)
1. **Site Owner / Manager:**
   - Manajemen ruangan, tipe ruangan, dan konfigurasi tarif/paket durasi.
   - Manajemen user kasir (tambah, nonaktifkan, reset password).
   - Pairing & unpairing perangkat (Mini PC & Tablet).
   - Melihat seluruh laporan operasional & pendapatan.
   - Melihat status lisensi & riwayat sinkronisasi.
   - Semua hak akses Cashier/Operator.
2. **Cashier / Operator:**
   - Melihat status ruangan & perangkat secara real-time.
   - Membuka, memperpanjang, dan mengakhiri sesi karaoke.
   - Mengunci/membuka kontrol Tablet pelanggan.
   - Mencatat pembayaran manual & mencetak struk.
   - Melihat riwayat transaksi shift/harian.

## 3. Device / Unauthenticated Roles (Token-Based)
- **Room Client (Mini PC):** Hanya membaca state sesi & antrean ruangan miliknya, serta mengirim status playback/heartbeat ke Local Server.
- **Customer Tablet:** Hanya mengakses ruangan yang di-pair saat sesi aktif dan tidak dikunci oleh kasir (tambah/hapus antrean, kontrol playback/volume).
