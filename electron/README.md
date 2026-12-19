# Room Client — Electron (Karaoke KiosK)

Aplikasi Electron standalone (bukan bagian npm workspace `frontend/`) untuk Mini PC
ruangan. Target rilis sesuai PRD §4: **satu berkas per platform** — Linux
`karaoke-room-<versi>.AppImage` (pola `^karaoke-room-[0-9.]+\.AppImage$`) dan Windows
x64 portable `karaoke-room-<versi>-portable.exe` (pola
`^karaoke-room-[0-9.]+-portable\.exe$`), dijalankan langsung di room tanpa instalasi
bergaya `npm`/`.deb`/installer/folder unpacked. Artefak dipublikasikan otomatis lewat
GitHub Releases repo publik `Pancake20/karaoke-local-server` saat push tag `v*`.

## Fitur

- **Pairing first-run** — layar pairing (kode 6 digit + URL Local Server, default
  `http://localhost:8080`) memanggil `POST /api/local/devices/pair` dengan
  `{ pairing_code, device_type: "room_client" }`, lalu menyimpan `device_token` +
  room/site/server ke `device.json` (mode `0600`, direktori `0700`, tulis atomik).
- **Kiosk lockdown** — `BaseWindow` fullscreen/kiosk dengan view pemutar YouTube di
  bawah dan view UI lokal transparan di atas; single instance, navigasi & jendela baru
  diblokir, devtools/context menu/shortcut produksi diblokir, `sandbox` +
  `contextIsolation` + validasi IPC, guard kiosk per `WebContents` (`main/guards.ts`).
- **Adblocker sesi player** — aturan terkurasi in-code (`main/adblock/rules.ts`)
  dipasang via `session.webRequest` (`onBeforeRequest` + `onHeadersReceived`) pada
  sesi default (view pemutar + UI); allowlist menjamin halaman watch, aset player,
  `youtubei/v1`, dan stream `googlevideo.com` tidak pernah diblokir.
- **Pemutar halaman watch YouTube top-level** — video diputar di
  `https://www.youtube.com/watch?v=<id>` (bukan IFrame API/embed), sehingga video
  yang menonaktifkan embed (error 101/150) tetap dapat diputar. State server
  (`GET /api/local/room/state` + event Reverb) tetap satu-satunya sumber kebenaran;
  `PlayerController` menurunkan perintah dari snapshot (`derivePlaybackCommands`,
  dengan penekanan echo posisi) lalu menjalankan skrip di `#movie_player`
  (`loadVideoById`/`cueVideoById`, `playVideo`, `pauseVideo`, `seekTo`, `setVolume`)
  lewat `executeJavaScript`; polling 1 detik mendeteksi ENDED (auto-next lewat aksi
  `skip` server bila antrean masih ada, atau lapor `ended`) dan memetakan
  `.ytp-error` menjadi pesan jelas. Detail: [`docs/PLAYER_ARCHITECTURE.md`](docs/PLAYER_ARCHITECTURE.md).
- **Reverb realtime** — channel privat `private-room.<room_id>` (protokol Pusher,
  auth `POST /broadcasting/auth` Bearer device token), reconnect exponential backoff,
  resync saat reconnect, dan restart realtime (refetch konfigurasi) saat ditolak `4001`.
- **Auto-recovery** — polling state 15 detik, backoff 2→30 detik saat offline,
  retry 30 detik saat token ditolak, resync periodik saat realtime aktif, reload
  otomatis saat renderer crash/blank, watchdog `unresponsive`, dan overlay status
  koneksi + pesan "menunggu sesi".
- **Overlay TV** — nama room/site, judul lagu, antrean, sisa waktu, status koneksi,
  serta warning sesi (`session.warning`).
