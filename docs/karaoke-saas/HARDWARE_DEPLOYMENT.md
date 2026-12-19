# Hardware & Deployment Guide

## 1. Kebutuhan Perangkat per Site (Target Awal: 6 Ruangan)
- **1x Local Karaoke Server:** Mini PC / Server lokal (min. 4 Core, 8GB RAM, 128GB SSD, Ubuntu/Debian + Docker & Docker Compose).
- **1x Gigabit Network Switch + Router & Wi-Fi AP:** Memisahkan/menstabilkan trafik LAN (Local Server ↔ Mini PC) dan Wi-Fi (Tablet).
- **6x Mini PC (Room Client):** Linux (disarankan Debian) dengan dukungan AppImage/FUSE atau Windows 10/11 x64 (portable `.exe`), output HDMI ke Smart TV, terhubung via LAN (disarankan) atau Wi-Fi.
- **6x Smart TV:** Berfungsi murni sebagai layar display & audio HDMI.
- **6x Tablet Android:** Browser Chrome/Android modern, terhubung ke Wi-Fi lokal (tanpa instalasi APK).
- **1x Komputer Kasir/Admin:** Browser modern + **Printer Thermal 58mm/80mm** untuk cetak struk.

## 2. Konfigurasi Room Client (Electron + AppImage / Windows Portable)
- Room Client adalah aplikasi **Electron** (kiosk lockdown + adblocker) yang dikirim ke tiap room sebagai **satu berkas** per platform dari GitHub Releases `Pancake20/karaoke-local-server`: Linux `karaoke-room-<versi>.AppImage` (pola `^karaoke-room-[0-9.]+\.AppImage$`) atau Windows x64 `karaoke-room-<versi>-portable.exe` (portable, tanpa installer; nama tanpa spasi).
- Instalasi per room: salin berkas rilis ke Mini PC lalu jalankan — Linux: `chmod +x karaoke-room-<versi>.AppImage`; Windows x64: jalankan `.exe` portable langsung (SmartScreen dapat menampilkan "Unknown publisher" karena tanpa code signing; pilih More info → Run anyway). Tidak membutuhkan `npm`, Electron terpasang, `linux-unpacked/`, `win-unpacked/`, `.deb`, atau installer.
- Autostart (opsional) dapat memakai unit `systemd` user yang menjalankan berkas `.AppImage` tersebut; kiosk fullscreen dan pemblokiran input diatur oleh aplikasi Electron.
- Pertama kali dinyalakan, teknisi memasukkan **Pairing Code** dari dashboard Kasir pada layar pairing Electron; token perangkat disimpan di `device.json` pada folder `userData` Electron.

## 3. Strategi Deployment & Update (Opsi A — Controlled)
- Deployment site produksi memakai stack local-only `deploy/local/docker-compose.yml` dan skrip satu perintah `deploy/local/install.sh`: clone repo, isi nilai wajib (`SITE_HOST`, `CLOUD_API_URL`, `SITE_CODE`, `SITE_API_TOKEN`, `LICENSE_PUBLIC_KEY`), lalu jalankan skrip. Image web nginx menyajikan Tablet (`/tablet/`) dan Kasir (`/cashier/`) sekaligus API `/api/...` dan WebSocket `/app/` dari satu port; tidak ada service Cloud/Superadmin di site. Panduan langkah demi langkah: [`SITE_INSTALL.md`](SITE_INSTALL.md).
- **Jaringan & kunci port site:** hanya TCP `SITE_PORT` (default `8080`) yang dipublish, terikat ke IP LAN host (`SITE_BIND_IP`) dan dibatasi firewall (ufw/firewalld + chain `DOCKER-USER` `KARAOKE-SITE`) hanya untuk subnet LAN `SITE_LAN_CIDR`; perangkat (Tablet, Room Client, Kasir) harus berada di LAN/Wi-Fi yang sama dan membuka `http://<ip-server>:<port>/...` (`/cashier`, `/tablet/`, `/pair`, WebSocket `/app/...`). DB/Redis/Reverb/sidecar tetap internal container. `install.sh` mendeteksi IP LAN + CIDR otomatis dan menuliskannya ke `deploy/local/.env`; jalankan ulang `install.sh` bila IP host berubah. Detail: [`SITE_INSTALL.md`](SITE_INSTALL.md) §3a.
- Stack dev gabungan Cloud + Local tetap memakai `docker-compose.yml` di root repo (`APP_ENV=local`, seeder demo) dan tidak dipakai untuk site produksi; semua published port dev (5432, 6379, 8081, 8082, 8080, 8083) diikat ke `127.0.0.1` agar tidak terbuka ke LAN.
- Update aplikasi dilakukan secara terkontrol oleh teknisi/admin saat jam operasional tutup: `git pull` (atau ganti salinan arsip), lalu jalankan ulang `./deploy/local/install.sh` (secret `.env` dan data volume dipertahankan) atau `docker compose -f deploy/local/docker-compose.yml build && docker compose -f deploy/local/docker-compose.yml up -d` dilanjutkan migrasi.
- Update Room Client dilakukan dengan mengganti satu berkas rilis (`.AppImage` / `.exe` portable) di Mini PC lalu menjalankan ulang aplikasi.
