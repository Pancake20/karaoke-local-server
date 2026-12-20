# MVP Scope & Roadmap

> **Aturan Perubahan:** Setiap tambahan fitur atau perubahan besar wajib mengubah PRD lebih dulu, baru dijalankan.

## 1. Batasan MVP (Phase 1)
Fokus MVP adalah memastikan operasional 1 site (target awal 6 ruangan, mendukung konfigurasi jumlah ruangan sesuai paket) berjalan stabil, aman secara lisensi, dan siap digunakan secara komersial.

### Termasuk dalam MVP:
- **Central Cloud:**
  - Superadmin login & dashboard monitoring (webapp browser nol-instal).
  - Manajemen Tenant & Site (1 Tenant = 1 Site).
  - Manajemen Paket Langganan (flat per site + batas maksimal ruangan).
  - Manajemen Penagihan Manual/Invoice & Aktivasi/Suspend Site.
  - Penerbitan & verifikasi Lisensi Kriptografis (Ed25519/RSA).
  - Penerimaan Telemetry & Audit Log minimalis dari Local Server.
- **Local Karaoke Server:**
  - Manajemen Ruangan (CRUD, tipe ruangan, tarif flat per jam yang dibayar di muka per jam utuh).
  - Device Pairing (Pairing Code / Token untuk Mini PC & Tablet).
  - Manajemen Sesi (Buka, Perpanjang, Akhiri dengan pembayaran di muka per jam utuh / kelipatan 60 menit, Warning 5 menit sebelum habis, Auto-recovery, auto-end tanpa tagihan tambahan; kedaluwarsa ditegakkan saat request perangkat/room dengan scheduler sebagai backstop, dan setelah auto-end tablet terkunci serta request pencarian/antrean/playback ditolak).
  - Pencarian kata kunci YouTube melalui sidecar internal `youtube-search` (Node + `youtubei.js` pinned, service Compose dengan healthcheck) dan input URL YouTube biasa, dengan jalur cadangan provider YouTube Data API v3 resmi lewat konfigurasi, serta antrean & kontrol playback real-time via WebSocket (Laravel Reverb).
  - Kustomisasi Branding Site (`SiteBranding`).
  - Pencatatan Pembayaran Manual per transaksi (Cash, QRIS Statis, Transfer, EDC) — satu sesi dapat memiliki banyak transaksi (pembukaan + perpanjangan) — + **Cetak Struk** per pembayaran (browser print / thermal layout).
  - Validasi Lisensi Offline (Warning hari ke-5, Suspend hari ke-7).
- **Client Apps:**
  - Room Client: Aplikasi **Electron** dengan adblocker & kiosk lockdown (menggantikan desain awal Chromium Kiosk, keputusan owner 2026-12-15) + pemutaran sumber video lokal (`stream_url` bertanda tangan dari Local Server yang menyajikan MP4 hasil mux sidecar YouTube.js + ffmpeg) di elemen `<video>` pada halaman pemutar lokal Electron (bukan halaman watch/iframe/embed, keputusan owner 2026-12-18) + Auto-recovery.
    - **Artefak rilis (keputusan owner 2026-12-15 — Distribusi Room Client; diperluas 2026-12-19 — Rilis Publik):** per platform **satu berkas** saja — Linux `karaoke-room-<versi>.AppImage` (pola `^karaoke-room-[0-9.]+\.AppImage$`) dan Windows x64 portable `karaoke-room-<versi>-portable.exe` (pola `^karaoke-room-[0-9.]+-portable\.exe$`, tanpa installer NSIS) — nama berkas **tanpa spasi**, dipublikasikan lewat GitHub Releases repo publik `Pancake20/karaoke-local-server` saat tag `v*`, **paling banyak satu skrip pendukung** (hanya bila perlu), dan alur per room = **"salin satu file lalu jalankan"**.
    - **Bukan bagian dari artefak rilis:** folder `linux-unpacked/`, paket `.deb`, tarball, atau folder ter-ekstrak. Artefak tersebut hanya sisa build internal dan tidak ikut dikirim; tidak boleh ada langkah instalasi yang mengandalkannya.
    - Tidak berubah: **Tablet, Kasir, dan Superadmin tetap webapp browser nol-instal** (bukan AppImage).
  - Customer Tablet Webapp (webapp browser nol-instal): Katalog lagu cache site dan pencarian kata kunci YouTube dalam satu kolom pencarian di top bar (tanpa input URL YouTube), timer notch di tengah top bar, antrean, kontrol playback/volume.
  - Site Admin / Cashier Webapp (webapp browser nol-instal): 2 Role (Site Owner/Manager & Cashier/Operator) + halaman Branding.