- **Branding site di layar Room** — logo yang diunggah owner lewat menu Branding
  Local Server tampil **full-screen** di layar idle (memenuhi viewport dengan
  `object-fit: contain` di atas latar gelap tema, tanpa kartu besar) dan sebagai
  logo kecil di topbar, baik saat idle maupun sesi aktif. Pesan "Menunggu sesi
  aktif" tampil sebagai pill kecil di atas-tengah ala notch timer (tidak pernah
  bersamaan dengan timer notch sesi aktif). Nama site memakai `site_name` branding
  (mengalahkan `siteName` bawaan pairing). Tanpa logo, layar idle tetap gelap
  dengan pill menunggu yang sama dan brand-dot gradien di topbar. Main process
  mengambil byte dari endpoint publik `GET /api/local/branding/logo` memakai
  path/query dari `state.branding.logo_url`, memvalidasi Content-Type
  `image/png`/`image/jpeg`/`image/webp` dan ukuran ≤1,5 MB, lalu meneruskan data
  URL lewat `RoomSnapshot.brandingLogo`; CSP renderer tetap `img-src 'self' data:`.
  Hasil di-cache per versi `logo_url`; kegagalan fetch tidak mengganggu
  polling/realtime dan dicoba ulang setelah ≥20 detik.

## Struktur

```text
electron/
├── main/              # TypeScript main process → dist/main (CommonJS)
│   ├── adblock/       # matcher + rules + installer webRequest
│   ├── index.ts       # boot, single instance, IPC, pairing/reset, polling pemutar 1 dtk, auto-next
│   ├── window.ts      # BaseWindow kiosk + view UI transparan, layout, guard, dialog darurat
│   ├── playerView.ts  # WebContentsView halaman watch YouTube (UA, guard, reload pemulihan)
│   ├── playerController.ts # snapshot server → perintah #movie_player, ENDED, error, koreksi
│   ├── playerBridge.ts # skrip snapshot/command #movie_player + parser + pemetaan error
│   ├── playerSecurity.ts # webPreferences view pemutar
│   ├── guards.ts      # guard kiosk per WebContents (window.open, navigasi, shortcut)
│   ├── autoNext.ts    # keputusan ENDED: skip (antrean ada) vs lapor ended
│   ├── kiosk.ts       # klasifikasi shortcut produksi/pengembangan
│   ├── deviceStore.ts # device.json atomik mode 0600
│   ├── backendClient.ts  # pairing, state, playback command, broadcasting auth, realtime config, heartbeat
│   ├── realtimeClient.ts # klien protokol Pusher/Reverb (WebSocket)
│   └── roomController.ts # polling, backoff, realtime, resync, heartbeat default aktif
├── preload/           # contextBridge → dist/preload (esbuild bundle)
├── renderer/          # React + Vite (layar pairing & overlay room TV) → dist/renderer
├── shared/            # tipe, IPC, validasi, normalisasi state, diff playback, format, aturan URL/UA YouTube
├── docs/              # BACKEND_CONTRACT.md, DEVOPS_PACKAGING.md, PLAYER_ARCHITECTURE.md
├── filters/SOURCES.md # catatan kebijakan filter adblock
├── test/              # Vitest (adblock, deviceStore, client, realtime, playback, player, YouTube, guard, dst.)
├── package.json       # standalone; config electron-builder di "build"
└── tsconfig.{main,preload,renderer,test}.json
```

## Menjalankan

```bash
cd electron
npm ci
npm run dev          # build + jalankan Electron (devtools & reload diizinkan)
npm run typecheck    # tsc untuk main, preload, renderer, dan test
npm test             # vitest run
npm run build        # dist/main + dist/preload + dist/renderer
npm run dist:linux   # build + electron-builder --linux AppImage → release/karaoke-room-<versi>.AppImage
npm run dist:win     # build + electron-builder --win portable x64 → release/karaoke-room-<versi>-portable.exe
```

Catatan: bila `npm ci` melewatkan postinstall Electron, jalankan
`node node_modules/electron/install.js` sekali.

## Pairing & `device.json`

