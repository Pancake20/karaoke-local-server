# Acceptance Criteria (MVP)

## 1. Central Cloud & Licensing
- [ ] Superadmin dapat membuat Tenant, Site, Paket Langganan, dan menandai Invoice sebagai `paid`.
- [ ] Lisensi yang diterbitkan memiliki signature kriptografis valid dan diverifikasi menggunakan Public Key di Local Server.
- [ ] Jika Local Server offline 5 hari, muncul warning di Kasir; di hari ke-7, pembukaan sesi baru diblokir (`suspended`), sementara sesi berjalan selesai secara aman.

## 2. Site Admin / Cashier Webapp
- [ ] Login dibedakan antara **Owner/Manager** dan **Cashier/Operator** sesuai matriks hak akses.
- [ ] Kasir dapat membuka sesi (bayar di muka per jam utuh, tarif flat per jam), memperpanjang sesi (bayar di muka blok jam berikutnya), mengakhiri sesi, mencatat pembayaran manual, dan **mencetak struk**.
- [ ] Kasir dapat mengunci dan membuka kontrol Tablet pelanggan secara real-time.
- [ ] **Prepaid per jam — mulai sesi:** sesi 60 menit pada ruangan Rp150.000/jam mencatat transaksi Rp150.000 dan mengembalikan struk bernomor `INV-YYYYMMDD-NNNN`; nominal dihitung server (`rate_per_hour × billing_minutes / 60`), bukan dari input klien.
- [ ] **Prepaid per jam — keluar lebih awal:** sesi 60 menit yang diakhiri di menit ke-27 langsung berakhir **tanpa refund** dan **tanpa transaksi baru**.
- [ ] **Prepaid per jam — perpanjangan:** perpanjangan +60 menit menghasilkan transaksi baru (nominal per jam penuh) dan struk baru; satu sesi dapat memiliki lebih dari satu transaksi; total durasi kumulatif maksimal 720 menit.
- [ ] **Prepaid per jam — timeout otomatis:** saat sesi habis waktu (auto-end), sesi berakhir otomatis paling lambat pada request perangkat/room berikutnya setelah `scheduled_end_at` (scheduler tetap backstop) **tanpa tagihan/transaksi tambahan**; tablet langsung terkunci (kontrol nonaktif; request pencarian, antrean, dan playback ditolak, sedangkan `GET /room/state` tetap mengembalikan `session: null`), dan sesi postpaid menghitung `total_amount` pada `scheduled_end_at` tanpa transaksi baru.
- [ ] **Prepaid per jam — validasi durasi:** durasi mulai 60–720 menit dan perpanjangan 60–360 menit, wajib kelipatan 60 menit; durasi bukan kelipatan 60 (mis. 90 menit) ditolak `422`.

## 3. Room Client (Electron) & Customer Tablet
- [ ] Mini PC menjalankan berkas `karaoke-room-<versi>.AppImage` (Linux) atau `karaoke-room-<versi>-portable.exe` (Windows x64 portable) dan otomatis masuk mode kiosk fullscreen Electron tanpa akses desktop.
- [ ] Repo publik `Pancake20/karaoke-local-server` berlisensi MIT ("Copyright (c) 2026 Pancake20"), berisi `master` dengan **1 commit root** (snapshot tanpa riwayat repo private), dan tidak memuat `.env` (selain `*.example`), `vendor/`, `node_modules/`, `dist/`, `release/`, kunci/token, atau folder `cloud/`; repo private `Pancake20/karaoke` tetap private.
- [ ] Push tag `v*` (versi awal `v0.1.0`) menjalankan workflow GitHub Actions `.github/workflows/release.yml` (Node 22, matrix Ubuntu + Windows, `npm ci`, typecheck, test, build, electron-builder tanpa signing/`--publish never`) dan membuat GitHub Release berisi aset `karaoke-room-<versi>.AppImage`, `karaoke-room-<versi>-portable.exe`, serta Source code (zip) otomatis GitHub.
- [ ] Windows tidak menghasilkan installer NSIS — hanya portable x64 `karaoke-room-<versi>-portable.exe`; Linux tetap `karaoke-room-<versi>.AppImage`. Tanpa code signing; Windows SmartScreen dapat menampilkan "Unknown publisher" dan langkah melewatinya terdokumentasi di `docs/karaoke-saas/SITE_INSTALL.md`.
- [ ] `docs/karaoke-saas/SITE_INSTALL.md` menjelaskan clone repo publik (`https://github.com/Pancake20/karaoke-local-server.git`) dan unduhan Room Client dari `https://github.com/Pancake20/karaoke-local-server/releases` (bukan repo private atau berkas terpisah).
- [ ] Pairing Code berhasil mengikat Mini PC (Room Client Electron) dan Tablet ke ruangan yang tepat.
- [ ] Pelanggan dapat mencari lagu dari satu kolom pencarian di top bar Tablet (katalog cache "Tersimpan" tampil lebih dulu, hasil YouTube "Hasil dari YouTube" menyusul tanpa duplikat `video_id`; tanpa input URL YouTube), menambah/menghapus antrean, dan mengontrol playback/volume secara real-time di TV.
- [ ] Pencarian katalog memakai debounce 300 md + `AbortController` dan tidak memanggil YouTube per ketikan; YouTube hanya dipanggil saat submit eksplisit atau otomatis ketika katalog kosong dengan sesi aktif dan kata kunci valid; error YouTube tampil inline tanpa menyembunyikan katalog; mengosongkan kata kunci mereset hasil YouTube.
- [ ] Sidebar Tablet hanya memuat tab Katalog dan Sesi; `TimerNotch` berada di tengah top bar, tetap terlihat saat konten di-scroll, detailnya overlay dan dapat ditutup, warning/kedaluwarsa sesi tampil sebagai banner di bawah top bar; layout tidak overflow/terpotong pada 1024×600, 1280×800, 1440×900, dan portrait 768×1024.
- [ ] Room Client memutar video dari MP4 lokal yang disajikan Local Server lewat `stream_url` bertanda tangan (mendukung `Range`/206), bukan halaman watch YouTube; bila sumber gagal, pesan error jelas tampil tanpa fallback halaman watch atau loop retry.
- [ ] Video H.264 sampai 720p + audio AAC dimux tanpa transcode dan artefak dihapus saat expiry; URL bertanda tangan provider tidak dicatat di log.
- [ ] Muncul **warning** di TV & Tablet sebelum waktu sesi berakhir (misal 5 menit terakhir).
- [ ] Jika Mini PC/aplikasi Electron di-restart di tengah sesi, Room Client otomatis memulihkan timer dan antrean lagu (memakai `device.json` + `GET /api/local/room/state`).

