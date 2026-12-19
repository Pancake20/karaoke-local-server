# Tablet Webapp Redesign - Spotify-like Media Player

**Date:** 2026-12-18 · **Event:** owner item 81, updated by item 86 · **API:** `docs/API_CONTRACT.md` v1.3.0
**Scope:** `frontend/apps/tablet`, `frontend/packages/ui` (tablet styles), shared
types/client, and the additive Local Server catalog endpoint.

## 1. Goals

- Replace the long single-column tablet form with a landscape-first media-player
  layout that keeps playback, queue, and the session timer reachable at all times.
- Make the server-side cache the primary way to find a song: a site-wide catalog
  of cached songs with search, sort, and server-side pagination.
- Merge catalog and YouTube keyword search into **one search field in the top
  bar** (item 86). Catalog results render first ("Tersimpan"); YouTube results
  render below them ("Hasil dari YouTube"), deduplicated by `video_id`. The
  separate **Temukan Lagu** tab and the YouTube URL input are removed from the
  tablet.
- Centre the session `TimerNotch` in the top bar so the countdown stays visible
  while content scrolls; its details panel overlays content instead of pushing
  layout, and session warning/expired alerts render as a banner below the top bar.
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
┌───────────────┬──────────────────────────────────────────────────────────┐
│ Room identity │ Topbar: [Cari lagu…][Cari]  ┌timer┐  [Terhubung][Antrean]│
│ (long-press   ├──────────────────────────────────────────────────────────┤
│  to unpair)   │  lock banner / session warning banner (when any)          │
│               │                                                           │
│ Katalog       │   main content (scrolls independently)                   │
│ Sesi          │   Katalog results ("Tersimpan")                            │
│               │   Hasil dari YouTube                                       │
│               │                                            ┌────────────┐ │
│ Session brief │                                            │  Antrean   │ │
├───────────────┴────────────────────────────────────────────┤  overlay   │ │
│  ┌─────┐  Judul lagu            Posisi 00:42  [Jeda][Lewati]│  (kanan)  │ │
│  │cover│  progress bar         volume slider   [Diputar]    └────────────┘ │
└───────────────────────────────────────────────────────────────────────────┘
```

### Shell (`RoomPage`)

- CSS grid: `240px` sidebar + flexible main area, with the now-playing bar as a
  full-width bottom row (`height: 100dvh`). Main content scrolls independently.
- **Sidebar:** room name, site identity, tab navigation (Katalog, Sesi), and a
  compact session summary (status, queue count). The room identity block is the
  long-press target for unpairing.
- **Top bar (three zones):** left = single search form (`role="search"`, label
  "Cari lagu", placeholder "Cari lagu, penyanyi, atau kata kunci", submit button
  "Cari" with icon, touch target ≥44 px); centre = `TimerNotch`; right =
  connection status "Terhubung"/"Terputus" and "Antrean" button. The old tab
  title is removed. On narrow/portrait screens the top bar may wrap to a second
  row inside the header, keeping timer and buttons visible with an adequate
  input width. No overflow/cut-off at 1024×600, 1280×800, 1440×900, and
  768×1024 portrait.
- **Timer notch:** centred in the top bar, above all content, visible while the
  main area scrolls. Shows the live countdown + session status
  (`data-testid="room-countdown"`, `aria-expanded`/`aria-controls`). Tapping
  expands details (`data-testid="timer-notch-details"`: package duration,
  scheduled end time, rate per hour, progress) as an overlay above content
  (does not push layout, closable). Warning/expired messages render as an alert
  banner below the top bar (outside `.kk-notch-wrap`) so the top bar height does
  not grow; there is no second notch below the top bar. The cashier lock banner
  (`kk-lock-banner`, `role="status"`) stays at the top of the main area.
- **Bottom now-playing bar:** always rendered. Cover, title, live position text
  (`Posisi mm:ss`), progress bar (uses `PlaybackState.duration_seconds` when
  available), Play/Pause, Skip, volume slider, and status badge. When
  `confirmed_at` is null while playing, the badge shows "Menyiapkan lagu…" and
  the position is frozen (shared `computeLivePositionSeconds`).
- **Queue overlay:** fixed on the right above the now-playing bar; slides with
  `transform: translateX(...)` + `opacity` and never pushes layout. Opens on
  hover for fine pointers and on tap/click (handle or topbar button) on touch.
  Lists queue items with cover, position, status, and remove action. Closed
  state uses `aria-hidden` + `inert`.
- **Connection status:** button showing "Terhubung" or "Terputus". Connected
  covers realtime `connected` and polling fallback; disconnected shows the retry
  affordance. Tapping forces a state refresh and restarts the realtime client.
  It replaces the old "Muat ulang" and "Lepas Tablet" buttons.

### Search (top bar, merged catalog + YouTube)

- **Input & state:** the single search field lives in the top bar and is driven
  by `RoomPage` state. Typing debounces 300 ms and calls
  `GET /room/catalog?q=…&page=1&per_page=24&sort=…` with `AbortController`; it
  never calls YouTube per keystroke. Typing a non-empty query while on the Sesi
  tab switches to the Katalog tab. Clearing the query clears YouTube results,
  resets the YouTube request, and returns to the browse catalog (no `q`).
- **Catalog first:** catalog results render as the responsive card grid, each
  card carrying a "Tersimpan" badge/label, with sort (`Terbaru` = `recent`,
  `Terpopuler` = `plays`) and "Muat lagi" (`meta.has_more`) scoped to the
  catalog section. Card content and catalog actions are unchanged.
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

### Tabs

- **Katalog (default):** search results driven by the top-bar field, sort
  selector (`Terbaru` = `recent`, `Terpopuler` = `plays`), responsive card grid,
  and a "Muat lagi" button driven by `meta.has_more`. Each card shows cover,
  title, channel, duration, origin room ("Terakhir di …"), play count,
  "Tersimpan" label, and the contextual action button. The YouTube results
  section appears below the catalog section when a search has been submitted or
  auto-triggered.
- **Sesi:** session details, live countdown/progress, lock state, and a hint
  that long-pressing the room identity unpairs the tablet.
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
- Catalog search (from the top-bar field) is debounced (300 ms) and aborts stale
  requests with `AbortController`; YouTube search only runs on explicit submit or
  automatic catalog-empty fallback (active session + valid query) and aborts
  superseded requests too.
- The top-bar search results/loading summary uses a concise `aria-live` region;
  YouTube errors are announced inline, and results/loading do not shift layout.
- Top-bar responsive wrapping keeps the search input usable, the centred timer
  notch visible, and all top-bar touch targets ≥44 px without clipping or
  overflow on 1024×600, 1280×800, 1440×900, and 768×1024 portrait.
- Animations use `transform`/`opacity` only; global
  `prefers-reduced-motion: reduce` rule is respected.
- Touch targets ≥44 px; visible keyboard focus; semantic buttons; `aria-label`
  on icon-only/range controls; `aria-expanded`/`aria-controls` on the queue
  handle and notch; live status regions for connection and warnings.
- Contrast uses existing tokens: dark sidebar/now-playing bar with light text
  (`#fcf8ef` on `#231c18`) and light catalog surface with dark text.