1. Kasir membuat kode pairing 6 digit untuk room yang dituju.
2. Di TV/Mini PC, isi **URL Local Server** (default `http://localhost:8080`) dan
   **kode pairing**, lalu tekan **Pasangkan Perangkat**.
3. Aplikasi menyimpan hasil pairing ke
   `$HOME/.config/Karaoke Room/device.json` (mengikuti `app.getPath('userData')`),
   mode `0600`. Berkas ini berisi `serverUrl`, `deviceToken`, `roomId`, `roomName`,
   `siteName`, `pairedAt`.

Reset pairing menghapus `device.json` dan kembali ke layar pairing, tersedia lewat:

- IPC `window.karaoke.resetDevice()` (tombol/aksi UI), dan
- shortcut darurat **Ctrl+Shift+R** (dengan dialog konfirmasi).

## Shortcut darurat (mode produksi)

| Shortcut | Aksi |
| --- | --- |
| `Ctrl+Shift+Q` | Konfirmasi lalu keluar aplikasi |
| `Ctrl+Shift+R` | Konfirmasi lalu reset pairing (hapus `device.json`) |

Semua shortcut lain (F1–F12, `Escape`, `Ctrl+W/R/Q/N/T/P/S/U/Tab`, devtools,
`Alt+←/→`, context menu) diblokir di produksi. Mode pengembangan mengizinkan
devtools & reload; hanya `Ctrl+W` yang tetap diblokir.

## Konfigurasi realtime

Kunci Reverb diambil dari, berurutan:

1. env `KARAOKE_REVERB_URL` + `KARAOKE_REVERB_KEY` (override eksplisit),
2. `GET /api/local/realtime/config` dengan Bearer device token (menerima alias
   `reverb_app_key`/`reverb_host`/`reverb_port`, `key`/`url`, dll.),
3. bila keduanya tidak tersedia, realtime dinonaktifkan dan polling tetap berjalan.

## Variabel lingkungan (QA/dev)

| Variabel | Fungsi |
| --- | --- |
| `KARAOKE_WINDOWED=1` | Jendela windowed + frame (untuk QA/screenshot) |
| `KARAOKE_USER_DATA=<dir>` | Profil `userData` terisolasi (dipasang sebelum single-instance lock) |
| `KARAOKE_RENDERER_URL=<url>` | Memuat renderer dari URL dev Vite |
| `KARAOKE_HEARTBEAT_SECONDS=<n>` | Heartbeat `POST /api/local/room/playback/state` default 10 dtk (min 10; `0` menonaktifkan) |
| `KARAOKE_REVERB_URL` / `KARAOKE_REVERB_KEY` | Override konfigurasi Reverb |

## Pemutar YouTube (halaman watch top-level)

Keputusan 2026-12-17: video diputar sebagai halaman top-level
`https://www.youtube.com/watch?v=<videoId>` pada `WebContentsView` tersendiri
(`main/playerView.ts`) di dalam `BaseWindow`, sementara view UI lokal transparan
(`renderer/`) menimpa di atasnya untuk overlay kiosk dan toast error. Kontrol dari
tablet tetap lewat WebSocket/REST Local Server: snapshot state → `PlayerController`
→ skrip `#movie_player` via `executeJavaScript`; polling 1 detik membaca state,
waktu, durasi, video, error, dan iklan. Saat `ENDED`, main process mengirim aksi
`skip` ke server bila masih ada item `queued` (auto-next milik server) atau
melaporkan status `ended`. Bila antrean kosong atau skip tidak menemukan item
berikutnya, main mengosongkan view pemutar (`about:blank`) dan kembali ke idle.
Error halaman (privat, usia/login, wilayah, batasan
pemilik, terhapus) dipetakan ke pesan Indonesia lewat event IPC `player:error`
dengan payload `PlayerErrorReport | null`; main mengirim `null` saat `errorText`
hilang, video berganti, atau controller di-reset agar toast dibersihkan. Selama
error aktif, polling tidak memuat ulang halaman atau mengulang play sampai video
berganti/error hilang. Toast
error tampil selama error video aktif (tidak bergantung pada status `playing`
server) dan memakai live region `role="alert"` yang sudah ada sejak halaman dimuat,
sehingga pembaca layar tetap mengumumkan pesan; slot toast dibatasi lebar viewport
dan teksnya di-wrap agar tetap terbaca pada ukuran layar kecil atau teks 200%.
Main juga mengirim heartbeat posisi pemutaran ke `POST /api/local/room/playback/state`
secara default tiap 10 detik (memakai posisi aktual pemutar bila cocok dengan
`current_item`, fallback ke posisi snapshot + `updated_at`), sehingga tablet dapat
menghitung posisi live selama `playing`.