## 4. Kunci Port, Bind IP LAN & Firewall (Local Server)
- [ ] `deploy/local/docker-compose.yml` mempublish port web hanya ke `"${SITE_BIND_IP:-127.0.0.1}:${SITE_PORT:-8080}:80"`: dengan `SITE_BIND_IP` LAN publish hanya `IP_LAN:PORT` (tidak ada `0.0.0.0`/`[::]`), dan tanpa installer default `127.0.0.1`; service DB/Redis/Reverb/sidecar tidak mempublish port host.
- [ ] `install.sh` mendeteksi IP LAN host + CIDR subnet dari interface default (`ip -4 route show default`, `ip -4 -o addr`), memvalidasi IPv4/CIDR, menulis `SITE_BIND_IP` & `SITE_LAN_CIDR` ke `deploy/local/.env`, dan menerima override `--bind-ip`/`--lan-cidr` dan/atau env; `0.0.0.0` dan CIDR tidak valid ditolak. Menjalankan ulang `install.sh` setelah IP host berubah memperbarui bind + firewall ke IP baru.
- [ ] `deploy/local/firewall.sh` auto-deteksi `ufw` dan/atau `firewalld` aktif (mendukung keduanya): allow TCP `SITE_PORT` hanya dari `SITE_LAN_CIDR` dengan penanda yang dibersihkan/dibangun ulang saat port/CIDR berubah, idempotent (2x run tidak menduplikasi rule), tanpa mengaktifkan/mematikan firewall paksa, tanpa mem-flush iptables, tanpa mengubah rule lain, dan tanpa menyentuh SSH.
- [ ] Lapisan `DOCKER-USER` terpasang: chain `KARAOKE-SITE` di-jump dari `DOCKER-USER`, allow `-s SITE_LAN_CIDR` untuk original dst port `SITE_PORT` (`conntrack --ctorigdstport`, `--ctdir ORIGINAL`) dan DROP sumber lain untuk port itu, dibangun ulang tiap run (ganti port/CIDR membersihkan rule lama). Tanpa ufw/firewalld aktif tetap dipasang + peringatan; bila chain `DOCKER-USER` tidak ada, ada peringatan jelas.
- [ ] Sudo: root menjalankan langsung; non-root memakai `sudo` saat perlu (prompt interaktif boleh); `--non-interactive` tanpa sudo NOPASSWD tidak menggantung — melewati firewall dengan peringatan + mencetak perintah manual; `--no-firewall` melewati total.
- [ ] Health check `install.sh` mengikuti `SITE_BIND_IP` (curl ke IP LAN bila bind LAN), ringkasan menampilkan URL akses LAN (`http://<IP-LAN>:<PORT>/cashier`, `/tablet/`, `/pair`) dan status bind + firewall; `docs/karaoke-saas/SITE_INSTALL.md` mendokumentasikan alur, override, rerun saat IP berubah, dan troubleshooting.
- [ ] Stack dev root `docker-compose.yml` mempublish semua port host (5432, 6379, 8081, 8082, 8080, 8083) ke `127.0.0.1` saja; dokumentasi dev menyesuaikan.
