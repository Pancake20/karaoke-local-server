# Karaoke KiosK — Local Server, Webapp & Room Client

Repo publik (lisensi MIT) untuk **Local Server** karaoke on-premise di satu site,
webapp **Tablet** dan **Kasir**, serta **Room Client** Electron. Stack produksi site
berjalan local-first dengan Docker Compose (`deploy/local/`), menyajikan Tablet dan
Kasir dari satu port yang sama dengan API/WebSocket, lalu terhubung keluar ke Cloud
milik pemilik untuk lisensi dan sinkronisasi. Central Cloud/Superadmin tidak termasuk
repo ini.

## Isi repo

| Folder | Isi |
| --- | --- |
| `local-server/` | Laravel Local Server — API lokal, auth/RBAC, rooms, pairing, sesi, antrean + playback, Reverb, transaksi + struk, branding, verifikasi lisensi offline, heartbeat/sync ke Cloud. |
| `frontend/` | npm workspaces webapp browser: `apps/tablet` (`/tablet/`) dan `apps/cashier` (`/cashier/`) + `packages/shared`, `packages/api-client`, `packages/ui`. |
| `deploy/local/` | Stack produksi local-only: `docker-compose.yml`, `install.sh` satu perintah, `firewall.sh` (ufw/firewalld + `DOCKER-USER`), `nginx.conf`, `web.Dockerfile`, `.env.site.example`. |
| `electron/` | Room Client Electron standalone — pairing, kiosk fullscreen, pemutar video lokal, auto-recovery; target rilis Linux `.AppImage` dan Windows x64 portable `.exe`. |
| `youtube-sidecar/` | Sidecar internal pencarian YouTube (Node + `youtubei.js` pinned) untuk service Compose `youtube-search`, dengan anggaran upstream global + antrean adil per perangkat. |
| `infra/docker/` | Dockerfile yang dipakai Compose lokal: `php/local.Dockerfile` dan `youtube-sidecar/Dockerfile`. |
| `docs/karaoke-saas/` | PRD, MVP scope, acceptance criteria, panduan instalasi site, arsitektur, dan kontrak API. |

## Prasyarat Site

- **Host site:** Linux (disarankan Ubuntu/Debian atau Arch/CachyOS), minimal 4 core /
  8 GB RAM, ruang disk cukup (cache video default 100 GB). Tidak perlu port masuk
  (inbound) dari internet.
