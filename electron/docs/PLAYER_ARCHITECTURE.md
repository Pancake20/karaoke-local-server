# Arsitektur Pemutar Room Client — Sumber Playback Lokal

Keputusan arsitektur: **2026-12-18** (lihat `docs/karaoke-saas/PRD.md` §4 dan
`docs/karaoke-saas/MVP_SCOPE.md` §4). Keputusan ini menggantikan pemutaran
halaman watch YouTube top-level (2026-12-17). Room Client memutar video dari
**MP4 lokal** yang disiapkan Local Server: sidecar `youtube-search` me-resolve
stream YouTube.js, Local Server mengunduh + memux dengan ffmpeg, lalu
menyajikan berkas itu lewat URL bertanda tangan berumur pendek. Backend,
frontend kasir/superadmin/tablet, dan portal login tidak berubah.

## Alasan penggantian

Investigasi 2026-12-18 membuktikan halaman watch YouTube dapat gagal permanen
pada video tertentu: server YouTube menolak aliran UMP/SABR
(`errorCode: ump.spsrejectfailure`, `cO: HTML5_SPS_UMP_STATUS_REJECTED`,
detail `req.sabr`), reload halaman atau `loadVideoById` mengulang error pada
segmen yang sama, dan error juga terulang di Chromium murni tanpa kode
aplikasi/adblock. Karena itu Room Client tidak lagi memuat halaman watch;
sumber media diambil dari stream progresif/adaptive yang di-mux sendiri
sehingga pemutaran tidak bergantung pada player web YouTube.

## Susunan jendela

`BaseWindow` (kiosk di produksi; mode kiosk sudah memasuki fullscreen) memiliki
dua `WebContentsView`:

| Lapisan | View | Isi | WebPreferences |
| --- | --- | --- | --- |
| Bawah | `PlayerView` (`main/playerView.ts`) | Halaman pemutar lokal `renderer/player.html` berisi satu elemen `<video>` | `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`, `webSecurity: true`, tanpa preload, `devTools` hanya mode dev, `autoplayPolicy: 'no-user-gesture-required'` |
| Atas | UI lokal (`main/window.ts`) | Renderer React (overlay) | preload `contextBridge`, `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false` |

- `BaseWindow` + `playerView` dibuat sekali; `RoomWindow` menambahkan view
  pemutar lalu view UI, dan menyusun bounds keduanya pada event `resize`,
  `enter-full-screen`, `leave-full-screen`.
- View UI transparan (`setBackgroundColor('#00000000')`; `html/body/#root` dan
  `.room-screen.is-active` transparan) sehingga video terlihat di bawah
  overlay topbar/bottom/toast. Layar pairing, boot, dan "menunggu sesi"
  (`is-waiting`) tetap berlatar opak.
- `player.html` dimuat sekali dari berkas lokal (`dist/renderer/player.html`)
  dan tidak pernah bernavigasi ke internet. `PlayerView` hanya mengganti
  `src` elemen `<video>` lewat `executeJavaScript`.
- Input mouse ditangani view UI di atas; kontrol pemutaran berasal dari tablet
  lewat WebSocket/HTTP, bukan klik langsung ke video (kiosk).
- Di produksi jendela dibuat dengan opsi `kiosk: true` saja (tanpa
  `fullscreen: true`); `showWindow` hanya memanggil `setKiosk(true)`. Pemulihan
  setelah `leave-full-screen`/`leave-html-full-screen` memakai
  `reassertKiosk`: hanya memanggil `setKiosk`/`setFullScreen` bila
  `isKiosk()`/`isFullScreen()` benar-benar menyimpang, dan dibatasi cooldown
  1 detik. Dengan begitu tidak ada pemanggilan berulang yang memicu loop
  animasi fullscreen saat video pertama mulai.

## Pipeline sumber playback

