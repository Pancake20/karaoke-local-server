# API_CONTRACT — Addendum item 61 (Room Electron gameplay)

Kontrak ini **aditif**: tidak ada endpoint baru, tidak ada perubahan wajib pada `local-server/`.
Rujukan utama tetap `docs/API_CONTRACT.md` (frozen v1.0.0).

## 1. Perintah dari tablet yang dipakai (SUDAH ADA, tidak berubah)

`POST /api/local/room/playback` dengan device token, body:

```json
{ "action": "skip" }
```

Perilaku server (dibaca dari `app/Services/PlaybackService.php::skip`, sudah punya test di
`tests/Feature/LocalApiTest.php`):
- item sekarang → `status = skipped`
- item `queued` berikutnya (urut `position`) → `status = playing`, `current_item_id = <id>`, `position_seconds = 0`,
  `status = playing` (atau `idle` + `current_item_id = null` bila antrean habis)
- broadcast `room.state` dikirim setelah command.

Response: `Presented::playback(state, queue)` = `{ status, current_item, position_seconds, volume, updated_at }`.

## 2. Event yang dipakai Room (SUDAH ADA, tidak berubah)

Channel `private-room.{room_id}`, event `room.state`:

```json
{
  "room_id": "...",
  "session": {...} | null,
  "remaining_seconds": 1234,
  "branding": { "logo_url": "...", "logo_type": "image|video" },
  "queue": [ { "id": "...", "youtube_video_id": "...", "title": "...", "position": 1, "status": "queued" } ],
  "playback": { "status": "idle|playing|paused|ended", "current_item": {...}|null,
                "position_seconds": 0, "volume": 70, "updated_at": "..." },
  "tablet_locked": false,
  "license": {...},
  "server_time": "..."
}
```

Room **wajib** memperlakukan `room.state` sebagai satu-satunya sumber kebenaran transisi lagu
(ganti lagu = `playback.current_item.id` berubah). Event `room.playback` TIDAK dikirim server dan
TIDAK boleh diandalkan (sudah tercatat "cadangan" di `bridge/normalize.ts`).

## 3. Kontrak internal Room → renderer (`electron/shared/ipc.ts`)

Tambahan (aditif, renderer lama tetap jalan bila field diabaikan):

| Field | Tipe | Makna |
|---|---|---|
| `RoomStatus.hasSession` | `boolean` | `room.state.session !== null` |
| `RoomStatus.queueRemaining` | `number` | panjang `room.state.queue` (pengganti `queueCount` untuk aturan homescreen; `queueCount` tetap ada demi kompatibilitas) |
| `PlaybackEventMessage.videoId` | `string \| null` | `null` berarti "tidak ada video yang dimuat", khusus `action: "skip"` (sebelumnya `applyAction('skip', null)` melanggar tipe) |

`RoomStatus.devicePaired`, `playbackStatus`, `nowPlayingVideoId`, `remainingSeconds` tidak berubah arti.

## 4. Aturan turunan (dipakai T61-4, diuji sebagai fungsi murni)

```
shouldShowHomescreen({ devicePaired, hasSession, playbackStatus, queueRemaining }):
  false bila !devicePaired                    → layar pairing (jalur yang sudah ada)
  false bila playbackStatus === 'playing'      → sedang memutar
  false bila hasSession && queueRemaining > 0  → masih ada antrean
  true  selain itu
```

Catatan: aturan §4 plan menyebut `playback.status !== 'playing' && queue === 0`; implementasi di atas ekuivalen
untuk kasus yang dilaporkan (lagu selesai → `idle`, antrean kosong) dan menangani `paused` dengan antrean
berisi sebagai "bukan homescreen". Tidak ada aturan baru di server; server tidak perlu tahu Room menampilkan
homescreen.