- **Landing Page Promosi (brand Void, 2026-12-17):**
  - Halaman promosi publik satu halaman berbahasa Indonesia untuk pemilik/pengelola venue karaoke (ruang karaoke keluarga, kafe, ruang privat, tempat karaoke).
  - Tanpa login. Pilihan paket mengambil data paket yang diinput Superadmin lewat endpoint Cloud publik read-only `GET /api/cloud/plans/public` (tanpa token): kartu menampilkan nama, harga bulanan Rupiah, batas ruangan, dan fitur dari data, dengan tombol "Pesan" ke anchor `#kontak`. State loading, kosong, dan gagal muat ditangani jujur; tidak ada paket/harga karangan.
  - Konten lain hanya memuat fitur yang ada di PRD/MVP. Tidak memuat testimoni, logo pelanggan, angka statistik, atau fitur karangan (pendaftaran mandiri, payment gateway otomatis, aplikasi native, WhatsApp).
  - Brand produk/SaaS dan seluruh teks tampilan kini Void (keputusan owner 2026-12-20); identifier teknis (nama package/appId, container, repo) dan nama Room Client tetap tidak diubah. CTA berupa anchor halaman; blok kontak resmi ditampilkan sebagai placeholder bila alamat kontak belum tersedia. Base URL API lewat env Vite `VITE_CLOUD_API_URL`; dev/preview memakai proxy `/api` ke Cloud `:8081`.
  - Detail keputusan: PRD §4 "Brand Produk, SaaS & Landing Page (2026-12-17; diperbarui 2026-12-18; diperbarui 2026-12-20)".

### Tidak termasuk dalam MVP (Room Client):
- Pengiriman Room Client dalam bentuk folder `linux-unpacked/`, `.deb`, tarball, atau folder ter-ekstrak.
- Lebih dari satu skrip instalasi/update untuk Room Client.
- Instalasi Room Client yang membutuhkan `npm`, Electron terpasang di mesin room, atau variabel environment wajib yang harus diisi manual saat instalasi.
- Menjamin iklan YouTube hilang; adblock Electron hanya memblokir aturan terkurasi yang cocok.
- Memutar video yang mensyaratkan login, verifikasi usia, atau ketersediaan region tertentu.

---

## 2. Di Luar MVP (Phase 2 / Pengembangan Berikutnya)
- Multi-site per Tenant dalam satu akun dashboard.
- Integrasi Payment Gateway otomatis (Midtrans/Xendit/Stripe) untuk SaaS maupun Kasir.
- Full Mirroring sinkronisasi seluruh detail transaksi & riwayat lagu ke Central Cloud (Opsi B).
- Katalog lagu lintas site/cloud (atau integrasi resmi YouTube Data API v3 berkuota); katalog lagu cache lokal per site sudah termasuk MVP.
- Pricing dinamis (*happy hour*, *open-bill* per menit, F&B / POS minimarket terintegrasi, promo member).
- Auto-update OTA terjadwal untuk Local Server.

---

## 3. Acceptance Criteria Distribusi Room Client (MVP)
Aturan sumber: PRD §4 "Distribusi Room Client (2026-12-15)". Semua butir dapat diuji secara mekanis pada hasil build rilis.
- [ ] **(a)** Build rilis Room Client menghasilkan artefak kirim per platform: Linux `karaoke-room-<versi>.AppImage` dan Windows x64 `karaoke-room-<versi>-portable.exe` (portable, tanpa installer); artefak kirim tidak memuat `linux-unpacked/`, `win-unpacked/`, `.deb`, tarball, atau folder ter-ekstrak.
- [ ] **(b)** Nama berkas artefak kirim cocok pola `^karaoke-room-[0-9.]+\.AppImage$` (Linux) dan `^karaoke-room-[0-9.]+-portable\.exe$` (Windows x64) — huruf kecil, tanpa spasi, tanpa sufiks tambahan.
- [ ] **(c)** Di room baru, menjalankan berkas `.AppImage` (Linux) atau `.exe` portable (Windows x64) tersebut (ditambah paling banyak satu skrip) cukup untuk sampai ke **layar pairing**: tanpa `npm`, tanpa Electron terpasang di mesin room, dan tanpa variabel environment wajib.
- [ ] **(d)** Tidak ada langkah instalasi/update Room Client yang membutuhkan `linux-unpacked/`, `win-unpacked/`, `.deb`, atau installer NSIS.
- [ ] **(e)** Prosedur instalasi/update per room maksimal: salin satu berkas `.AppImage` / `.exe` portable → jalankan (opsional: satu skrip pendukung), dan prosedur ini tertulis ≤ 3 langkah.

