# Instalasi Local Server Satu Perintah

Panduan memasang **Local Server** Karaoke KiosK di komputer site hanya dengan Docker
Compose. Stack ini local-only (tanpa Cloud/Superadmin), menyajikan webapp Tablet dan
Kasir dari port yang sama dengan API/WebSocket, lalu terhubung keluar (HTTPS) ke Cloud
milik pemilik untuk lisensi dan sinkronisasi.

## 1. Prasyarat

- **Host site:** Linux (disarankan Ubuntu/Debian atau Arch/CachyOS), Docker Engine +
  plugin `docker compose` v2.20+, minimal 4 core / 8 GB RAM, ruang disk cukup (cache
  video default 100 GB). Detail requirement host (wajib vs opsional), perintah pasang
  per distro, dan cara menjalankan `install.sh` dari fish ada di subbagian di bawah.
- **Internet di host:** dibutuhkan saat build/pull image (Docker Hub, npm registry,
  Packagist, unduhan yt-dlp) dan saat runtime untuk `license:refresh`, `cloud:sync`,
  serta YouTube. Tidak perlu port masuk (inbound) dari internet.
- **Port host:** satu port web untuk site (default `8080`). Semua API `/api/...`,
  WebSocket `/app/...`, `/tablet/`, dan `/cashier/` lewat port ini. Port hanya
  di-bind ke **IP LAN host** (`SITE_BIND_IP`, default aman `127.0.0.1` bila Compose
  dijalankan tanpa installer) dan dibatasi firewall ke subnet LAN (`SITE_LAN_CIDR`);
  lihat §3a.
- **Akses jaringan:** hanya perangkat di LAN/Wi-Fi yang sama dengan server (router
  yang sama) yang dapat mengakses `http://<ip-server>:<port>/cashier`,
  `http://<ip-server>:<port>/tablet/`, `http://<ip-server>:<port>/pair`, dan WebSocket
  `/app/...` di port yang sama (default `8080`). PostgreSQL, Redis, Reverb, dan sidecar
  YouTube tetap internal container (tidak ada port host).
- **Repo GitHub publik:** repo `Pancake20/karaoke-local-server` bersifat publik (lisensi
  MIT), sehingga host site dapat langsung `git clone` tanpa collaborator, deploy key,
  atau SSH. Bila host tidak dapat mengakses GitHub, salin arsip **Source code (zip)**
  dari halaman Release repo tersebut.
- **Room Client:** diunduh dari GitHub Releases repo publik
  `https://github.com/Pancake20/karaoke-local-server/releases`. Aset siap pakai:
  `karaoke-room-<versi>.AppImage` untuk Linux dan `karaoke-room-<versi>-portable.exe`
  untuk Windows x64 (portable, tanpa installer). Tidak ada code signing: Windows
  SmartScreen dapat menampilkan peringatan "Unknown publisher".

### Requirement host: wajib vs opsional