```text
Tablet (play/load/next)
  → Local Server: state playback + event room.state
  → RoomController (polling 15 dtk + Reverb realtime)
  → PlayerController: video berubah → minta sumber
  → BackendClient.fetchPlaybackSource(deviceToken, videoId)
  → GET /api/local/room/playback/source/{videoId}
      → sidecar youtube-search: GET /source/{videoId} (YouTube.js)
      → format muxed: { stream_url, mime_type, expires_at }
        format adaptive: { mode, audio, video, expires_at }
      → Local Server unduh + ffmpeg -c copy -movflags +faststart
      → artefak <sha256(videoId)>.mp4 + meta
  → { provider: "youtubejs", stream_url: "/api/local/room/playback/stream/<id>?expires=…&signature=…", mime_type, expires_at }
  → PlayerController: execute load(url) → <video src>
```

- Sidecar memakai `Innertube.create({ lang: 'id', location: 'ID' })` dan
  `getInfo(videoId, { client: 'IOS' })`; bila tidak ada format yang layak,
  fallback `ANDROID_VR`. Format muxed (video+audio dalam satu URL) dipilih bila
  tersedia; bila tidak, dipilih satu video H.264 sampai 720p dan audio AAC
  terbaik (prioritas `m4a`/`mp4a`).
- `expires_at` berasal dari `streaming_data.expires` milik YouTube.js dan
  dirender ISO-8601 zona `Asia/Jakarta` seperti respons lain. URL bertanda
  tangan provider hanya hidup selama request resolve; URL itu tidak pernah
  dicatat di log, cache, atau disimpan ke disk.
- Local Server hanya menerima URL `https://*.googlevideo.com` tanpa redirect
  (host, skema, port, dan userinfo divalidasi). Unduhan memakai berkas
  sementara privat (`storage/app/youtube-mux/.tmp-*`) dengan batas ukuran dan
  waktu. URL ber-`clen` diunduh bertahap 4 MiB dengan query `range` dan satu
  `cpn` 16-hex per unduhan; respons 200/206 diterima selama panjang byte
  sesuai, selain itu gagal tertutup. URL tanpa `clen` diunduh dengan satu GET
  biasa. ffmpeg dijalankan dengan `-c copy -movflags +faststart` (tanpa
  transcode) dan batas runtime.
- Artefak dipublikasikan atomik: tulis `.tmp-*.mp4` → `rename` ke
  `<sha256(videoId)>.mp4` → tulis `<sha256(videoId)>.json` (video id, mime,
  expiry, ukuran, waktu buat). Bila meta gagal ditulis, MP4 dihapus. Slot lock
  (`flock`) membatasi konkurensi mux sesuai `YOUTUBE_MUX_CONCURRENCY`.
- Saat permintaan berikutnya, berkas kedaluwarsa, `.tmp-*` yang menggantung,
  dan artefak tanpa meta dihapus. Bila total direktori melebihi
  `YOUTUBE_MUX_DISK_MB`, mux gagal tertutup (`503 stream_unavailable`).
- Batas default: durasi 900 dtk, 96 MiB per sumber, 192 MiB output, 512 MiB
  direktori, 45 dtk unduh per sumber, 90 dtk ffmpeg, konkurensi 1 (clamp 1–4).
  Semua dapat diatur lewat env `YOUTUBE_MUX_*` dan `YOUTUBE_FFMPEG_PATH`
  (lihat `docs/API_CONTRACT.md` §2.7).
- Route stream `GET /api/local/room/playback/stream/{videoId}` berada di luar
  autentikasi perangkat dan hanya menerima URL bertanda tangan relatif
  (`hasValidRelativeSignature()`); tanda tangan salah/kedaluwarsa → 403 JSON,
  artefak hilang/kedaluwarsa → 404 JSON. Path berkas selalu diturunkan dari
  hash `videoId`, bukan dari input. Penyajian memakai `BinaryFileResponse`
  sehingga `Range`/206/`Accept-Ranges`/`Content-Range`/HEAD ditangani
  framework; `Content-Type: video/mp4`.

## Alur kontrol