---

## 4. Acceptance Criteria Pemutaran Room Client (MVP)
Aturan sumber: PRD §4 "Pemutaran Room Client Electron (2026-12-17)" (digantikan), "Stabilitas Pemutaran & Overlay Ringkas Room Client (2026-12-18)", "Perbaikan Error Iklan, Kiosk Fullscreen, dan Latensi Pause Room Client (2026-12-18)", "Diagnostik Pemutar & Heartbeat Jujur Room Client (2026-12-18)", dan "Sumber Playback Lokal Room Client (2026-12-18)". Semua butir dapat diuji pada kode dan hasil build.
- [ ] **(a)** Room Client memutar video lewat elemen `<video>` pada halaman pemutar lokal dengan `stream_url` bertanda tangan dari `GET /api/local/room/playback/source/{videoId}` yang di-resolve terhadap origin API; Room Client tidak memuat `https://www.youtube.com/watch`, iframe, maupun embed.
- [ ] **(b)** Perintah tablet (play, pause, seek, volume, skip/next, stop, load) diteruskan main process ke elemen `<video>`; main process tetap pemilik koneksi WebSocket/local server dan state antrean.
- [ ] **(c)** Halaman pemutar lokal tidak memiliki akses Node/`ipcRenderer`; navigasi dibatasi ke halaman pemutar lokal; media hanya dimuat dari URL bertanda tangan Local Server; jendela baru, navigasi eksternal, download, devtools produksi, dan context menu diblokir.
- [ ] **(d)** Bila sumber gagal (resolve/mux/timeout/URL kedaluwarsa/`503 stream_unavailable`), Room Client menampilkan pesan error yang jelas, tidak berpindah ke halaman watch, tidak memuat ulang, dan tidak mengulang otomatis; resolve baru hanya saat video berganti. Video yang selesai (ENDED) memicu auto-next sesuai antrean server.
- [ ] **(e)** UI Room Client lokal tetap menampilkan pairing, overlay antrean/timer/warning sesi, branding, dan modal di atas view pemutar, serta artefak rilis tetap satu berkas per platform (`karaoke-room-<versi>.AppImage` / `karaoke-room-<versi>-portable.exe`).
- [ ] **(f)** Bila antrean kosong atau skip/next tidak menemukan item berikutnya, Room Client menghentikan dan mengosongkan video lalu kembali ke tampilan idle tanpa menyisakan video terakhir ter-pause.
- [ ] **(g)** Saat video error, pesan error tampil stabil dan pemutar tidak memuat ulang atau mengulang play otomatis sampai video berubah; perintah next/antrean tetap berfungsi.
- [ ] **(h)** Room Client mengirim heartbeat posisi playback secara default, dan Tablet menampilkan posisi pemutaran live saat status `playing` (tidak macet di `00:00`).
- [ ] **(i)** Video yang sedang diputar tidak pernah mundur akibat posisi server basi atau echo heartbeat; perintah seek eksplisit dari tablet tetap dijalankan.
- [ ] **(j)** Overlay Room Client ringkas: timer pill notch di tengah atas selalu tampil selama sesi aktif (termasuk saat pemutaran idle), tanpa gradasi vignette, teks overlay bergaris tepi tipis, dan elemen overlay lain diperkecil.
- [ ] **(k)** Error pemutar lokal yang hanya sesaat (mis. `stalled`/`waiting` saat buffer) tidak langsung dilaporkan sebagai error lagu; error media dilaporkan setelah bertahan melewati jendela tenggang, dan setelah terkonfirmasi pemutar tidak memuat ulang atau mengulang play otomatis sampai video berubah. Error sementara tidak memblokir perintah load/seek yang tertunda.
- [ ] **(l)** Kiosk fullscreen stabil: jendela dibuat dalam mode kiosk saja; `leave-full-screen` hanya memulihkan state yang benar-benar menyimpang dan dibatasi cooldown, sehingga tidak ada pemanggilan `setKiosk`/`setFullScreen` berulang atau loop animasi fullscreen saat video pertama mulai.
- [ ] **(m)** Pause dari tablet sampai ke Room Client tanpa menunggu queue worker: event `room.state` di-broadcast seketika; service Compose queue/scheduler/reverb memakai `restart: unless-stopped`; heartbeat basi tidak menimpa status perintah play/pause/skip dalam 15 detik; snapshot poll yang lebih tua dari snapshot terakhir (`playback.updated_at`) ditolak.
- [ ] **(n)** Saat error pemutar terkonfirmasi, heartbeat melaporkan status `paused` dengan posisi terakhir yang diketahui (bukan `playing` hasil ekstrapolasi/echo server), sehingga Tablet/TV tidak menampilkan "Memutar" palsu dan posisi tidak melewati durasi; Room Client menulis log diagnostik harian `<userData>/logs/player-YYYYMMDD.log` berisi snapshot/error mentah (`debug_error`)/perintah + sumber/heartbeat + sumber/jumlah blokir adblock; tidak ada reload otomatis setelah error terkonfirmasi.
- [ ] **(o)** `GET /api/local/room/playback/source/{videoId}` memvalidasi `videoId` 11 karakter `[A-Za-z0-9_-]`, memakai sidecar YouTube.js (klien `IOS`, fallback `ANDROID_VR`), memilih satu video H.264 sampai 720p dan audio AAC terbaik; format muxed diproksikan, format adaptive dimux Local Server; `expires_at` berasal dari provider; error 4xx/502 mengembalikan JSON konsisten; URL bertanda tangan provider tidak pernah dicatat di log.
- [ ] **(p)** Local Server hanya mengunduh URL HTTPS `*.googlevideo.com` tanpa redirect ke berkas sementara privat berbatas (durasi 900 dtk, 96 MiB per sumber, 192 MiB output, 512 MiB direktori artefak, 45 dtk unduh, 90 dtk ffmpeg, konkurensi 1–4), memux dengan ffmpeg `-c copy -movflags +faststart` tanpa transcode, mempublikasikan artefak secara atomik di bawah hash `videoId`, dan menghapus artefak saat expiry atau berkas tidak lengkap pada permintaan berikutnya.
- [ ] **(q)** `stream_url` adalah path relatif bertanda tangan; route stream publik (di luar autentikasi perangkat) menyajikan `video/mp4` dengan `Range`/206/`Accept-Ranges`/`Content-Range`, menolak tanda tangan salah/kedaluwarsa (403) dan artefak hilang/kedaluwarsa (404) tanpa path arbitrer; kegagalan mux mengembalikan `503 stream_unavailable` dalam batas waktu request.
- [ ] **(r)** Log diagnostik pemutar mencatat event sumber: mulai resolve, hasil (muxed/adaptive, itag, mime, expiry), URL stream tanpa query tanda tangan, serta error resolve/mux/media; heartbeat tetap jujur saat sumber gagal.

## 5. Acceptance Criteria Pencarian YouTube (MVP)
Aturan sumber: PRD §4 "Pencarian YouTube (2026-12-17)". Semua butir dapat diuji pada kode, Compose, dan test.
- [ ] **(a)** Compose menjalankan service `youtube-search` (Node + `youtubei.js` pinned) dengan healthcheck dan hanya port internal (tanpa port host).
- [ ] **(b)** `GET /api/local/room/youtube/search` tetap memakai device token, bentuk respons flat `{video_id, title, channel_title, thumbnail_url, youtube_url}`, dan kode error kontrak: `503 youtube_search_unavailable` saat nonaktif/tidak terkonfigurasi, `502 youtube_search_failed` saat upstream gagal.
- [ ] **(c)** `YOUTUBE_SEARCH_PROVIDER=sidecar|dataapi` memilih provider tanpa perubahan route/respons; `YOUTUBE_DATA_API_KEY` hanya berasal dari environment dan tidak ada di repo.
- [ ] **(d)** Test memakai sidecar/provider di-mock untuk pencarian, caching, dan kegagalan.
