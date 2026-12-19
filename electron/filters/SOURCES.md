# Kebijakan filter adblocker Room Client

Sejak Fase 2, Room Client **tidak** membundel berkas EasyList/uBlock dan tidak pernah
mengunduh filter saat start. Blocker memakai daftar aturan terkurasi yang ditulis
di kode: `main/adblock/rules.ts` (`BLOCK_RULES` dan `ALLOW_RULES`), dicocokkan oleh
`main/adblock/matcher.ts`, dan dipasang per sesi player oleh
`main/adblock/install.ts` (`session.webRequest.onBeforeRequest` /
`onHeadersReceived`).

## Format aturan yang didukung

- `||domain^` — blokir domain dan seluruh subdomain (dengan batas domain aman,
  mis. `ads.example.com` tidak memblokir `notads.example.com` atau
  `ads.example.com.evil.test`).
- `||domain/path` — blokir path pada domain tersebut.
- `|https://prefix` — blokir berdasarkan awalan URL.
- `*` wildcard dan substring biasa.
- `@@` di awal aturan = allowlist; allowlist **selalu menang** atas aturan blokir.

Baris komentar (`#`, `!`) dan baris kosong diabaikan. URL non-`http(s)` tidak pernah
diblokir.

## Prinsip allowlist (tidak boleh diblokir)

- Halaman watch top-level (`https://www.youtube.com/watch?v=<id>`) beserta
  asetnya: `/watch`, `/s/desktop/`, `/s/player/`, `/generate_204`, `/embed/`,
  `/iframe_api`, `/youtubei/v1/player|next|browse`, `/api/timedtext`
- `googlevideo.com` (streaming video), `ytimg.com` (thumbnail),
  `youtubei.googleapis.com` (API player)

Unit test `test/adblock.test.ts` mengunci dua sisi: iklan/tracker umum (doubleclick,
googlesyndication, pagead, get_midroll_info, stats/ads, log_event, analytics,
connect.facebook.net) harus diblokir, sementara seluruh endpoint player di atas
harus lolos.

## Cara memperbarui

1. Tambah/ubah aturan di `main/adblock/rules.ts` beserta kasus uji di
   `test/adblock.test.ts`.
2. `cd electron && npm test` — pastikan aturan baru memblokir target tanpa
   memblokir endpoint player.
3. Commit keduanya; tidak ada berkas filter eksternal yang perlu diunduh atau
   di-bundle.