View pemutar memakai `sandbox: true`, `contextIsolation: true`,
`nodeIntegration: false`, tanpa preload, user-agent Chrome tanpa penanda Electron,
serta guard navigasi ketat (hanya halaman watch/consent YouTube) dan pemblokiran
popup, webview, context menu, download, devtools produksi. Arsitektur lengkap ada
di [`docs/PLAYER_ARCHITECTURE.md`](docs/PLAYER_ARCHITECTURE.md).

## Update aplikasi (≤3 langkah)

1. Naikkan `version` di `electron/package.json`, commit, lalu push tag `v<versi>` ke
   repo publik `Pancake20/karaoke-local-server` agar workflow rilis membuat GitHub Release.
2. Atau build lokal: `cd electron && npm run dist:linux` / `npm run dist:win`.
3. Ganti berkas lama di Mini PC dengan `release/karaoke-room-<versi>.AppImage` (Linux)
   atau `release/karaoke-room-<versi>-portable.exe` (Windows x64) baru, jalankan ulang;
   `device.json` di folder `userData` Electron tetap dipakai sehingga pairing tidak perlu diulang.

## Verifikasi Acceptance Criteria (Room Client)

Dijalankan pada 2026-12-17 fase 3 (Linux x86_64, Node 26, Electron 45.8.1) dengan
stack Local Server + Reverb hidup:

| AC | Status | Bukti |
| --- | --- | --- |
| (a) Mini PC menjalankan `karaoke-room-<versi>.AppImage` dan masuk kiosk fullscreen | ✅ mekanis (fullscreen ⚠️ headless) | `release/` saat fase 3 berisi tepat 1 berkas `karaoke-room-0.1.0.AppImage` (125.845.980 byte, sha256 `f1bad463116f271a44e129f0ed8d2c9fed4cb1c19eb08b8f0b4b1803010e7e52`); headless (`--ozone-platform=headless`) → `[renderer] layar pairing siap`. Fullscreen kiosk tidak dapat diamati di host headless |
| (b) Pairing code mengikat Mini PC ke room yang tepat | ✅ live | Pairing nyata via API (`POST /api/local/devices/pair`), `device.json` ditulis sesuai `deviceStore.ts` → boot log `[device] terpasang room="Room 1" site="Karaoke Harmoni"`, `[renderer] layar room siap` |
| (c) Pelanggan menambah antrean & mengontrol playback/volume realtime di TV | ✅ live + unit | Bukti WS nyata: auth device→`private-room.<id>` 200, event `room.state` diterima setelah perubahan room; API queue/playback/volume lolos smoke; unit test normalisasi state, `derivePlaybackCommands`, protokol realtime. Pemutaran video YouTube butuh sidecar (disabled default) |
| (d) Warning sebelum sesi berakhir tampil di TV | ✅ unit + feature | `sessions:warning` (feature test) + `session.warning` → overlay `SessionWarning`; tidak menunggu 5 menit nyata di QA live |
| (e) Restart di tengah sesi memulihkan timer & antrean via `device.json` + `GET /api/local/room/state` | ✅ live + unit | Boot dengan `device.json` valid langsung ke layar room; log nginx mencatat `GET /api/local/realtime/config` 200, `GET /api/local/room/state` 200, `POST /broadcasting/auth` 200 dari proses Electron (`user-agent: node`), lalu polling 15 detik |