```text
Tablet (WebSocket / HTTP)
  → backend /api/local/room/* + event room.state
  → RoomController (polling 15 dtk + Reverb realtime)
  → RoomSnapshot (state.playback)
  → PlayerController.applySnapshot()
  → derivePlaybackCommands() (shared/playback.ts)
  → load: resolveSource() → playerBridge.buildCommandScript({type:'load', url})
  → play/pause/seek/volume: playerBridge.buildCommandScript()
  → playerView.execute() → webContents.executeJavaScript() → <video id="player">
```

- Peta perintah (`main/playerBridge.ts`):
  - `load` → `video.pause()`, set `video.dataset.videoId`, `video.src = url`,
    `video.load()`, set `currentTime` pada `loadedmetadata`, lalu `video.play()`
    bila `autoplay` (promise rejection diabaikan; autoplay policy Electron
    mengizinkan).
  - `play` → `video.play()`; `pause` → `video.pause()`; `seek` →
    `video.currentTime = detik`; `volume` → `video.volume = 0..1`.
  - `clear` → pause, `removeAttribute('src')`, `video.load()`; `PlayerView.clear()`
    menjalankan perintah ini dan mencatat `kosongkan view`.
  - Semua nilai dimasukkan lewat `JSON.stringify` (tidak ada interpolasi string
    mentah). URL hanya berasal dari respons `stream_url` yang sudah di-resolve
    terhadap origin API; `playerBridge` tidak menerima URL dari renderer.
- `PlayerController` menangani pergantian video: saat `videoId` berubah, perintah
  `clear` dijalankan lebih dulu (video lama berhenti), lalu sumber di-resolve
  sekali. Posisi awal yang dipakai untuk `load` adalah posisi pada perintah
  `load` saat itu (biasanya 0 untuk lagu baru; posisi heartbeat saat restart),
  bukan posisi ekstrapolasi setelah menunggu mux, sehingga lagu tidak melompat
  ke tengah.
- `load`/`volume`/`seek` yang tiba sebelum `<video>` siap ditunda di
  `PlayerController`, lalu dijalankan berurutan saat snapshot pemutar pertama
  yang `ready` (metadata + `currentSrc` tersedia). `load` yang datang saat
  sumber masih di-resolve disimpan sebagai `pendingLoad` dan dijalankan setelah
  resolve selesai.
- `derivePlaybackCommands` tetap dipakai untuk perintah play/pause/seek/volume
  dan `load` saat video berubah. Posisi snapshot diekstrapolasi dengan umur
  `updated_at` terhadap `server_time` selama `playing` (`toPlaybackView`),
  sehingga echo heartbeat yang tertinggal tidak terlihat sebagai posisi mundur
  dan tidak memicu `seek` mundur berulang. Video yang sama setelah `ended` lalu
  `play` dijalankan ulang dari posisi 0 memakai sumber yang sudah di-cache
  (bila belum kedaluwarsa).
- Bila antrean kosong atau skip/next tidak menemukan item berikutnya, server
  mengirim `playback` `idle` tanpa `current_item`; `derivePlaybackCommands`
  menghasilkan `clear`, sehingga Room Client kembali ke tampilan idle, bukan
  menyisakan video terakhir ter-pause.

## Kegagalan sumber playback

- Kegagalan resolve (HTTP 4xx/5xx, `503 stream_unavailable`, timeout, respons
  tidak valid) **tidak** memicu fallback halaman watch, reload, atau retry
  otomatis. `PlayerController` menampilkan pesan error Indonesia yang jelas
  lewat IPC `player:error`, menghentikan pemutaran, dan menunggu video berganti
  (load/next) sebelum resolve berikutnya.
- Pemetaan error sumber: `503` → "Sumber video tidak tersedia di server lokal.";
  timeout/`504` → "Sumber video melebihi batas waktu."; `404`/`410` → "Video
  tidak ditemukan."; `422` → "Video tidak valid."; error jaringan → "Tidak
  dapat menghubungi Local Server."; lainnya → "Gagal menyiapkan sumber video."
  Kode HTTP disertakan pada `PlayerErrorReport.code`.
