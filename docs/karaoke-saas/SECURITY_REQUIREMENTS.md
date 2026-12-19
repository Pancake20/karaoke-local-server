# Security Requirements

1. **Transport Security:**
   - Komunikasi Local Server ↔ Central Cloud wajib menggunakan **HTTPS (TLS 1.2+)** dan **Site API Token** unik per site.
2. **Cryptographic Licensing:**
   - Tanda tangan digital asimetris (**Ed25519/RSA**). Modifikasi manual pada database lokal akan gagal lolos verifikasi signature.
3. **Authentication & Authorization:**
   - Password user (Superadmin, Site Owner, Cashier) di-hash menggunakan **bcrypt/argon2**.
   - Akses Webapp Admin/Kasir menggunakan token sesi/JWT dengan RBAC ketat (Owner vs Cashier).
   - Akses Room Client & Tablet menggunakan `device_token` hasil *pairing code* yang terikat pada `room_id` tertentu.
4. **Kiosk Lockdown:**
   - Mini PC menjalankan Chromium dalam mode `--kiosk` tanpa akses desktop, address bar, atau shortcut keluar bagi pelanggan.
5. **Audit Trail:**
   - Setiap aksi kritis (buka/akhiri sesi, ubah tarif, transaksi, pairing perangkat, suspend/reactivate) dicatat di `audit_logs` / `local_audit_logs`.