- Portrait/narrow screens: sidebar becomes a horizontal top navigation and the
  catalog grid drops to two columns; the now-playing bar and timer notch remain.

## 7. Test plan

- **Tablet (vitest + Testing Library):**
  - renders catalog items and live playback position;
  - catalog button label "Putar" when idle/ended/no item vs "Antre" when
    playing/paused; "Putar" enqueues then sends `play` with `video_id`, "Antre"
    only enqueues;
  - "Menyiapkan lagu…" freezes position while `confirmed_at` is null;
  - sidebar tabs are only Katalog and Sesi; search field lives in the top bar;
  - timer notch stays in the top bar, shows countdown and opens details on tap;
  - catalog search debounces (300 ms) and typing never calls `searchYouTube`;
  - explicit submit calls `searchYouTube`; auto-calls it when catalog is empty
    and a session is active; never calls it without `canControl`/session or for
    empty/invalid queries;
  - `video_id` dedupe renders no duplicate rows and cached items keep catalog
    actions; YouTube errors do not hide catalog results;
  - clearing the query resets YouTube results and returns to browse catalog;
  - queue overlay opens/closes from the handle and lists items;
  - connection status shows "Terhubung"/"Terputus" from realtime status;
  - long-press on room identity opens the unpair confirm dialog and calls
    `onUnpair`;
  - controls disable when the active session ends.
- **Portal Devices (vitest):** owner sees revoke buttons, confirmation calls
  `api.revokeDevice(roomId, 'tablet')`; cashier (no `devices.manage`) does not.
- **Local Server (phpunit):** catalog requires device auth; rejects invalid
  query params; pagination/default `per_page`/`has_more`; search by title;
  sort `recent` vs `plays`; only valid cache files (missing file / size
  mismatch excluded); metadata join (title, channel, room, duration, codec).

## 8. Retheme Dashboard Operasional Modern (2026-12-19, event 95)

Retheme event 95 hanya mengubah kulit. Layout pada §3 tidak berubah: grid
`sidebar/main/player`, sidebar 240px, top bar 64px, timer notch di tengah, player bar
bawah, dan panel antrean overlay tetap sama. Perubahan hanya warna dan bentuk: sidebar
putih dengan garis kanan, tab aktif navy, kartu katalog putih di atas `--kk-bg`, player
bar putih dengan garis atas, notch pill putih dengan garis dan bayangan, serta badge
pill. Semua `data-testid`, aria, dan perilaku di dokumen ini tetap berlaku.