- Error elemen `<video>` dipetakan dari `MediaError.code`: `2` (network),
  `3` (decode), `4` (format tidak didukung); `1` (aborted, biasanya karena
  ganti sumber) bukan error lagu. Error dilaporkan setelah teks/error yang sama
  bertahan melewati `errorGraceMs` (default 1500 ms), lalu stabil sampai video
  berganti. Setelah error terkonfirmasi tidak ada `play`, `load`, reload, atau
  resolve ulang otomatis; perintah next/antrean tetap berfungsi.
- Bila URL stream kedaluwarsa saat sedang diputar, elemen `<video>` akan
  melaporkan error network; perilaku error yang sama berlaku. Resolve baru
  terjadi saat video berganti.

## Polling pemutar, ENDED, dan error

- Setiap 1 detik main process menjalankan `buildSnapshotScript()` di halaman
  pemutar lokal: membaca `video.readyState`, `paused`, `ended`, `currentTime`,
  `duration`, `networkState`, `error.code`/`error.message`, `currentSrc`, dan
  `dataset.videoId`.
- State numerik (`PLAYER_STATE`) dipetakan dari elemen: `ended` → `0`,
  `paused` → `2`, `readyState >= 3` → `1` (playing), `readyState < 3` dengan
  sumber → `3` (buffering), tanpa sumber → `5` (cued). `ready` berarti
  `readyState >= 1` dan `currentSrc` terisi.
- Rekonsiliasi (`reconcile`): bila server `playing` tetapi pemutar `paused`/
  `cued`/`unstarted` → `play`; bila server tidak `playing` tetapi pemutar masih
  jalan → `pause`; bila pemutar memutar video lain → jeda dulu. Koreksi
  di-throttle 2 detik.
- `ENDED` (`video.ended`/state `0`) dilaporkan sekali per video:
  `PlayerController.onEnded` → `main/index.ts` `handlePlayerEnded` →
  `decideEndedAction` (`main/autoNext.ts`):
  - masih ada item antrean berstatus `queued` → `POST
    /api/local/room/playback { action: "skip" }` lalu `refresh('manual')`
    (auto-next tetap milik server; `PlaybackService` memajukan antrean);
  - tidak ada `queued` → `POST /api/local/room/playback/state { status:
    "ended", position_seconds, video_id }`.
- Error dipetakan ke pesan Indonesia yang jelas (sumber tidak tersedia,
  timeout, format tidak didukung, koneksi terputus, video tidak ditemukan),
  dikirim via IPC `player:error` (`PlayerErrorReport | null`). Main mengirim
  `null` saat error hilang, video berganti, atau controller di-reset;
  `useBridge` menyimpan `null` untuk membersihkan toast. Error di-dedupe per
  video + pesan sampai error hilang/berganti video. Toast error tampil selama
  sesi aktif, ada `currentItem`, dan `playerError.videoId` cocok dengan video
  sekarang atau `null`, tanpa syarat status server `playing`; toast memakai
  slot `role="alert"` persisten (live region sudah ada saat halaman dimuat),
  dibatasi lebar viewport, dan teksnya di-wrap; peringatan sesi diumumkan lewat
  live region terpisah dengan kalimat stabil agar tidak diulang setiap detik.

## Heartbeat posisi ke Local Server

- `RoomController` mengirim `POST /api/local/room/playback/state` secara default
  tiap 10 detik (`KARAOKE_HEARTBEAT_SECONDS`, minimal 10 detik, `0`
  menonaktifkan) setiap menerima snapshot `room.state` (polling 15 detik atau
  event realtime).
- Status dan posisi memakai `PlayerController.getPlaybackReport()` bila
  pemutar memutar video yang cocok dengan `current_item`: status aktual
  (`playing`/`paused`) dan posisi aktual. Selama sumber sedang disiapkan
  (resolve/mux/load) laporan memakai posisi awal yang diminta, bukan
  ekstrapolasi, sehingga tablet tidak melihat posisi merangkak maju saat layar
  masih hitam dan lagu tidak melompat ke tengah.