`GET /api/local/realtime/config` kini benar-benar ada di Local Server
(Bearer device token → `{ key }`, `503 realtime_unavailable` bila key kosong);
sebelumnya endpoint ini hanya terdokumentasi. Lihat
`docs/IMPLEMENTATION_REPORT.md` untuk hasil lengkap fase 3.

> Catatan: baris (c) di atas adalah rekaman fase 3 sebelum keputusan 2026-12-17.
> Pemutar kini halaman watch YouTube top-level; hasil verifikasi perubahannya ada
> di bawah.

### Verifikasi perubahan pemutar halaman watch (2026-12-17)

Dijalankan di worktree `room-direct-youtube` (Linux x86_64, Electron 45.8.1):

- `npm run typecheck` — exit 0.
- `npm test` — 14 berkas tes, 140 tes lulus (termasuk `youtube.test.ts`,
  `playerBridge.test.ts`, `playerController.test.ts`, `autoNext.test.ts`,
  `playerSecurity.test.ts`, serta tambahan `sendPlaybackCommand` dan allowlist
  adblock). Tes unit mencakup pemetaan skrip perintah/snapshot, urutan load/volume/
  seek tertunda, ENDED + dedupe + auto-next, deteksi rekomendasi &
  race navigasi lambat, koreksi throttle, error dedupe + event clear, batas kata
  pemetaan error usia, guard navigasi/shortcut, dan flag keamanan view.
- `npm run build` — sukses (main, preload, renderer).
- `npm run dist:linux` — exit 0; `release/` berisi tepat satu berkas
  `karaoke-room-0.1.0.AppImage` (125.858.239 byte, sha256
  `d15128c6e67213fa6b1f411166659ea084ebff7fe945110dd4f31f369eb95666`).
- Boot AppImage headless (`--no-sandbox --ozone-platform=headless`,
  `KARAOKE_USER_DATA` sementara) — log `[renderer] layar pairing siap`, adblock
  dimuat (48 aturan blokir, 18 izin); proses dihentikan timeout 10 detik (exit 124).
- Uji live pemutar (Electron 45.8.1 headless, modul `dist/main`, jaringan keluar
  ke YouTube) — halaman `watch?v=dQw4w9WgXcQ` siap dalam 1 detik (`state 1`,
  durasi 213 dtk); `pauseVideo` → state 2; `setVolume(35)` + `seekTo(30)` → waktu
  30 dtk; `playVideo` → state 1, waktu maju; `loadVideoById` ke `jNQXAC9IVRw` →
  video berganti dan berjalan (durasi 19 dtk); adblock memblokir
  `static.doubleclick.net`, `googleads.g.doubleclick.net`, `ptracking`, dan
  `api/stats/atr` tanpa mengganggu pemutaran. Hasil: PASS.
- Uji live video yang menonaktifkan embedding (`3xlegeyULX8`; oEmbed YouTube
  `401 Unauthorized`, watch page `playabilityStatus: OK`, durasi 62 dtk) —
  `watch?v=3xlegeyULX8` siap dengan `errorText` null, `playVideo` → state 1,
  `pauseVideo` → state 2, `seekTo(30)`, `playVideo` maju, dan `loadVideoById` ke
  `jNQXAC9IVRw` berhasil. Hasil: PASS (video embed-disabled tetap diputar lewat
  halaman watch top-level).
