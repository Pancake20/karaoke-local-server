# Tablet Webapp Redesign - Spotify-like Media Player

**Date:** 2026-12-18 · **Event:** owner item 81, updated by item 86 and item 100 (2026-12-20) · **API:** `docs/API_CONTRACT.md` v1.3.0
**Scope:** `frontend/apps/tablet`, `frontend/packages/ui` (tablet styles), shared
types/client, and the additive Local Server catalog endpoint.

## 1. Goals

- Replace the long single-column tablet form with a landscape-first media-player
  layout that keeps playback, queue, and the session timer reachable at all times.
- Make the server-side cache the primary way to find a song: a site-wide catalog
  of cached songs with search, sort, and server-side pagination.
- Merge catalog and YouTube keyword search into **one search field** (item 86).
  Catalog results render first; YouTube results render below them ("Hasil dari
  YouTube"), deduplicated by `video_id`. The separate **Temukan Lagu** tab and
  the YouTube URL input are removed from the tablet. Item 100 moves the field
  into its own strip directly below the top bar.
- Centre the session `TimerNotch` in the top bar so the countdown stays visible
  while content scrolls; it shows the countdown and a status badge only, and
  session warning/expired alerts render as a banner below the top bar.
- Simplify the customer-facing tablet (item 100): one Katalog view without a
  Sesi tab, a countdown-only timer notch, no volume control, a dot-only
  connection indicator, a search strip below the top bar, a collapsible icon
  sidebar, and compact catalog cards.
- Remove the dedicated "Lepas Tablet" button in favour of a long-press gesture
  plus the cashier/owner revoke action on the portal Devices page.
- Preserve existing behaviour: `confirmed_at` / "Menyiapkan lagu…" (PR #5),
  cache lookup/store, command hold, polling fallback, realtime updates, cashier
  lock, session warnings, and `POST /room/queue` accepting `youtube_url`.

## 2. Non-goals

- No cloud/cross-site catalog, no YouTube URL input on the tablet, no new UI
  library or dependency.
- No change to Room Client (Electron), cache format/eviction, playback command
  semantics, or session/billing rules.
- No changes to `POST /room/queue` shape beyond optional additive metadata.

## 3. Layout

```
┌────────────────────┬──────────────────────────────────────────────────────┐
│ [toggle] Ruang 1   │ Topbar:              ┌timer + status┐         [dot]  │
│ (long-press        ├──────────────────────────────────────────────────────┤
│  to unpair)        │ [Cari lagu, penyanyi, atau kata kunci]      [Cari]   │
│                    ├──────────────────────────────────────────────────────┤
│ [icon] Panggil     │ lock banner / session warning banner (when any)      │
│                    │                                                       │
│                    │   main content (scrolls independently)               │
│                    │   Katalog cards (compact)                             │
│                    │   Hasil dari YouTube                                  │
│                    │                                       ┌─────────────┐ │
│                    │                                       │   Antrean   │ │
├────────────────────┴───────────────────────────────────────┤   overlay   │ │
│  ┌─────┐  Judul lagu           Posisi 00:42  [Jeda][Lewati] │   (kanan)   │ │
│  │cover│  progress bar                                     └─────────────┘ │
└───────────────────────────────────────────────────────────────────────────┘
```

### Shell (`RoomPage`)

- CSS grid: collapsible sidebar (240 px expanded, 72 px collapsed) plus flexible
  main area, with the now-playing bar as a full-width bottom row
  (`height: 100dvh`). Main content scrolls independently.
- **Sidebar:** collapse/expand toggle, room name and site identity, and the
  "Panggil Waitress" action. There are no tabs and no session summary block. The
  room identity block remains the long-press target for unpairing. Collapsed
  state is stored in `localStorage` (`kk.tablet.sidebar.collapsed`, default
  expanded) and restored on reload. In the collapsed rail the toggle stays
  visible, the room identity condenses to an initial with a tooltip/`aria-label`,
  and "Panggil Waitress" becomes an icon button with `aria-label`/`title`.
- **Top bar (two zones):** centre = `TimerNotch`; right = connection indicator.
  The search field and the "Antrean" button are not in the top bar. On
  narrow/portrait screens the top bar keeps the timer and indicator visible
  without overflow.
- **Search strip:** directly below the top bar and above the content, full
  width. It holds the single search form (`role="search"`, label "Cari lagu",
  placeholder "Cari lagu, penyanyi, atau kata kunci", submit button "Cari" with
  icon, touch target ≥44 px). On explicit submit (button or Enter) the input is
  blurred to dismiss the virtual keyboard; the debounced catalog search does not
  blur it.
- **Timer notch:** centred in the top bar, above all content, visible while the
  main area scrolls. Shows the live countdown + session status
  (`data-testid="room-countdown"`) only; there is no button, chevron, details
  panel, or close control. Warning/expired messages render as an alert banner
  below the search strip. The cashier lock banner (`kk-lock-banner`,
  `role="status"`) stays at the top of the main area.
- **Bottom now-playing bar:** always rendered. Cover, title, live position text
  (`Posisi mm:ss`), progress bar (uses `PlaybackState.duration_seconds` when
  available), Play/Pause, Skip, and status badge. There is no volume control.
  When `confirmed_at` is null while playing, the badge shows "Menyiapkan lagu…"
  and the position is frozen (shared `computeLivePositionSeconds`).
- **Queue overlay:** fixed on the right above the now-playing bar and offset
  below the top bar plus search strip; slides with `transform: translateX(...)`
  + `opacity` and never pushes layout. Opens on hover for fine pointers and on
  tap/click (handle) on touch. Lists queue items with cover, position, status,
  and remove action. Closed state uses `aria-hidden` + `inert`.
- **Connection status:** a dot-only button, green when connected and red when
  disconnected, with no visible text. `aria-label` is "Terhubung"/"Terputus",
  `title` explains the tap action, `data-status` exposes the realtime state, and
  the touch target is ≥44 px. Connected covers realtime `connected` and polling
  fallback; tapping forces a state refresh and restarts the realtime client.
- **Catalog cards:** compact. Grid uses smaller minimum columns and gap; each
  card shows only the 16:9 cover, duration badge, title (clamped), channel, and
  the Putar/Antre button. Origin room, play count, and the "Tersimpan" badge are
  removed.

### Search (merged catalog + YouTube)

- **Input & state:** the single search field lives in the search strip below the
  top bar and is driven by `RoomPage` state. Typing debounces 300 ms and calls
  `GET /room/catalog?q=…&page=1&per_page=24&sort=…` with `AbortController`; it
  never calls YouTube per keystroke. Clearing the query clears YouTube results,
  resets the YouTube request, and returns to the browse catalog (no `q`).
  On explicit submit (Enter or the "Cari" button) the input is blurred to
  dismiss the virtual keyboard; the debounced auto search does not blur it.
- **Catalog first:** catalog results render as the compact responsive card grid
  with sort (`Terbaru` = `recent`, `Terpopuler` = `plays`) and "Muat lagi"
  (`meta.has_more`) scoped to the catalog section. Each card shows cover,
  duration badge, title, channel, and the Putar/Antre action; the old
  "Tersimpan" badge, origin room, and play count are removed.
- **YouTube trigger:** `GET /room/youtube/search` (limit 8, `AbortController`,
  aborting superseded requests) is called only on (a) explicit submit (Enter /
  "Cari") with a query valid per `validateYouTubeQuery` (non-empty trimmed,
  ≤100 chars) while an active session exists, or (b) automatically after the
  typing idle window (~1 s, single 800–1000 ms constant) when the query has at
  least 3 characters, an active session exists, tablet controls are ready
  (`canControl`), and the catalog result set for that query is empty. Automatic
  search runs at most once per keyword. A submit does not resend when the same
  normalized query is already in flight or already has results, and duplicate
  clicks never duplicate the request. No YouTube request for empty/invalid
  queries or without an active session; 401/403 still route to
  `onAuthFailure`.
- **Rate limit (429):** the client reads `Retry-After` from the response header,
  falling back to `retry_after` in the error payload and then to a safe default.
  A visible seconds countdown is shown and the YouTube "Cari"/"Coba lagi"
  controls stay disabled until it reaches 0, then re-enable; there is no
  automatic retry when the cooldown ends. Catalog search and YouTube cache hits
  keep working during the cooldown.
- **Refresh & failure:** previous YouTube results stay visible while a refresh
  is loading and are replaced when the new results arrive. If the new query
  fails, the YouTube section shows a clear error state instead of presenting the
  old query's results as results for the new query.
- **YouTube section:** titled "Hasil dari YouTube" below catalog results. Loading
  ("Mencari di YouTube…") applies only to this section; errors (503
  `youtube_search_unavailable`, 502, 429, network) render inline in this section
  with a "Coba lagi" button without hiding catalog results. Empty results show
  "Tidak ada hasil untuk kata kunci tersebut."
- **Dedupe & merge by `video_id`:** YouTube results whose `video_id` already
  appears in catalog results are not rendered again (they stay as catalog
  "Tersimpan" cards); other YouTube results render as rows (96×54 lazy/async
  thumbnail, title, channel, "Tambah" button) using the existing add-to-queue
  handler. No backend changes; cached songs already in the catalog never trigger
  re-download.

### Catalog view (main content)

- **Katalog (only main view):** search results driven by the search strip
  field, sort selector (`Terbaru` = `recent`, `Terpopuler` = `plays`), compact
  responsive card grid, and a "Muat lagi" button driven by `meta.has_more`. Each
  card shows cover, duration badge, title (clamped), channel, and the contextual
  Putar/Antre action button. Origin room, play count, and the "Tersimpan" label
  are removed. The YouTube results section appears below the catalog section
  when a search has been submitted or auto-triggered.
- There is no **Sesi** tab and no tab navigation in the sidebar; `SessionTab` is
  removed. Session status remains available through the timer notch, session
  warning banner, and lock banner.
- The old **Temukan Lagu** tab is removed from the sidebar; `SearchTab` is
  deleted and replaced by `YouTubeResultsSection`, rendered by the catalog view
  (no second search input in content).

## 4. Action rules

### Catalog action

- `playNow = !playback.current_item || playback.status === 'idle' || playback.status === 'ended'`
  (a `playing` item still awaiting `confirmed_at` counts as current, so the
  label is "Antre" to avoid cutting off a song that is about to start).
- Label: **"Putar"** when `playNow`, otherwise **"Antre"**.
- On click:
  1. `POST /room/queue` with `youtube_url` (canonical watch URL from
     `video_id`), `title`, and `channel_title`.
  2. If `playNow`, `POST /room/playback` with `{ action: 'play', video_id }`.
  3. Refresh room state.
- All catalog/search/queue/playback actions respect `canControlPlayback`
  (active session + not cashier-locked). Disabled when locked or without a
  session; the server enforces the same rules.

### Unpair

- **Tablet:** pointer long-press ≈800 ms on the room identity opens the existing
  `ConfirmDialog` ("Lepas tablet dari ruangan?"). Keyboard users can press
  Enter/Space to open the same confirmation. Confirming calls `onUnpair()` (the
  local device token is cleared). No separate "Lepas Tablet" button exists.
- **Portal Devices page:** owner/cashier app already exposes "Cabut Room
  Client"/"Cabut Tablet" gated by `devices.manage` via `api.revokeDevice`, with
  `ConfirmDialog`. This remains the server-side device revocation path.

## 5. Backend (additive, v1.3.0)

- `GET /api/local/room/catalog` (device token, room group middleware) with `q`
  (max 100), `page`, `per_page` (default 24, max 50), `sort=recent|plays`.
- Data: `media_cache_entries` ordered/paginated in SQL; every item on the page
  must pass the same cache-file validation as `MediaCache` (inside cache dir,
  file exists, non-zero size equal to `size_bytes`). No sidecar/yt-dlp calls and
  no LRU mutation.
- Metadata is hydrated from the most recent `queue_items` row per
  `youtube_video_id` joined through `karaoke_sessions` → `rooms` for
  `room_name`; `channel_title` comes from the additive
  `queue_items.channel_title` column (populated from search/catalog requests).
- Response: `{ items: RoomCatalogItem[], meta: { page, per_page, total,
  has_more } }`.
- Additive fields: `QueueItem.channel_title`, optional `channel_title` on
  `POST /room/queue`, and `PlaybackState.duration_seconds` (from the current
  video's cache entry, null if unknown).

## 6. Performance & accessibility

- Server-side pagination; no client-side catalog loading of the whole cache.
- Fixed-size thumbnails (`width`/`height`, aspect-ratio box) with
  `loading="lazy"` and `decoding="async"`.
- `content-visibility: auto` + `contain-intrinsic-size` on catalog cards.
- Memoized catalog cards and queue rows; stable callbacks where cheap.
- The 1-second clock lives only in leaf components (timer notch, now-playing
  bar, session timer) using the existing `useInterval`, so the page tree is not
  re-rendered every second.
- Catalog search (from the search strip field) is debounced (300 ms) and aborts
  stale requests with `AbortController`; YouTube search only runs on explicit
  submit or automatic catalog-empty fallback (active session + valid query) and
  aborts superseded requests too. Explicit submit blurs the input to dismiss the
  virtual keyboard; IME composition is respected.
- The search results/loading summary uses a concise `aria-live` region; YouTube
  errors are announced inline, and results/loading do not shift layout.
- Responsive layout keeps the search strip usable, the centred timer notch
  visible, the connection dot reachable, and all touch targets ≥44 px without
  clipping or overflow on 1024×600, 1280×800, 1440×900, and 768×1024 portrait.
- Animations use `transform`/`opacity` only; global
  `prefers-reduced-motion: reduce` rule is respected.
- Touch targets ≥44 px; visible keyboard focus; semantic buttons; `aria-label`
  on icon-only controls; `aria-expanded`/`aria-controls` on the queue handle and
  sidebar collapse toggle; one polite live region for queue/search summary and
  an assertive status for connection loss; warnings banner uses `role="alert"`.
- Contrast uses existing tokens: white sidebar/now-playing bar with dark text
  (`--kk-text` on `--kk-surface`) and light catalog surface with dark text.
- Portrait/narrow screens: sidebar becomes a horizontal strip (collapsible icon
  rail when collapsed) and the catalog grid drops to two columns; the
  now-playing bar and timer notch remain.

## 7. Test plan

- **Tablet (vitest + Testing Library):**
  - renders catalog items and live playback position;
  - catalog button label "Putar" when idle/ended/no item vs "Antre" when
    playing/paused; "Putar" enqueues then sends `play` with `video_id`, "Antre"
    only enqueues;
  - "Menyiapkan lagu…" freezes position while `confirmed_at` is null;
  - sidebar has no tabs (no Sesi tab); search field lives in its own strip
    below the top bar and outside `.kk-tablet-topbar`;
  - timer notch shows countdown and status badge only (no button, chevron,
    details panel, or close control);
  - no volume slider in the now-playing bar;
  - connection indicator is a dot-only button with `aria-label`
    "Terhubung"/"Terputus", no visible text, and no "Antrean" button in top bar;
  - sidebar collapse toggle persists state in `localStorage`, restores it,
    condenses room identity and "Panggil Waitress" to icon controls, and the
    sidebar session summary block is absent;
  - compact catalog cards show cover, duration, title, channel, and action
    while origin room, play count, and "Tersimpan" badge are absent;
  - catalog search debounces (300 ms) and typing never calls `searchYouTube`;
  - explicit submit (button or Enter) calls `searchYouTube` and blurs the
    search input; debounced auto search does not blur it; editing during IME
    composition does not submit;
  - auto-calls YouTube when catalog is empty and a session is active; never
    calls it without `canControl`/session or for empty/invalid queries;
  - `video_id` dedupe renders no duplicate rows and cached items keep catalog
    actions; YouTube errors do not hide catalog results;
  - clearing the query resets YouTube results and returns to browse catalog;
  - queue overlay opens/closes from the handle and lists items;
  - connection dot reflects realtime status and has matching `aria-label`/`title`;
  - long-press on room identity opens the unpair confirm dialog and calls
    `onUnpair`;
  - controls disable when the active session ends;
  - "Panggil Waitress" appears only with an active session and is disabled
    when locked.
- **Portal Devices (vitest):** owner sees revoke buttons, confirmation calls
  `api.revokeDevice(roomId, 'tablet')`; cashier (no `devices.manage`) does not.
- **Local Server (phpunit):** catalog requires device auth; rejects invalid
  query params; pagination/default `per_page`/`has_more`; search by title;
  sort `recent` vs `plays`; only valid cache files (missing file / size
  mismatch excluded); metadata join (title, channel, room, duration, codec);
  new `playback_states` rows default to volume 100 and the data migration sets
  existing rows to volume 100.

## 8. Retheme Dashboard Operasional Modern (2026-12-19, event 95)

Retheme event 95 hanya mengubah kulit. Layout pada §3 tidak berubah saat event 95
(grid `sidebar/main/player`, sidebar 240px, top bar 64px, timer notch di tengah,
player bar bawah, panel antrean overlay). Perubahan event 95 hanya warna dan
bentuk: sidebar putih dengan garis kanan, tab aktif navy, kartu katalog putih di
atas `--kk-bg`, player bar putih dengan garis atas, notch pill putih dengan garis
dan bayangan, serta badge pill. Semua `data-testid`, aria, dan perilaku di
dokumen ini tetap berlaku, kecuali bagian yang diperbarui event 100 di §9.

## 9. Penyederhanaan UI Tablet (2026-12-20, event 100)

Keputusan owner item 100 menyederhanakan UI Tablet untuk pelanggan. Perubahan
tidak menyentuh Room Client Electron, Landing page, atau API di luar default
volume.

- **Tanpa tab Sesi:** `SessionTab` dihapus dan sidebar tidak lagi berisi
  navigasi tab; Katalog adalah satu-satunya tampilan utama. Banner warning sesi,
  tombol "Panggil Waitress" (hanya saat sesi aktif, nonaktif saat terkunci),
  banner kunci kasir, dan long-press identitas ruangan untuk unpair tetap ada.
- **Timer notch ringkas:** hanya hitung mundur dan badge status
  (`data-testid="room-countdown"`); tidak ada tombol, chevron, panel detail,
  atau tombol tutup. `SessionWarningBanner` tetap dirender.
- **Tanpa kontrol volume:** slider volume dihapus dari player bar beserta state
  dan prop terkait. Backend memakai volume default 100 (`PlaybackService`,
  fallback `Presented`, default kolom migrasi) dan migrasi data menyetel semua
  baris `playback_states` yang sudah ada ke volume 100.
- **Top bar ramping:** indikator koneksi hanya titik hijau (terhubung) atau
  merah (terputus) tanpa teks terlihat; tombol tetap dapat diklik untuk
  reconnect dengan `aria-label` "Terhubung"/"Terputus", `title`, `data-status`,
  live region, dan target sentuh ≥44 px. Tombol antrean di top bar dihapus;
  handle antrean di kanan tetap ada.
- **Strip pencarian:** form pencarian dipindah ke strip sendiri di bawah top
  bar dan di atas konten. Submit eksplisit (tombol "Cari" atau Enter)
  memanggil `blur()` pada input untuk menutup keyboard virtual; pencarian
  otomatis ber-debounce tidak memanggil `blur()`. Logika rate-limit/cooldown
  tidak berubah. Offset panel/handle antrean menyesuaikan tinggi top bar plus
  strip pencarian.
- **Sidebar dapat diciutkan:** tombol collapse/expand di sidebar. Mode ciut
  berupa rail ikon sempit: toggle tetap terlihat, identitas ruangan diringkas
  (ikon/inisial dengan tooltip/`aria-label`, long-press tetap unpair), dan
  "Panggil Waitress" menjadi tombol ikon dengan `aria-label`/`title` (hanya saat
  sesi aktif). Tanpa label teks terlihat saat ciut; target sentuh ≥44 px;
  `aria-expanded`/`aria-controls` dipakai. State disimpan di `localStorage`
  (`kk.tablet.sidebar.collapsed`, default terbuka). Ringkasan sesi sidebar
  ("Sesi aktif · N lagu di antrean") dihapus. Layout landscape dan portrait
  (`@media (max-width: 900px), (orientation: portrait)`) tetap rapi tanpa
  overflow.
- **Kartu katalog kompak:** kolom grid minimum lebih kecil, gap lebih rapat,
  padding/typografi/cover 16:9 lebih kecil. Kartu hanya menampilkan cover, badge
  durasi, judul (clamped), channel, dan tombol Putar/Antre (target sentuh ≥44
  px). Asal ruangan ("Terakhir di ..."/"Belum ada riwayat ruangan"), jumlah
  putar ("N× diputar"), dan badge "Tersimpan" dihapus.
- **Verifikasi:** `npm test`, `npm run typecheck`, `npm run lint`, dan
  `npm run build` dari `frontend/`; `php artisan test` di `local-server/`
  termasuk test default volume 100 dan migrasi data; audit `modern-web-guidance`
  sebelum pelaporan.