- Saat error sumber/media terkonfirmasi, `getPlaybackReport()` mengembalikan
  `paused` dengan posisi sehat terakhir (`lastKnownGood`, posisi pemutar
  terakhir sebelum error), bukan `playing` dari state server; heartbeat
  menurunkan status room ke `paused` dan posisi berhenti di angka terakhir
  (tidak terus bertambah melewati durasi). Bila laporan pemutar tidak tersedia
  (belum siap, video tidak cocok, atau jendela tenang setelah seek/load),
  status mengikuti state server dan posisi dihitung dari
  `playback.position_seconds` + umur `playback.updated_at` terhadap
  `server_time` (`playbackAgeSeconds`). Server menyimpan status/posisi +
  `updated_at`, dan tablet memakai keduanya untuk menampilkan status/posisi
  live.
- Setelah `seek`/`load` dijalankan, `getPlaybackPosition()` mengembalikan
  `null` selama `positionSettleMs` (default 2000 ms) agar heartbeat tidak
  mengirim balik posisi lama dari poll pemutar sebelumnya; laporan jatuh ke
  posisi snapshot + umur sampai jendela tenang selesai. Seek eksplisit dari
  tablet tetap diteruskan ke pemutar melalui `derivePlaybackCommands`.
- Server menahan status hasil perintah `play`/`pause`/`skip`/`removeItem`
  selama 15 detik: laporan heartbeat `playing`/`paused` yang berlawanan
  diabaikan (posisi tetap diperbarui), sedangkan `ended`/`idle` dan status yang
  sama tetap diterima. `RoomController.acceptState` juga menolak snapshot yang
  `playback.updated_at`-nya lebih tua dari snapshot terakhir, sehingga respons
  poll yang terlambat atau event antrean lama tidak menimpa state realtime yang
  lebih baru. Detail server ada di `docs/OPEN_QUESTIONS_BACKEND.md` A21.

## Diagnostik pemutar

- `main/playerLog.ts` menulis log append-only harian ke
  `<userData>/logs/player-YYYYMMDD.log` (tanggal lokal, tiap baris diawali
  timestamp ISO; direktori dibuat otomatis; kegagalan menulis tidak
  menjatuhkan aplikasi). Di AppImage Linux path default
  `~/.config/Karaoke Room/logs/player-YYYYMMDD.log` (terverifikasi smoke test);
  path persis terlihat di stdout dan baris `[boot] ... userData=... log=...`;
  `KARAOKE_USER_DATA` menggeser `userData`.
- Yang dicatat (hanya saat berubah):
  - `[boot]` versi/packaged/userData/path log dan `[room] mulai ...`;
  - `snapshot ...` perubahan snapshot pemutar: `siap`, `state`, `video`,
    `waktu=posisi/durasi`, `error=` kode/pesan media;
  - `[source] mulai video=...` dan `[source] siap video=... mime=... expires=...
    url=<origin+path tanpa query>` (query tanda tangan tidak pernah dicatat);
  - `[source] gagal video=... status=... kode=... pesan=...`;
  - `[player] error code=...` / `[player] error dibersihkan`;
  - `perintah <load|play|pause|seek|volume|clear> ... sumber=<snapshot|
    pending-load|pending-volume|pending-seek|ended-replay|reconcile|source>`;
  - `muat pemutar`, `gagal memuat`, `renderer berhenti`, `tidak responsif`,
    `kosongkan view`;
  - `[room] heartbeat kirim status=... pos=... video=... sumber=player|state`
    dan `heartbeat gagal: ...`;
  - `[adblock] total diblokir=N` (maksimal tiap 30 detik saat berubah).
- File harian lama tidak dihapus otomatis; lampirkan file tanggal kejadian
  saat melaporkan masalah pemutaran.

