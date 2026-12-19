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

6. **Network Exposure & Port Policy (Local Server):**
   - Local Server tidak boleh listen ke semua interface; hanya TCP `SITE_PORT` yang dipublish, terikat ke IP LAN host (`SITE_BIND_IP`). Tanpa installer, Compose memakai default `127.0.0.1`; saat installer mem-bind ke IP LAN, port tidak listen di loopback (hanya `IP_LAN:PORT`). Database, Redis, Reverb, dan sidecar tetap internal container tanpa port host.
   - Hanya perangkat di subnet LAN yang sama (`SITE_LAN_CIDR`) yang boleh mengakses HTTP/API/WebSocket port situs. Firewall host (ufw/firewalld) mengizinkan TCP `SITE_PORT` hanya dari `SITE_LAN_CIDR`; karena port Docker melewati INPUT firewall host, wajib ada lapisan `DOCKER-USER` (chain `KARAOKE-SITE`) yang meng-allow sumber LAN untuk original destination port `SITE_PORT` dan men-DROP sumber lain untuk port itu.
   - Aturan firewall dikelola idempotent (penanda `karaoke-site`, chain dibangun ulang tiap run), tidak mengubah rule lain, tidak mem-flush iptables, tidak mengaktifkan/mematikan firewall secara paksa, dan tidak menyentuh akses SSH.
   - Bind IP dan CIDR LAN ditulis di `deploy/local/.env`; override hanya lewat flag/env. Jika IP host berubah, `install.sh` dijalankan ulang agar bind + firewall mengikuti IP baru.
   - Stack dev root (`docker-compose.yml`) hanya mempublish port ke `127.0.0.1` agar tidak terbuka ke LAN.
