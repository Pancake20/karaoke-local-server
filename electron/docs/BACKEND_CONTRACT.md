# Ringkasan Endpoint Local Server untuk Room Client (Electron)

Tanggal: 2026-12-13. Sumber: `local-server/routes/api.php`, `local-server/routes/channels.php`,
`local-server/app/Http/Controllers/Api/Local/RoomClientController.php`,
`local-server/app/Services/RoomStateService.php`, `local-server/app/Events/*.php`,
`local-server/app/Services/PlaybackService.php`.

## 1. Pairing (publik)

```http
POST /api/local/devices/pair
Content-Type: application/json

{ "pairing_code": "1234", "device_type": "room_client" }
```

Respons (flat, `ApiResponse::success`):

```json
{
  "device_token": "<plaintext sekali>",
  "device_type": "room_client",
  "room_id": "<uuid>",
  "room_name": "Ruang 1",
  "site_name": "Karaoke"
}
```

Kode pairing dibuat kasir lewat `POST /api/local/rooms/{room}/pairing-code`.
Token disimpan klien di `userData/device.json` (0600) dan dipakai sebagai
`Authorization: Bearer` untuk REST dan `/broadcasting/auth`.

## 2. State ruangan (device token)

```http
GET /api/local/room/state
Authorization: Bearer <device_token>
```

Field yang dipakai Room Client:

| Field | Tipe | Dipakai untuk |
| --- | --- | --- |
| `room.id`, `room.name` | uuid, string | channel Reverb, strip status |
| `session` | object \| null | ada/tidaknya sesi aktif |
| `remaining_seconds` | int | strip status; clock lokal (tanpa event tiap detik) |
| `queue` | array | jumlah antrean (strip status) |
| `playback.status` | `idle`\|`playing`\|`paused`\|`ended` | play/pause |
| `playback.current_item.youtube_video_id` | string(11) | **sumber kebenaran video yang diputar** |
| `playback.current_item.title` | string | label overlay |
| `playback.position_seconds` | int | seek/recovery; dasar posisi live tablet |
| `playback.volume` | int 0–100 | dipetakan ke `setVolume` YouTube |
| `playback.updated_at` | ISO8601 | umur posisi: posisi live tablet + fallback heartbeat |

### 2.1 Logo branding (publik)

`GET /api/local/branding/logo?v=<hash12>` (tanpa auth) mengembalikan byte gambar
logo site yang diunggah owner lewat menu Branding. `Content-Type` hanya
`image/png`, `image/jpeg`, atau `image/webp`; `404` bila belum ada logo.
`Presented::branding()` mengisi `branding.logo_url` dengan URL absolut
`<APP_URL>/api/local/branding/logo?v=<hash12>` (hash berubah saat logo diganti)
dan string kosong bila logo dihapus. `RoomStateService` menyertakan `branding`
di setiap payload `GET /api/local/room/state` dan event `room.state`.

Room Electron tidak memakai URL absolut itu apa adanya: main process mengambil
path+query dari `branding.logo_url` lalu meminta endpoint yang sama pada
`baseUrl` hasil pairing (host `APP_URL` bisa berbeda dari host yang dijangkau
room). Byte gambar diubah menjadi data URL `data:<mime>;base64,...` dan
disertakan sebagai `RoomSnapshot.brandingLogo = { version, dataUrl }`; renderer
hanya merender data URL (CSP `img-src 'self' data:`). Respons non-gambar,
respons >1,5 MB, HTTP non-2xx, timeout, dan error jaringan diperlakukan sebagai
"belum ada logo" tanpa mengganggu polling/realtime. Cache disimpan per versi
(`v` pada `logo_url`, atau path+query bila tidak ada `v`): versi sama tidak
di-fetch ulang, versi baru memicu fetch ulang, dan `logo_url` kosong
menghapus logo dari snapshot. Kegagalan dicoba ulang setelah ≥20 detik.

## 3. Endpoint yang sudah ada tetapi belum dipakai Room Electron

| Method | Path | Body | Catatan |
| --- | --- | --- | --- |
| POST | `/api/local/room/playback` | `{action: play\|pause\|skip\|volume, volume?, position_seconds?, video_id?}` | dikirim Tablet; Room tidak memanggilnya |
| POST | `/api/local/room/playback/state` | `{status, position_seconds, video_id?}` | heartbeat posisi dari room client (default aktif) |

Room Electron mengirim heartbeat `playback/state` secara default tiap 10 detik
(`KARAOKE_HEARTBEAT_SECONDS`, minimal 10 detik, `0` menonaktifkan) setiap
menerima snapshot `room.state` (polling 15 detik atau event realtime). Posisi
memakai `PlayerController.getPlaybackPosition()` bila pemutar benar-benar
memutar video yang cocok dengan `current_item`; jika tidak, dihitung dari
`playback.position_seconds` + umur `playback.updated_at` terhadap `server_time`.
`PlaybackService::heartbeat()` hanya menyimpan posisi + `updated_at` (tidak
broadcast), jadi tablet menghitung posisi live dari `position_seconds` +
`updated_at` + `server_time`. Bila backend ingin latensi lebih rendah, tambahkan
broadcast heartbeat dengan `reason` berbeda (lihat §5) — jangan memakai
`room.state` biasa agar seek echo tidak memantul.