## Overlay lokal

- UI overlay transparan di atas view pemutar tidak memakai vignette/scrim
  gradasi; `.room-scrim` dihapus.
- Timer sesi tampil sebagai pill gaya notch di tengah atas (`role="timer"`),
  selalu terlihat selama sesi aktif termasuk saat `playback.status` `idle` atau
  antrean kosong.
- Elemen overlay lain (identitas room, pill koneksi, jam, judul sekarang
  diputar, panel antrean, toast, kartu menunggu) memakai skala dan padding
  lebih kecil agar area video tidak tertutup.
- Teks overlay memakai `-webkit-text-stroke` tipis (variabel
  `--overlay-text-stroke`) sebagai pengganti vignette agar tetap terbaca di
  atas video.
- Test renderer ada di `test/roomScreen.test.tsx`: timer selalu tampil, tidak
  ada vignette, stroke teks ada, dan skala overlay lebih ringkas.

## Keamanan view pemutar

- `buildPlayerWebPreferences` (`main/playerSecurity.ts`): sandbox,
  contextIsolation, tanpa Node di frame/worker/subframe, `webSecurity`, tanpa
  preload/bridge, devtools mati di produksi.
- `installKioskGuards` (`main/guards.ts`) dipasang pada view pemutar dan view
  UI:
  - `setWindowOpenHandler` → `{ action: 'deny' }` (popup diblokir);
  - `will-navigate` / `will-redirect` main frame hanya lolos bila
    `isAllowedPlayerPageUrl` (khusus pemutar: `about:blank` dan berkas
    `player.html` lokal); semua URL http/https, skema lain, dan path lain
    diblokir;
  - `will-attach-webview` dan `context-menu` dicegah;
  - `devtools-opened` ditutup di produksi;
  - `before-input-event` memakai `classifyShortcut` (`main/kiosk.ts`):
    `Ctrl+Shift+Q` konfirmasi keluar, `Ctrl+Shift+R` konfirmasi reset pairing,
    shortcut lain diblokir di produksi; mode dev mengizinkan devtools/reload.
- CSP `player.html`:
  `default-src 'none'; media-src http: https:; style-src 'unsafe-inline';
  base-uri 'none'; form-action 'none'`. Halaman tidak memuat script pihak
  ketiga; skrip kontrol hanya dieksekusi main process lewat
  `executeJavaScript`. `media-src` harus mengizinkan origin Local Server di LAN
  (http) maupun https.
- Guard sesi global tetap berlaku: permintaan izin ditolak, unduhan
  (`will-download`) dicegah, popup global ditolak.
- CSP renderer UI tetap hanya mengizinkan sumber lokal (`'self'`); elemen
  `<video>` berada di view pemutar terpisah, bukan di renderer UI.
- Reload pemulihan: `render-process-gone`, `unresponsive`, dan `did-fail-load`
  pada view pemutar memuat ulang `player.html` lokal setelah 1,5 detik; view UI
  memuat ulang HTML/URL renderer-nya. Reload halaman pemutar tidak memicu
  resolve sumber baru dengan sendirinya; `PlayerController` akan memuat ulang
  sumber yang sama dari cache bila video masih sama.

## Adblock

Mekanisme tetap sama: `main/adblock/install.ts` memasang `session.webRequest`
dengan aturan terkurasi `main/adblock/rules.ts` (tanpa dependensi baru, tanpa
unduhan filter). Karena halaman watch tidak lagi dimuat, aturan khusus halaman
watch tidak lagi diperlukan untuk pemutaran, tetapi tetap dipertahankan untuk
trafik lain dan tidak memblokir permintaan media ke Local Server di LAN.
Pemutaran lokal tidak memuat iklan YouTube.

## Berkas terkait