- Belum diverifikasi live: tampilan fullscreen kiosk + overlay pointer di display
  nyata, alur pairing/room penuh dengan tablet + Local Server hidup (tidak
  dijalankan agar tidak mengubah sesi room yang sedang berjalan), auto-next ENDED
  terhadap sesi backend nyata (tercakup unit test), serta video yang butuh
  login/usia/wilayah dan perilaku iklan YouTube di berbagai wilayah. Untuk
  video privat/usia/wilayah/terhapus, pemetaan error dan event clear baru
  tercakup unit test; tampilan toast lintas IPC + UI penuh belum diamati live.
  Probe live ID tidak valid (`aaaaaaaaaaa`) lewat alur produksi
  (`PlayerView` + `PlayerController` + `buildSnapshotScript()`, poll 1 dtk,
  `loadVideoById` dijalankan setelah ready) memunculkan `.ytp-error` berteks
  `This video is unavailable` pada poll kedua, snapshot `errorText` terisi, dan
  controller memanggil
  `onError({ code: 100, message: 'Video tidak tersedia atau telah dihapus.', videoId: 'aaaaaaaaaaa' })`.
  Sebaliknya, pemuatan langsung halaman tanpa `loadVideoById` memang tertahan
  CUED (`state 5`/`videoId null`) tanpa `errorText`, jadi probe awal itu bukan
  bukti toast gagal.

### Perbaikan antrean kosong, error stabil, dan posisi tablet (2026-12-17)

Dijalankan di worktree `room-tablet-fixes`:

- `electron`: `npm run typecheck` exit 0; `npm test` 14 berkas / 148 tes lulus;
  `npm run build` sukses (main, preload, renderer).
- `frontend`: `npm run typecheck` exit 0; `npm test` 21 berkas / 111 tes lulus;
  `npm run lint` dan `npm run build` sukses.
- Live: heartbeat `POST /api/local/room/playback/state` pada Room 2 (device
  sementara, dihapus lagi) menyimpan posisi + `updated_at` dan tercermin di
  `GET /api/local/room/state`.
- Belum diverifikasi live: tampilan Room Client Electron (tidak ada display/xvfb
  di host) dan pembaruan posisi di browser tablet terhadap Room Client nyata;
  keduanya dicakup unit test `playerController.test.ts`, `roomController.test.ts`,
  `RoomPage.test.tsx`, dan `session.test.ts`.

### Audit UI/web (modern-web-guidance, 2026-12-17)

Audit atas perubahan overlay/pemutar menemukan dan memperbaiki:

- Toast error pemutar sebelumnya memakai `role="status"` yang baru dibuat bersama
  pesannya, sehingga sebagian pembaca layar tidak mengumumkannya; kini slot
  `role="alert"` persisten (live region sudah ada saat halaman dimuat) dengan
  `aria-atomic="true"`, dan dibersihkan lewat payload `player:error` bernilai
  `null` saat error hilang/ganti video/reset.
- Peringatan sesi berubah tiap detik; teks visualnya di-`aria-hidden` dan
  pengumuman memakai live region `role="status"` dengan kalimat stabil agar tidak
  spam.
- Toast kini dibatasi `max-width: min(92vw, 48rem)`, `overflow-wrap: anywhere`, dan
  `pointer-events: none`; teks tetap terlihat pada 200% zoom dan layar sempit.
- Judul lagu memakai `<h1>`, label antrean memakai `<h2>`, dan fokus input pairing
  memakai `:focus-visible` + `outline` (tetap terlihat di Forced Colors Mode).
- Hover tombol menghormati `prefers-reduced-motion: reduce`; transisi opacity tetap
  dipertahankan.
- Kontras teks toast pada panel: error 6.42:1, warning 10.63:1 (di atas ambang
  WCAG AA 4.5:1).

## Packaging

- `appId`: `id.karaoke.room`, `productName`: `Karaoke Room`, executable `karaoke-room`
- `linux.target`: `["AppImage"]`, `artifactName`: `karaoke-room-${version}.AppImage`
- Output `release/` dibersihkan otomatis; hanya berkas `.AppImage` yang tersisa.
- Asar memuat `dist/main`, `dist/shared`, `dist/preload`, `dist/renderer`, dan
  `package.json`.