| Alat / paket | Wajib? | Fungsi di installer | Verifikasi |
| --- | --- | --- | --- |
| Docker Engine (`docker`) | Wajib | Menjalankan daemon + CLI untuk seluruh stack `deploy/local/docker-compose.yml` | `docker --version` |
| Plugin `docker compose` v2.20+ | Wajib | `docker compose up -d --build`, cek health, exec/migrasi; `install.sh` menolak versi < v2.20 | `docker compose version` |
| Akses daemon Docker | Wajib | `install.sh` menjalankan `docker info`; akun harus bisa mengakses daemon tanpa sudo (mis. anggota grup `docker`) atau installer dijalankan sebagai root | `docker info >/dev/null && echo OK`; `id -nG` (atau `groups`) memuat `docker` |
| `ip` (paket `iproute2`) | Wajib (kecuali di-override manual) | Auto-deteksi `SITE_BIND_IP` dan `SITE_LAN_CIDR` dari interface/route default; bisa di-override lewat `--bind-ip`/`--lan-cidr` atau env `SITE_BIND_IP`/`SITE_LAN_CIDR` | `ip -4 route show default` |
| `bash` 4+ | Wajib | `install.sh` dan `firewall.sh` ber-shebang `#!/usr/bin/env bash` serta memakai `declare -A`, array, `[[ ]]` | `bash --version` |
| Utilitas standar (`coreutils`, `base64`, `od`, `tr`, `sed`, `grep`) | Wajib (umumnya sudah ada) | Membuat secret acak, menulis `.env` (izin `600`), parsing health/migrasi | `base64 --version && od --version && tr --version` |
| `curl` (host) | Opsional (disarankan) | Health check HTTP host ke `/api/local/health`; bila tidak ada, fallback ke `curl` di dalam container `local-app` | `curl --version` |
| `sudo` | Opsional (wajib bila non-root dan ingin firewall otomatis) | Menjalankan `firewall.sh` (ufw/firewalld/`DOCKER-USER`); pada `--non-interactive` tanpa sudo NOPASSWD firewall dilewati dengan peringatan + perintah manual; `--no-firewall` melewati seluruh langkah firewall | `sudo --version` |
| `iptables` | Opsional (disarankan; umumnya ikut terpasang bersama Docker) | Memasang chain `KARAOKE-SITE` di `DOCKER-USER` (allow `SITE_LAN_CIDR` ke port situs, DROP sumber lain); tanpa ini port tidak terlindungi lapisan `DOCKER-USER` | `iptables --version`; `sudo iptables -L DOCKER-USER -n` |
| `ufw` dan/atau `firewalld` | Opsional | Dikonfigurasi hanya bila terpasang dan aktif; firewall tidak diaktifkan/dimatikan paksa, aturan SSH tidak disentuh | `sudo ufw status`; `firewall-cmd --state` |
| `git` | Wajib bila clone dari GitHub | `git clone` repo dan update versi | `git --version` |
| `unzip` / `tar` | Opsional | Mengekstrak arsip Source code (zip/tar) dari halaman Release bila tidak memakai git | `unzip -v`; `tar --version` |

**Tidak perlu di host:** PHP, Composer, Node.js/npm, PostgreSQL, Redis, nginx, Reverb,
maupun queue worker — semuanya berjalan di dalam container yang di-build/dijalankan
`install.sh`. Host hanya butuh Docker + Compose dan utilitas Linux standar di atas
(rangkaian lengkap pengecekan):

```bash
docker --version
docker compose version      # harus v2.20 atau lebih baru
docker info >/dev/null && echo "daemon OK tanpa sudo"
id -nG                      # atau: groups — harus memuat docker
ip -4 route show default
curl --version
bash --version
```

### Pasang dependensi di Ubuntu/Debian

Ubuntu 22.04 (jammy) dan 24.04 (noble) menyediakan Docker Engine (`docker.io`) dan
Compose v2 (`docker-compose-v2`) di repo distro (universe); versi paket
`docker-compose-v2` di `jammy-updates` (2.40.3) dan `noble` (2.24.6) sudah ≥ v2.20.
Paket `docker-buildx` menyediakan builder BuildKit untuk `docker compose build`.
Debian 13 (trixie) menyediakan `docker.io`, `docker-compose` v2 (2.26.1, memasang
plugin `/usr/libexec/docker/cli-plugins/docker-compose`), dan `docker-buildx`; sedangkan
Debian 12 (bookworm) masih Compose v1 (1.29.2) sehingga gunakan repo resmi Docker.

```bash
# Ubuntu 22.04/24.04
sudo apt update
sudo apt install -y docker.io docker-compose-v2 docker-buildx \
  iproute2 curl sudo iptables ca-certificates git unzip
sudo systemctl enable --now docker
sudo usermod -aG docker "$USER"
```

```bash
# Debian 13 (trixie)
sudo apt update
sudo apt install -y docker.io docker-compose docker-buildx \
  iproute2 curl sudo iptables ca-certificates git unzip
sudo systemctl enable --now docker
sudo usermod -aG docker "$USER"
```

Keluar lalu login ulang (sesi desktop/SSH) agar keanggotaan grup `docker` berlaku; untuk
sementara di terminal saat ini bisa juga `newgrp docker`. Setelah itu verifikasi dengan
blok perintah pada subbagian sebelumnya (`docker compose version` harus ≥ v2.20,
`docker info` tanpa sudo harus berhasil, `id -nG` memuat `docker`).