- `renderer/player.html` — halaman pemutar lokal dengan elemen `<video>`, CSP, dan CSS hitam penuh.
- `main/playerView.ts` — `WebContentsView` pemutar, guard, pemuatan `player.html`, pemulihan reload.
- `main/playerController.ts` — pemetaan snapshot → perintah, resolve sumber, polling, ENDED/error, koreksi, laporan status heartbeat.
- `main/playerBridge.ts` — skrip snapshot/command yang dieksekusi di halaman, parser, pemetaan error media.
- `main/playerLog.ts` — log diagnostik harian `<userData>/logs/player-YYYYMMDD.log`.
- `main/playerSecurity.ts` — webPreferences view pemutar.
- `main/guards.ts` — guard kiosk per `WebContents`.
- `main/autoNext.ts` — keputusan ENDED (`skip` vs `report-ended`).
- `main/window.ts` — `BaseWindow` + dua view, layout, dialog darurat.
- `main/index.ts` — wiring boot, IPC, view, controller, polling 1 detik, handler ENDED, resolve sumber.
- `shared/youtube.ts` — validasi video id dan halaman pemutar lokal (tidak ada lagi URL watch).
- `shared/playback.ts` — `derivePlaybackCommands`, `toPlaybackView`, tipe `ResolvedPlaybackSource`.
- `shared/ipc.ts` / `preload/index.ts` — `IPC_EVENTS.PlayerError`, `KaraokeApi.onPlayerError`.
- `main/backendClient.ts` — `fetchPlaybackSource()` (`GET /api/local/room/playback/source/{videoId}`) dan `sendPlaybackCommand()`.
- `renderer/src/hooks/useBridge.ts`, `App.tsx`, `screens/RoomScreen.tsx`, `styles.css` — overlay transparan + toast error dari main.
- `test/roomScreen.test.tsx` — test renderer overlay ringkas dan timer notch.
- `test/window.test.ts` — test pembuatan kiosk dan guard `reassertKiosk` dengan Electron tiruan.

## Batasan yang diketahui

- Mux pertama bersifat sinkron dan dapat memakan puluhan detik (unduh + ffmpeg)
  sebelum video mulai; batas waktu nginx lokal dan timeout sumber di Electron
  harus lebih besar dari total worst case. Permintaan berikutnya memakai
  artefak sampai expiry provider.
- YouTube.js tidak resmi dan dapat berhenti bekerja saat YouTube mengubah
  API/player; ToS YouTube membatasi pengunduhan. Video yang tidak dapat
  di-resolve (privat, batas usia/login, wilayah, dihapus) menampilkan error
  jelas tanpa fallback halaman watch.
- Proteksi video bersifat per-video. Video yang dikenai SPS/PO-token dapat
  menolak GET penuh pada URL `googlevideo.com` (403); meski potongan awal
  masih dilayani, potongan tengah/akhir dapat 403 sehingga unduhan penuh
  gagal dan mux berakhir `stream_unavailable`. PO token (webpo) tidak membuka
  batas ini pada klien IOS/ANDROID_VR di host uji. Jalur SABR/UMP
  (`googlevideo` 5.2.0, klien WEB, PO token webpo segar per permintaan) juga
  diuji dan berhenti di batas yang sama dengan SPS status 3 (attestation
  rejected). Pemutaran penuh baru terverifikasi end-to-end untuk video tanpa
  proteksi.
- Kualitas sengaja dibatasi H.264 sampai 720p + AAC terbaik agar ukuran,
  CPU mux, dan memori Mini PC terkendali; video sumber tanpa audio AAC yang
  cocok dapat gagal mux.
- Iklan YouTube tidak dimuat karena pemutaran tidak memakai halaman watch;
  adblock Electron tetap ada untuk trafik lain.
- Verifikasi pemutaran live membutuhkan display (atau xvfb) dan akses jaringan
  keluar ke YouTube; verifikasi otomatis memakai Chromium/Electron headless
  dengan berkas hasil mux.
- Perilaku window manager Linux saat kiosk/fullscreen tidak dapat diuji di host
  tanpa display; perbaikan diverifikasi lewat unit test dengan Electron tiruan
  dan analisis alur event, bukan reproduksi visual.