## 4. Reverb (private channel)

- URL: `ws://<host>:8083` (= port publikasi `LOCAL_WS_PORT` container
  `local-reverb`), protokol Pusher 7: `/app/<REVERB_APP_KEY>?protocol=7&client=js`.
- Auth: `POST /broadcasting/auth` (Bearer device token) dengan form
  `socket_id`, `channel_name=private-room.<room_id>`.
- Channel aplikasi: `room.<room_id>` → `private-room.<room_id>`
  (`routes/channels.php`, `Broadcast::channel('room.{roomId}')`).

### Event yang ada sekarang

| `broadcastAs` | Kelas | Payload (`broadcastWith`) | Cukup untuk Room Electron? |
| --- | --- | --- | --- |
| `room.state` | `RoomStateChanged` | `{room_id, reason, state: RoomStateService::broadcastPayload(room), server_time}` — `state` berisi `session`, `remaining_seconds`, `branding`, `queue`, `playback`, `tablet_locked`, `license`, `server_time` | **Ya**: play/pause/skip/ganti lagu tertangkap lewat `playback.status`, `playback.current_item.youtube_video_id`, dan `playback.position_seconds` |
| `session.warning` | `SessionWarning` | `{room_id, session_id, remaining_seconds, server_time}` | Tidak wajib (clock lokal dari `remaining_seconds`) |

`reason` yang dipakai saat ini: `room_client`, `tablet_lock`, `session.started`,
`session.extended`, `session.ended`, `branding.uploaded`, `branding.deleted`.

### Perilaku backend yang memengaruhi Room

- `action: 'play'` tanpa `video_id` saat status `paused` → melanjutkan item
  yang sama dengan status `playing`.
- `action: 'skip'` → item sekarang `skipped`, item berikutnya `playing`,
  `position_seconds = 0`; bila antrean habis status menjadi `idle`.
- `action: 'volume'` hanya menyimpan `playback.volume` (tidak mengubah
  status); Room menerapkan volume dari `room.state`.
- `action: 'pause'` hanya `status = paused`, posisi tidak berubah.

## 5. Catatan penting untuk Room (diff snapshot, echo)

Backend **tidak** mengirim event play/pause/skip/seek terpisah; Room
memakai diff snapshot `state.playback` (lihat `main/bridge/normalize.ts`):

| Perubahan snapshot | Aksi video |
| --- | --- |
| `current_item.youtube_video_id` berubah | load video baru (posisi server, play bila `playing`), `set-volume` bila volume berubah |
| `status` paused→playing / playing→paused | play / pause |
| `volume` berubah | set volume elemen video |
| `position_seconds` selisih > 2 dtk (playing) | seek |
| `current_item` hilang (antrean kosong / skip tanpa item berikutnya) | `clear` — kembali ke idle tanpa video (bukan pause) |
| `ended` dengan `current_item` masih ada | pause (item diganti saat server memajukan antrean) |
| selain itu (heartbeat/queue/branding) | tidak ada perintah |

**Echo:** hasil verifikasi kode — `RoomClientController::reportState`
(`POST /api/local/room/playback/state`) memanggil
`PlaybackService::heartbeat()` yang **tidak** men-dispatch
`RoomStateChanged`. Jadi hari ini posisi Room tidak bisa memantul kembali
lewat broadcast. Pengaman tetap ada: jembatan mencatat posisi yang
diterapkannya sendiri ("echo window" 4 detik, lihat `createEchoSink` dan
`isEchoOfSentPosition`), sehingga bila nanti heartbeat ikut di-broadcast,
seek sampai 4 detik di sekitar posisi itu diabaikan. **Bila backend
menambahkan broadcast heartbeat, gunakan `reason` berbeda** (mis.
`playback.heartbeat`) agar Room dapat mengabaikannya sejak awal.

## 6. Perubahan backend yang direkomendasikan

1. **Event granular (opsional, untuk latensi & seek berulang).** Dua seek
   berturut-turut ke posisi yang sama menghasilkan `room.state` identik,
   sehingga Room tidak bisa membedakannya. Tambahkan mis.:

   ```php
   class PlaybackCommandIssued implements ShouldBroadcast
   {
       public function broadcastAs(): string { return 'room.playback'; }
       public function broadcastWith(): array {
           return [
               'room_id' => ..., 'action' => 'play'|'pause'|'skip'|'seek',
               'video_id' => ..., 'position_seconds' => int, 'volume' => ?int,
               'server_time' => now()->toIso8601String(),
           ];
       }
   }
   ```

   Room Electron sudah menangani `room.playback`
   (`main/bridge/normalize.ts#readGranularEvent`). Untuk `skip`, **wajib**
   menyertakan `video_id` item berikutnya.
2. **Validasi:** `RoomClientController::command` membatasi `video_id`
   `max:32`; Room Electron memvalidasi `^[A-Za-z0-9_-]{11}$` sehingga ID
   tidak valid ditolak di klien (tidak pernah dieksekusi).
3. **Volume per-device belum ada:** volume disimpan per room; kalau nanti
   room punya mixer hardware, perlu field terpisah.