- **Alat yang harus dipasang sebelum `install.sh`:** Docker Engine + plugin
  `docker compose` v2.20+ (daemon aktif; akun bisa `docker info` tanpa sudo, mis.
  anggota grup `docker`), `iproute2` (`ip`), `bash` 4+, `git`, `curl` (opsional),
  `sudo` + `iptables` untuk aturan firewall (`ufw`/`firewalld` opsional — dipakai bila
  terpasang & aktif), serta `unzip`/`tar` bila memakai Source code zip. PHP, Node,
  Composer, dan database tidak perlu di host karena seluruh stack berjalan di container.
  Perintah pemasangan per distro dan verifikasinya ada di
  [`docs/karaoke-saas/SITE_INSTALL.md` §1 Prasyarat](docs/karaoke-saas/SITE_INSTALL.md#1-prasyarat).
- **Nilai dari Superadmin Cloud:** `SITE_HOST`, `CLOUD_API_URL`, `SITE_CODE`,
  `SITE_API_TOKEN`, `LICENSE_PUBLIC_KEY`.
- **Room Client:** diunduh dari halaman [Releases](https://github.com/Pancake20/karaoke-local-server/releases).

## Clone & Instalasi Satu Perintah

```bash
git clone https://github.com/Pancake20/karaoke-local-server.git karaoke-site
cd karaoke-site

cp deploy/local/.env.site.example deploy/local/.env
# isi 5 nilai wajib di deploy/local/.env

./deploy/local/install.sh
```

Terminal **fish**: langkah clone/cp/cd sama, dan `./deploy/local/install.sh` tetap bisa
dipanggil langsung dari fish (skrip bash dengan shebang, file executable) atau
`bash deploy/local/install.sh`. Untuk mode non-interaktif, fish tidak mendukung
`VAR=nilai perintah` — gunakan `env VAR=nilai ... ./deploy/local/install.sh
--non-interactive` atau `set -gx VAR nilai`; contoh lengkapnya ada di
[`docs/karaoke-saas/SITE_INSTALL.md` §1](docs/karaoke-saas/SITE_INSTALL.md#1-prasyarat).

Skrip memeriksa Docker/Compose, mendeteksi **IP LAN host + CIDR subnet** dari
interface default, membuat secret acak di `deploy/local/.env` (izin `600`), build
image (PHP local, web statis Tablet/Kasir, sidecar YouTube), menjalankan semua
service, menunggu health, migrasi, membuat owner pertama, lalu mencoba
`license:refresh`. Port web hanya di-bind ke IP LAN host (`SITE_BIND_IP`) dan
dibatasi firewall (ufw/firewalld + chain `DOCKER-USER` `KARAOKE-SITE`) hanya untuk
subnet LAN (`SITE_LAN_CIDR`); database, Redis, Reverb, dan sidecar tetap internal.
Setelah selesai, buka dari perangkat yang berada di LAN/Wi-Fi yang sama:

- **Tablet:** `http://<ip-server>:<port>/tablet/`
- **Kasir/Owner:** `http://<ip-server>:<port>/cashier/`
- **Health:** `http://<ip-server>:<port>/api/local/health`
- **Pairing:** `http://<ip-server>:<port>/pair?code=<6-digit>`

Override IP/CIDR lewat `--bind-ip`/`--lan-cidr` (atau env `SITE_BIND_IP`/
`SITE_LAN_CIDR`); lewati firewall dengan `--no-firewall`. Bila IP host berubah,
jalankan ulang `./deploy/local/install.sh` agar bind + aturan firewall mengikuti IP
baru.

Panduan lengkap (mode non-interaktif/flag, TLS di belakang reverse proxy, update versi,
pairing, dan troubleshooting):
[`docs/karaoke-saas/SITE_INSTALL.md`](docs/karaoke-saas/SITE_INSTALL.md).

## Room Client — Windows & Linux

Unduh aset siap pakai dari
[GitHub Releases `Pancake20/karaoke-local-server`](https://github.com/Pancake20/karaoke-local-server/releases):

- **Windows x64 (portable, tanpa installer):** `karaoke-room-<versi>-portable.exe` —
  salin lalu jalankan langsung. Tanpa code signing, sehingga Windows SmartScreen dapat
  menampilkan "Unknown publisher"; pilih **More info** → **Run anyway**.
- **Linux:** `karaoke-room-<versi>.AppImage` — `chmod +x karaoke-room-<versi>.AppImage`
  lalu jalankan.
- **Source code (zip)** tersedia otomatis di bagian Assets setiap GitHub Release.

Di Kasir buka **Perangkat** → pilih ruangan → **Kode Pairing**, lalu masukkan kode 6
digit pada layar pairing Room Client. Detail: §5 `docs/karaoke-saas/SITE_INSTALL.md`.

## Build dari Source (Opsional)

```bash
# Room Client (Node 22)
cd electron && npm ci && npm test && npm run build
npm run dist:linux   # → release/karaoke-room-0.1.0.AppImage
npm run dist:win     # → release/karaoke-room-0.1.0-portable.exe (jalankan di Windows)

# Webapp browser
cd frontend && npm ci && npm run build

# Sidecar pencarian YouTube
cd youtube-sidecar && npm ci
```

Rilis Room Client dibuat otomatis oleh
[`.github/workflows/release.yml`](.github/workflows/release.yml) saat tag `v*`
di-push: matrix Ubuntu + Windows, Node 22, typecheck, test, build, lalu GitHub Release
dengan aset `.AppImage`, `.exe` portable, dan Source code (zip).

## Lisensi

[MIT](LICENSE) — Copyright (c) 2026 Pancake20.