**Bila paket distro lebih lama/tidak tersedia** (mis. Debian 12 bookworm, atau ingin
Docker CE resmi terbaru), gunakan repo resmi Docker. Hapus dulu paket distro yang
bentrok, lalu pasang `docker-ce`, `docker-ce-cli`, `containerd.io`,
`docker-buildx-plugin`, dan `docker-compose-plugin`:

```bash
sudo apt remove $(dpkg --get-selections docker.io docker-compose docker-compose-v2 \
  docker-doc docker-buildx podman-docker containerd runc | cut -f1)

sudo apt update
sudo apt install -y ca-certificates curl
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/debian/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc

sudo tee /etc/apt/sources.list.d/docker.sources <<EOF
Types: deb
URIs: https://download.docker.com/linux/debian
Suites: $(. /etc/os-release && echo "$VERSION_CODENAME")
Components: stable
Architectures: $(dpkg --print-architecture)
Signed-By: /etc/apt/keyrings/docker.asc
EOF

sudo apt update
sudo apt install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin \
  docker-compose-plugin iproute2 curl sudo iptables ca-certificates git unzip
sudo systemctl enable --now docker
sudo usermod -aG docker "$USER"
```

Untuk Ubuntu, ganti `https://download.docker.com/linux/debian` menjadi
`https://download.docker.com/linux/ubuntu` dan `$VERSION_CODENAME` menjadi
`${UBUNTU_CODENAME:-$VERSION_CODENAME}`. Rujukan resmi:
[Ubuntu](https://docs.docker.com/engine/install/ubuntu/) ·
[Debian](https://docs.docker.com/engine/install/debian/) ·
[Post-install Linux](https://docs.docker.com/engine/install/linux-postinstall/).

Catatan firewall: `ufw`/`firewalld` opsional (`sudo apt install -y ufw` atau
`firewalld` hanya bila ingin dikonfigurasi installer); `firewall.sh` hanya mengatur
firewall yang terpasang dan aktif, dan selalu mencoba memasang lapisan `DOCKER-USER`
lewat `iptables`. Bila bukan root dan ingin aturan firewall otomatis, `sudo` harus
tersedia (interaktif boleh meminta password; `--non-interactive` tanpa sudo NOPASSWD
melewati firewall dengan peringatan + perintah manual; `--no-firewall` melewati semua;
lihat §3a).

### Pasang dependensi di Arch/CachyOS

CachyOS berbasis Arch dan memakai `pacman` dengan repo Arch `core`/`extra` tetap aktif,
jadi perintah berikut berlaku untuk Arch Linux maupun CachyOS. Paket tersedia di repo
resmi: `docker`, `docker-compose` (memasang plugin
`/usr/lib/docker/cli-plugins/docker-compose`), `docker-buildx`, `git`, `unzip`, `ufw`,
dan `firewalld` di `extra`; `iproute2`, `curl`, `sudo`, `iptables`, `bash`, `coreutils`,
dan `tar` di `core`.

```bash
sudo pacman -Syu
sudo pacman -S --needed docker docker-compose docker-buildx \
  iproute2 curl sudo iptables ca-certificates git unzip
sudo systemctl enable --now docker.service
sudo usermod -aG docker "$USER"
```

Keluar lalu login ulang (atau `newgrp docker`) agar grup `docker` berlaku; bila perlu
`sudo systemctl restart docker.service`. Grup `docker` dibuat oleh paket `docker`; bila
belum ada, jalankan `sudo groupadd docker` sebelum `usermod`. Verifikasi dengan blok
perintah pada subbagian "Requirement host" (`docker compose version` harus ≥ v2.20,
`docker info` tanpa sudo harus berhasil).

Catatan: di Arch/CachyOS paket `docker` bergantung pada `nftables` (bukan `iptables`),
jadi `iptables` perlu dipasang eksplisit seperti di atas agar lapisan `DOCKER-USER`
dapat dipasang. `ufw`/`firewalld` opsional (`sudo pacman -S --needed ufw firewalld`),
hanya dikonfigurasi bila terpasang dan aktif.

### Menjalankan `install.sh` di fish

`deploy/local/install.sh` adalah skrip bash (`#!/usr/bin/env bash`, executable bila
repo di-clone dengan git). Fish tidak menafsirkan isinya: kernel menjalankan bash lewat
shebang, jadi di fish cukup panggil langsung (langkah clone/cp/cd sama), atau eksplisit
lewat `bash deploy/local/install.sh`. Jangan memakai `sh deploy/local/install.sh`:
di Ubuntu/Debian `sh` adalah `dash` yang tidak mendukung fitur bash di skrip
(`declare -A`, array, `[[ ]]`).

```fish
git clone https://github.com/Pancake20/karaoke-local-server.git karaoke-site
cd karaoke-site

cp deploy/local/.env.site.example deploy/local/.env
# isi 5 nilai wajib di deploy/local/.env (SITE_HOST, CLOUD_API_URL, SITE_CODE,
# SITE_API_TOKEN, LICENSE_PUBLIC_KEY)

./deploy/local/install.sh
# atau eksplisit:
bash deploy/local/install.sh
```

Bila bit executable hilang (mis. setelah ekstrak Source code zip), jalankan
`chmod +x deploy/local/install.sh deploy/local/firewall.sh` atau pakai
`bash deploy/local/install.sh`.

Mode non-interaktif di fish: fish **tidak** mendukung penulisan `VAR=nilai perintah`.
Gunakan `env` atau `set -gx`:

```fish
env SITE_HOST=192.168.1.10 \
    CLOUD_API_URL=https://cloud.example.id \
    SITE_CODE=karaoke-harmoni \
    SITE_API_TOKEN=sk_site_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx \
    LICENSE_PUBLIC_KEY='<kunci-publik-base64-atau-hex>' \
    OWNER_EMAIL=owner@example.id \
    OWNER_PASSWORD='ganti-dengan-password-kuat' \
    ./deploy/local/install.sh --non-interactive
```

```fish
set -gx SITE_HOST 192.168.1.10
set -gx CLOUD_API_URL https://cloud.example.id
set -gx SITE_CODE karaoke-harmoni
set -gx SITE_API_TOKEN sk_site_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
set -gx LICENSE_PUBLIC_KEY '<kunci-publik-base64-atau-hex>'
set -gx OWNER_EMAIL owner@example.id
set -gx OWNER_PASSWORD 'ganti-dengan-password-kuat'
./deploy/local/install.sh --non-interactive
```

`sudo` di dalam skrip (dipanggil untuk `firewall.sh`) tetap berjalan normal dari fish:
pada terminal interaktif `sudo` meminta password seperti biasa. Pada `--non-interactive`
tanpa sudo NOPASSWD, langkah firewall dilewati dengan peringatan dan perintah manual
yang dicetak (§3a dan §8).

## 2. Nilai yang Disiapkan dari Cloud (Superadmin)

| Nilai | Keterangan |
| --- | --- |
| `SITE_HOST` | IP LAN atau domain host site, mis. `192.168.1.10` atau `karaoke.example.id`. Boleh disertai `:port` atau skema; `install.sh` menormalkannya. |
| `CLOUD_API_URL` | Base URL Cloud pemilik, mis. `https://cloud.example.id` (tanpa `/api/cloud`; akhiran `/api/cloud` tetap diterima dan dipangkas). |
| `SITE_CODE` | Kode unik site dari Superadmin (huruf kecil/angka/`-`/`_`, 3–64 karakter). |
| `SITE_API_TOKEN` | Token site dari Superadmin (biasanya diawali `sk_site_`). |
| `LICENSE_PUBLIC_KEY` | Kunci publik lisensi Ed25519 Cloud (base64 32 byte atau hex 64 karakter), boleh berupa path berkas. |

Nilai rahasia lain (`LOCAL_APP_KEY`, password database, Reverb app id/key/secret)
dibuat otomatis oleh skrip dan disimpan di `deploy/local/.env` (izin `600`).

`SITE_SCHEME` (default `http`) hanya memengaruhi URL publik di ringkasan dan alamat
WebSocket saat build (`ws`/`wss`); nginx di compose tetap melayani **HTTP polos** dan
tidak mengakhiri TLS. Karena itu `SITE_SCHEME=https` hanya dipakai bila site dipasang
di belakang reverse proxy TLS (mis. Caddy/Nginx di host) yang mendengarkan di port 443
dan meneruskan ke port situs (`SITE_PORT`, default 8080), termasuk header WebSocket
(`Upgrade`/`Connection`) untuk `/app/`. Ringkasan URL dibentuk dari `SITE_SCHEME` +
`SITE_HOST` + `SITE_PORT` (selalu menyertakan port); bila proxy TLS mendengarkan di 443
dan meneruskan ke port situs internal, akses publik memakai URL proxy tanpa port internal
(mis. `https://karaoke.example.id`).

## 3. Instalasi Satu Perintah

```bash
git clone https://github.com/Pancake20/karaoke-local-server.git karaoke-site
cd karaoke-site

cp deploy/local/.env.site.example deploy/local/.env
# isi 5 nilai wajib di deploy/local/.env (SITE_HOST, CLOUD_API_URL, SITE_CODE,
# SITE_API_TOKEN, LICENSE_PUBLIC_KEY)

./deploy/local/install.sh
```

Pertanyaan yang muncul bila nilai belum diisi:

- nilai wajib di atas (bila masih kosong di `.env` atau belum diset lewat lingkungan/flag);
- email, nama, dan password owner pertama (password minimal 8 karakter; kosongkan untuk
  dibuat otomatis dan ditampilkan sekali di akhir).

Di balik layar skrip akan: memeriksa Docker/Compose, memvalidasi nilai, membuat secret
acak, menulis `deploy/local/.env` dengan izin `600`, build image (PHP local, web statis
Tablet/Kasir, sidecar YouTube), menjalankan semua service, menunggu health, menjalankan
migrasi, membuat owner pertama lewat `php artisan local:create-owner`, lalu mencoba
`license:refresh`.

### Mode non-interaktif

Isi `.env` lebih dulu lalu jalankan `./deploy/local/install.sh --non-interactive`, atau
berikan nilai lewat variabel lingkungan/flag:

```bash
SITE_HOST=192.168.1.10 \
CLOUD_API_URL=https://cloud.example.id \
SITE_CODE=karaoke-harmoni \
SITE_API_TOKEN=sk_site_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx \
LICENSE_PUBLIC_KEY='<kunci-publik-base64-atau-hex>' \
OWNER_EMAIL=owner@example.id \
OWNER_PASSWORD='ganti-dengan-password-kuat' \
./deploy/local/install.sh --non-interactive
```

Flag yang tersedia: `--site-host`, `--site-port`, `--site-scheme`, `--bind-ip`,
`--lan-cidr`, `--cloud-api-url`, `--site-code`, `--site-token`, `--license-public-key`,
`--owner-name`, `--owner-email`, `--owner-password`, `--non-interactive`,
`--skip-cloud-check`, `--no-firewall`, `--help`.

Tanpa `OWNER_EMAIL`/`OWNER_PASSWORD`, owner dibuat dengan email
`owner@<site_code>.local` (tanda `_` diganti `-`) dan password acak yang dicetak sekali
di ringkasan akhir. Saat instalasi ulang, bila owner sudah ada dan kredensial owner
tidak diberikan, pembuatan owner dilewati; berikan `--owner-email` + `--owner-password`
(nama opsional) untuk mengganti password owner.

### 3a. Kunci Port: Bind IP LAN + Firewall Otomatis

`install.sh` otomatis:

1. **Mendeteksi IP LAN dan CIDR subnet** dari interface default host
   (`ip -4 route show default`, `ip -4 -o addr`), lalu memvalidasi IPv4/CIDR dan
   menyimpannya di `deploy/local/.env` sebagai:
   - `SITE_BIND_IP` — IP LAN host yang menjadi bind publish port (mis. `192.168.1.10`);
   - `SITE_LAN_CIDR` — CIDR subnet LAN (mis. `192.168.1.0/24`, dinormalkan ke alamat
     network).
   Override lewat flag `--bind-ip <ipv4>` / `--lan-cidr <ipv4/cidr>` atau variabel
   lingkungan `SITE_BIND_IP` / `SITE_LAN_CIDR` (precedence: flag > env > deteksi
   otomatis). `0.0.0.0` ditolak. **Bila IP host berubah** (DHCP mendapat alamat baru
   atau pindah jaringan), jalankan ulang `./deploy/local/install.sh` agar
   `SITE_BIND_IP`, `SITE_LAN_CIDR`, publish Compose, dan aturan firewall mengikuti IP
   baru.
2. **Bind port di Compose:** `deploy/local/docker-compose.yml` mempublish
   `"${SITE_BIND_IP:-127.0.0.1}:${SITE_PORT:-8080}:80"`, jadi tanpa installer pun
   tidak pernah listen ke `0.0.0.0`/`[::]`. Health check installer memakai alamat bind
   (`http://<SITE_BIND_IP>:<SITE_PORT>/api/local/health`).
3. **Firewall host + lapisan Docker:** installer memanggil
   `deploy/local/firewall.sh` yang mendeteksi `ufw` dan/atau `firewalld` yang aktif
   (bila keduanya aktif, keduanya diatur; firewall tidak pernah diaktifkan/dimatikan
   paksa dan aturan SSH tidak disentuh):
   - **ufw:** `ufw allow in on <iface> from <SITE_LAN_CIDR> to any port <SITE_PORT> proto tcp comment 'karaoke-site'`;
   - **firewalld:** rich rule `source address="<SITE_LAN_CIDR>" port port="<SITE_PORT>" protocol="tcp" accept` di runtime + permanent;
   - **DOCKER-USER (wajib):** port yang dipublish Docker melewati filter INPUT
     ufw/firewalld (Docker DNAT/FORWARD sendiri), sehingga dipasang chain khusus
     `KARAOKE-SITE` yang di-jump dari `DOCKER-USER`: paket TCP baru dengan original
     destination port `SITE_PORT` (`conntrack --ctorigdstport`, `--ctdir ORIGINAL`)
     dari `SITE_LAN_CIDR` di-allow, sumber lain di-DROP, lalu `RETURN` untuk paket
     lain. Chain dibangun ulang idempotent tiap run sehingga ganti port/CIDR
     membersihkan aturan lama; aturan lain tidak diubah dan iptables tidak di-flush.
   Bila tidak ada ufw/firewalld yang aktif, lapisan `DOCKER-USER` tetap dipasang dan
   installer memberi peringatan (tidak mengaktifkan firewall diam-diam). Bila chain
   `DOCKER-USER` tidak tersedia, installer memberi peringatan jelas.
4. **Sudo:** dijalankan sebagai root → langsung; non-root → memakai `sudo` saat perlu
   (prompt password interaktif boleh). Pada `--non-interactive` tanpa sudo NOPASSWD,
   langkah firewall dilewati tanpa menggantung, dengan peringatan dan perintah manual
   yang dicetak (jalankan `sudo ./deploy/local/firewall.sh --port <port> --bind-ip <ip> --lan-cidr <cidr>`).
   Opsi `--no-firewall` melewati seluruh langkah firewall.
5. **Ringkasan akhir** menampilkan URL akses LAN (`http://<IP-LAN>:<SITE_PORT>/cashier`,
   `/tablet/`, `/pair`) beserta status bind (`SITE_BIND_IP:SITE_PORT`) dan firewall.

## 4. Akses Tablet, Kasir, dan Owner

Setelah instalasi selesai, ringkasan skrip menampilkan URL akses LAN dari IP server
(`SITE_BIND_IP`; ganti port sesuai `SITE_PORT` dan `http`/`https` sesuai `SITE_SCHEME`;
lihat catatan TLS di §2):

- **Tablet:** `http://<ip-server>:<port>/tablet/`
- **Kasir/Owner:** `http://<ip-server>:<port>/cashier/`
- **Health:** `http://<ip-server>:<port>/api/local/health`
- **Pairing link tablet:** `http://<ip-server>:<port>/pair?code=<6-digit>` (dialihkan ke
  `/tablet/?code=<6-digit>`)

Semua URL di atas hanya dapat diakses dari perangkat di subnet LAN `SITE_LAN_CIDR`
(alamat IP LAN server ditampilkan di ringkasan; `SITE_HOST` boleh berupa domain bila
site dipasang di belakang reverse proxy TLS). WebSocket `/app/...` memakai host dan
port yang sama.

Superadmin tidak disajikan di site (hanya ada di Cloud). Login Kasir memakai email dan
password owner yang dicetak skrip. Pegawai kasir lain dapat ditambahkan dari menu
Pengguna di Kasir.

## 5. Pairing Room Client (AppImage / Windows portable) dan Tablet

1. Di Kasir buka menu **Perangkat** (Perangkat & Pairing), pilih ruangan, klik
   **Kode Pairing** untuk membuat kode 6 digit (sekali pakai, default berlaku 10 menit;
   dapat diatur lewat `PAIRING_CODE_TTL_MINUTES`).
2. Untuk tablet: buka `http://<SITE_HOST>:<port>/tablet/` di browser tablet, masukkan
   kode 6 digit (atau buka link pairing `/pair?code=...`).
3. Untuk Room Client: unduh aset dari
   `https://github.com/Pancake20/karaoke-local-server/releases` sesuai platform Mini PC:
   - **Linux:** salin `karaoke-room-<versi>.AppImage`, `chmod +x
     karaoke-room-<versi>.AppImage`, lalu jalankan.
   - **Windows x64:** salin `karaoke-room-<versi>-portable.exe` lalu jalankan langsung
     (portable, tanpa installer). Karena tidak ada code signing, SmartScreen dapat
     menampilkan "Windows protected your PC" / "Unknown publisher"; pilih **More info**
     lalu **Run anyway**.

   Masukkan kode pairing dari Kasir pada layar pairing Room Client. Token perangkat
   disimpan di folder `userData` Electron.
4. Cabut pasangan perangkat dari Kasir bila Mini PC/tablet diganti.

## 6. Operasional dan Update Versi

Jalankan dari root repo; Compose otomatis membaca `deploy/local/.env`.

```bash
# status / log
docker compose -f deploy/local/docker-compose.yml ps
docker compose -f deploy/local/docker-compose.yml logs -f local-app local-nginx

# update versi (setelah git pull atau mengganti salinan Source code zip dari Release)
./deploy/local/install.sh

# stop tanpa menghapus data (volume tetap; jangan tambahkan -v kecuali ingin reset total)
docker compose -f deploy/local/docker-compose.yml down
```

`install.sh` mempertahankan secret di `deploy/local/.env` dan melewati pembuatan owner
bila owner sudah ada, sehingga aman dijalankan ulang untuk update. Data PostgreSQL,
Redis, dan cache video tersimpan di volume Docker dan tidak hilang saat `down` biasa.
Bila `SITE_HOST`/`SITE_PORT`/`REVERB_APP_KEY` berubah, jalankan ulang `install.sh` agar
webapp statis di-build ulang dengan URL/key WebSocket yang sesuai.

## 7. Cek Koneksi Cloud dan Lisensi

Scheduler di container `local-scheduler` otomatis menjalankan `license:refresh` tiap
jam dan `cloud:sync` tiap 5 menit. Cek manual:

```bash
docker compose -f deploy/local/docker-compose.yml exec local-app php artisan license:refresh
docker compose -f deploy/local/docker-compose.yml exec local-app php artisan cloud:sync
curl -s http://<SITE_HOST>:<port>/api/local/health
```

Respons health memuat `status`, `database`, `cache`, `license_status`,
`license_can_start_session`, dan `version`. Lisensi juga bisa dilihat di menu lisensi
Kasir (owner dapat menekan refresh). Tanpa internet, lisensi memakai masa tenggang
offline (peringatan hari ke-5, suspend mulai hari ke-7 sejak verifikasi terakhir).

## 8. Troubleshooting Dasar

- **Port sudah dipakai:** set `SITE_PORT=8081` (atau port bebas lain) di
  `deploy/local/.env`, lalu jalankan ulang `./deploy/local/install.sh` (aturan firewall
  port lama otomatis dibersihkan).
- **Perangkat LAN tidak bisa membuka `http://<ip-server>:<port>/...`:** pastikan
  perangkat berada di subnet `SITE_LAN_CIDR` dan cek status bind + firewall di
  ringkasan instalasi (`ss -ltn | grep :<port>` harus menunjukkan IP LAN server, bukan
  `0.0.0.0`/`[::]`; periksa `sudo ufw status numbered` atau
  `sudo firewall-cmd --list-rich-rules` dan `sudo iptables -L KARAOKE-SITE -n -v`;
  status firewall juga dicetak di ringkasan). Bila perangkat memakai VLAN/subnet lain,
  set `--lan-cidr`/`SITE_LAN_CIDR` sesuai subnet tersebut (atau jangan buka ke subnet
  yang tidak dipercaya).
- **IP LAN host berubah (DHCP/pindah jaringan):** jalankan ulang
  `./deploy/local/install.sh`; installer mendeteksi ulang IP LAN + CIDR, memperbarui
  `SITE_BIND_IP`/`SITE_LAN_CIDR` di `deploy/local/.env`, mempublish ulang Compose, dan
  membersihkan aturan firewall lama sebelum memasang yang baru. Bila deteksi otomatis
  salah, berikan `--bind-ip` dan `--lan-cidr` eksplisit.
- **Firewall dilewati saat `--non-interactive` (tanpa sudo NOPASSWD):** jalankan
  perintah manual yang dicetak installer (mis.
  `sudo ./deploy/local/firewall.sh --port 8080 --bind-ip <ip> --lan-cidr <cidr>`), atau
  jalankan ulang `./deploy/local/install.sh` secara interaktif agar `sudo` dapat
  meminta password. Untuk sengaja melewati firewall, gunakan `--no-firewall`.
- **`iptables` tidak tersedia / chain `DOCKER-USER` tidak ada:** pasang paket
  `iptables` (di distro modern memakai backend nft) dan pastikan Docker mengelola
  iptables. Installer mencetak peringatan dan port situs tidak terlindungi lapisan
  `DOCKER-USER` sampai aturan berhasil dipasang (jalankan ulang `install.sh` atau
  `firewall.sh` setelah `iptables`/Docker tersedia).
- **Rule firewalld lama tidak hilang:** rule firewalld yang dipasang installer dicatat
  di `/var/lib/karaoke-site/firewalld-rules` agar dapat dibersihkan otomatis saat port
  atau CIDR berubah. Bila file itu terhapus, hapus manual rich rule lama
  (`sudo firewall-cmd --permanent --remove-rich-rule='...'` lalu
  `sudo firewall-cmd --remove-rich-rule='...'`) sebelum menjalankan ulang installer.
- **Build gagal / pull image gagal:** pastikan host dapat mengakses Docker Hub, npm
  registry, Packagist, dan unduhan yt-dlp; ulangi `./deploy/local/install.sh`.
- **`cloud:sync` / `license:refresh` gagal (401/403/422/timeout):** periksa
  `CLOUD_API_URL` (base URL tanpa `/api/cloud`), `SITE_CODE`, `SITE_API_TOKEN`, dan
  `LICENSE_PUBLIC_KEY`; pastikan Cloud dapat dijangkau dari host (`curl -I <CLOUD_API_URL>`).
- **WebSocket realtime tidak tersambung:** pastikan URL di browser memakai
  `SITE_HOST`/`SITE_PORT` yang sama dengan `.env` (bukan `localhost` dari perangkat
  lain), lalu jalankan ulang `./deploy/local/install.sh` agar webapp di-build dengan
  `VITE_LOCAL_WS_URL` dan `VITE_REVERB_APP_KEY` yang benar. Cek log `local-reverb` dan
  pastikan `/app/` diteruskan nginx ke `local-reverb:8080`.
- **Health gagal / database belum siap:** lihat
  `docker compose -f deploy/local/docker-compose.yml logs postgres local-app`; tunggu
  health menjadi `healthy`.
- **Lupa password owner:** jalankan
  `docker compose -f deploy/local/docker-compose.yml exec local-app php artisan local:create-owner --email=<email-owner> --password='<password-baru>'`.
- **Disk cache video penuh:** cache dibatasi default 100 GB dan dipangkas otomatis oleh
  scheduler; hapus manual bila perlu lewat
  `docker compose -f deploy/local/docker-compose.yml exec local-app php artisan youtube:cache:prune`.
- **SmartScreen memblokir Room Client Windows:** aset `.exe` portable tidak ditandatangani
  (tanpa code signing), sehingga Windows dapat menampilkan "Unknown publisher"; buka
  **More info** lalu **Run anyway** setelah memastikan berkas diunduh dari GitHub
  Releases resmi `Pancake20/karaoke-local-server`.
