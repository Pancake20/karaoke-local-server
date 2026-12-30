import { useCallback, useEffect, useId, useReducer, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent as ReactKeyboardEvent } from 'react';
import { ApiError, broadcastingAuthUrl, createRealtime, errorMessage } from '@karaoke/api-client';
import type { DeviceSession, RealtimeStatus } from '@karaoke/api-client';
import {
  activeQueue,
  buildPlaybackCommand,
  canControlPlayback,
  catalogPlayNow,
  initialRoomViewState,
  isTabletLocked,
  normalizeYouTubeUrl,
  playbackIsPlaying,
  roomViewReducer,
} from '@karaoke/shared';
import type {
  QueueItem,
  RoomCatalogItem,
  RoomState,
  YouTubeSearchResult,
} from '@karaoke/shared';
import {
  Alert,
  BillIcon,
  Button,
  ClockPlusIcon,
  FnbIcon,
  LoadingState,
  MusicCatalogIcon,
  QueueIcon,
  SearchIcon,
  SidebarToggleIcon,
  ThemeToggle,
  WaitressIcon,
  alertInfo,
  alertSuccess,
  confirmAction,
  swal,
  useInterval,
  useToast,
} from '@karaoke/ui';
import { api, env } from '../api';
import { BillAndOrdersPanel } from '../components/BillAndOrdersPanel';
import { CatalogTab } from '../components/CatalogTab';
import { ExtendReminderBanner, ExtendTimeModal } from '../components/ExtendTimeModal';
import { FnbOrderPanel } from '../components/FnbOrderPanel';
import { NowPlayingBar } from '../components/NowPlayingBar';
import { QueuePanel } from '../components/QueuePanel';
import { SessionWarningBanner, TimerNotch } from '../components/TimerNotch';
import { YouTubeResultsSection } from '../components/YouTubeResultsSection';
import { useRoomSearch } from '../hooks/useRoomSearch';

export interface RoomPageProps {
  deviceSession: DeviceSession;
  onUnpair: () => void;
  onReauthRequired: (message: string) => void;
}

const SIDEBAR_STORAGE_KEY = 'kk.tablet.sidebar.collapsed';
const LONG_PRESS_MS = 800;

function readSidebarCollapsed(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function writeSidebarCollapsed(collapsed: boolean): void {
  try {
    window.localStorage.setItem(SIDEBAR_STORAGE_KEY, collapsed ? '1' : '0');
  } catch {
    // Storage may be blocked (private mode or policy); the toggle still works for this session.
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function asRoomState(data: unknown): RoomState | null {
  if (!isRecord(data)) return null;
  if (!isRecord(data.room) || !isRecord(data.playback)) return null;
  if (typeof data.remaining_seconds !== 'number') return null;
  return data as unknown as RoomState;
}

function asSessionWarning(data: unknown): { remaining_seconds: number; message: string } | null {
  if (!isRecord(data)) return null;
  if (typeof data.remaining_seconds !== 'number') return null;
  return {
    remaining_seconds: data.remaining_seconds,
    message: typeof data.message === 'string' ? data.message : '',
  };
}

export function RoomPage({ deviceSession, onUnpair, onReauthRequired }: RoomPageProps) {
  const toast = useToast();
  const [view, dispatch] = useReducer(roomViewReducer, initialRoomViewState);
  const roomState = view.roomState;
  const [collapsed, setCollapsed] = useState(readSidebarCollapsed);
  const [activePanel, setActivePanel] = useState<'catalog' | 'fnb' | 'bill'>('catalog');
  const [extendModalOpen, setExtendModalOpen] = useState(false);
  const [queueOpen, setQueueOpen] = useState(false);
  const [realtimeStatus, setRealtimeStatus] = useState<RealtimeStatus>('stopped');
  const [realtimeKey, setRealtimeKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const searchInputId = useId();
  const searchErrorId = `${searchInputId}-error`;
  const sidebarId = useId();

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressTriggered = useRef(false);

  const handleAuthFailure = useCallback(
    (caught: unknown): boolean => {
      if (caught instanceof ApiError && (caught.isUnauthenticated || caught.isForbidden)) {
        onReauthRequired(errorMessage(caught));
        return true;
      }
      return false;
    },
    [onReauthRequired],
  );

  const applyState = useCallback((state: RoomState) => {
    dispatch({ type: 'state', state, nowMs: Date.now() });
    setLoadError(null);
  }, []);

  const refresh = useCallback(async (): Promise<void> => {
    try {
      const state = await api.getRoomState();
      applyState(state);
    } catch (caught) {
      if (!handleAuthFailure(caught)) setLoadError(caught);
    } finally {
      setLoading(false);
    }
  }, [applyState, handleAuthFailure]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    const token = api.getToken();
    if (!token) {
      setRealtimeStatus('stopped');
      return;
    }
    const client = createRealtime({
      wsUrl: env.localWsUrl,
      appKey: env.reverbAppKey,
      authUrl: broadcastingAuthUrl(env.localApiUrl),
      token,
      channels: [`room.${deviceSession.roomId}`],
      onStatus: setRealtimeStatus,
      onEvent: (event) => {
        if (event.event === 'room.state') {
          const next = asRoomState(event.data);
          if (next) applyState(next);
          return;
        }
        if (event.event === 'session.warning') {
          const warning = asSessionWarning(event.data);
          if (warning) {
            dispatch({
              type: 'warning',
              remainingSeconds: warning.remaining_seconds,
              message: warning.message,
            });
          }
          return;
        }
        if (event.event === 'fnb.order.changed' || event.event === 'extension.request.changed') {
          void refresh();
        }
      },
    });
    client.start();
    return () => client.stop();
  }, [deviceSession.roomId, applyState, refresh, realtimeKey]);

  useInterval(() => void refresh(), realtimeStatus === 'connected' ? 30000 : 5000);

  const session =
    roomState?.session && roomState.session.status === 'active' ? roomState.session : null;
  const playback = roomState?.playback ?? null;
  const pendingExtReq = roomState?.pending_extension_request ?? null;
  const latestExtReq = roomState?.latest_extension_request ?? null;
  const sessionBill = roomState?.session_bill ?? null;
  const activeOrdersBadge =
    (roomState?.active_fnb_orders_count ?? sessionBill?.active_orders_count ?? 0) +
    (pendingExtReq ? 1 : 0);

  useEffect(() => {
    if (!session && activePanel !== 'catalog') {
      setActivePanel('catalog');
      setExtendModalOpen(false);
    }
  }, [session, activePanel]);

  const locked = isTabletLocked(roomState);
  const canControl = canControlPlayback(roomState);
  const queue = roomState ? activeQueue(roomState.queue) : [];
  const roomName = roomState?.room.name ?? deviceSession.roomName;
  const roomInitial = roomName.trim().charAt(0).toUpperCase() || '?';
  const siteLabel = roomState?.license
    ? `${roomState.license.site_name} · ${roomState.license.site_code}`
    : deviceSession.siteName;
  const connected = realtimeStatus === 'connected' || realtimeStatus === 'polling';

  const search = useRoomSearch({
    ready: roomState !== null,
    canControl,
    hasActiveSession: session !== null,
    onAuthFailure: handleAuthFailure,
  });

  const toggleSidebar = () => {
    setCollapsed((previous) => {
      const next = !previous;
      writeSidebarCollapsed(next);
      return next;
    });
  };

  const handleSearchSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    search.submit();
    searchInputRef.current?.blur();
  };

  const handleSearchKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' && (event.nativeEvent.isComposing || event.keyCode === 229)) {
      event.preventDefault();
    }
  };

  const runControl = useCallback(
    async (key: string, action: () => Promise<unknown>): Promise<boolean> => {
      if (!canControlPlayback(roomState)) return false;
      setActionBusy(key);
      try {
        await action();
        await refresh();
        return true;
      } catch (caught) {
        if (!handleAuthFailure(caught)) toast.notify(errorMessage(caught), 'error');
        return false;
      } finally {
        setActionBusy(null);
      }
    },
    [roomState, refresh, handleAuthFailure, toast],
  );

  const handleTogglePlay = useCallback(() => {
    if (!playback) return;
    const action = playbackIsPlaying(playback) ? 'pause' : 'play';
    void runControl('playback', () =>
      api.sendPlaybackCommand(buildPlaybackCommand(action)),
    );
  }, [playback, runControl]);

  const handleSkip = useCallback(() => {
    void runControl('skip', () => api.sendPlaybackCommand(buildPlaybackCommand('skip')));
  }, [runControl]);

  const handleCatalogAction = useCallback(
    async (item: RoomCatalogItem) => {
      const playNow = catalogPlayNow(playback);
      const ok = await runControl(`catalog-${item.video_id}`, async () => {
        await api.enqueueSong({
          youtube_url: normalizeYouTubeUrl(item.video_id),
          title: item.title,
          channel_title: item.channel_title || undefined,
        });
        if (playNow) {
          await api.sendPlaybackCommand(
            buildPlaybackCommand('play', { video_id: item.video_id }),
          );
        }
      });
      if (ok) {
        toast.notify(
          playNow
            ? `"${item.title}" sedang diputar.`
            : `"${item.title}" ditambahkan ke antrean.`,
          'success',
        );
      }
    },
    [playback, runControl, toast],
  );

  const handleAddResult = useCallback(
    async (result: YouTubeSearchResult) => {
      const ok = await runControl(`add-${result.video_id}`, () =>
        api.enqueueSong({
          youtube_url: result.youtube_url,
          title: result.title,
          channel_title: result.channel_title || undefined,
        }),
      );
      if (ok) toast.notify(`"${result.title}" ditambahkan ke antrean.`, 'success');
    },
    [runControl, toast],
  );

  const handleRemoveItem = useCallback(
    async (item: QueueItem) => {
      const ok = await runControl(`remove-${item.id}`, () => api.removeQueueItem(item.id));
      if (ok) toast.notify('Lagu dihapus dari antrean.', 'success');
    },
    [runControl, toast],
  );

  const openUnpairDialog = useCallback(async () => {
    const confirmed = await confirmAction({
      title: 'Lepas tablet dari ruangan?',
      text: `Tablet ini akan dilepas dari ${roomName}. Untuk memasang kembali atau pindah ruangan, minta kasir membuat kode pairing baru.`,
      confirmLabel: 'Lepas Tablet',
      cancelLabel: 'Batal',
      danger: true,
    });
    if (confirmed) {
      onUnpair();
    }
  }, [roomName, onUnpair]);

  const openWaitressDialog = useCallback(() => {
    if (!session || locked) return;
    void (async () => {
      const result = await swal.fire({
        icon: 'question',
        title: 'Panggil Waitress?',
        text: `Panggil waitress ke Room ${roomName}?`,
        showCancelButton: true,
        confirmButtonText: 'Panggil',
        cancelButtonText: 'Batal',
        showLoaderOnConfirm: true,
        allowOutsideClick: () => !swal.isLoading(),
        preConfirm: async () => {
          try {
            return await api.callWaitress();
          } catch (caught) {
            if (handleAuthFailure(caught)) {
              swal.close();
              return false;
            }
            swal.showValidationMessage(errorMessage(caught));
            return false;
          }
        },
      });
      if (result.isConfirmed && result.value) {
        const call = result.value as { already_pending?: boolean };
        if (call.already_pending) {
          void alertInfo('Waitress sudah dipanggil.');
        } else {
          void alertSuccess('Waitress dipanggil.');
        }
      }
    })();
  }, [session, locked, roomName, handleAuthFailure]);

  const handleReconnect = useCallback(() => {
    setRealtimeStatus('connecting');
    setRealtimeKey((key) => key + 1);
    void refresh();
  }, [refresh]);

  const cancelLongPress = useCallback(() => {
    if (longPressTimer.current !== null) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  }, []);

  useEffect(() => () => cancelLongPress(), [cancelLongPress]);

  const startLongPress = () => {
    cancelLongPress();
    longPressTriggered.current = false;
    longPressTimer.current = setTimeout(() => {
      longPressTimer.current = null;
      longPressTriggered.current = true;
      void openUnpairDialog();
    }, LONG_PRESS_MS);
  };

  const handleIdentityClick = () => {
    if (longPressTriggered.current) {
      longPressTriggered.current = false;
      return;
    }
    toast.notify('Tahan lama nama ruangan untuk melepas tablet.', 'info');
  };

  const handleIdentityKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.repeat) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      cancelLongPress();
      void openUnpairDialog();
    }
  };

  const toggleLabel = collapsed ? 'Buka sidebar' : 'Ciutkan sidebar';

  return (
    <div className={`kk-tablet-app${collapsed ? ' kk-tablet-app-collapsed' : ''}`}>
      <aside className="kk-tablet-sidebar" id={sidebarId}>
        <button
          type="button"
          className="kk-tablet-sidebar-toggle kk-touch-btn"
          aria-expanded={!collapsed}
          aria-controls={sidebarId}
          aria-label={toggleLabel}
          title={toggleLabel}
          onClick={toggleSidebar}
        >
          <SidebarToggleIcon collapsed={collapsed} />
          {collapsed ? null : <span>Ciutkan</span>}
        </button>

        <div className="kk-tablet-brand">
          <button
            type="button"
            className="kk-tablet-room-identity"
            aria-label={`${roomName}. Tahan lama untuk melepas tablet.`}
            title={collapsed ? roomName : undefined}
            onPointerDown={startLongPress}
            onPointerUp={cancelLongPress}
            onPointerLeave={cancelLongPress}
            onPointerCancel={cancelLongPress}
            onContextMenu={(event) => event.preventDefault()}
            onKeyDown={handleIdentityKeyDown}
            onClick={handleIdentityClick}
          >
            {collapsed ? (
              <span className="kk-tablet-room-initial" aria-hidden="true">
                {roomInitial}
              </span>
            ) : (
              <>
                <span className="kk-tablet-room-name">{roomName}</span>
                <span className="kk-tablet-room-site">{siteLabel}</span>
              </>
            )}
          </button>
          {collapsed ? null : (
            <span className="kk-tablet-room-hint" aria-hidden="true">
              Tahan lama untuk melepas
            </span>
          )}
        </div>

        {session ? (
          <>
            <div className="kk-tablet-nav" role="group" aria-label="Menu ruangan">
              <button
                type="button"
                className={`kk-tablet-nav-btn kk-touch-btn${activePanel === 'catalog' ? ' kk-tablet-nav-btn-active' : ''}`}
                aria-label="Lagu"
                title={collapsed ? 'Lagu' : undefined}
                aria-pressed={activePanel === 'catalog'}
                onClick={() => setActivePanel('catalog')}
              >
                <MusicCatalogIcon />
                {collapsed ? null : <span>Lagu</span>}
              </button>

              <button
                type="button"
                className={`kk-tablet-nav-btn kk-touch-btn${activePanel === 'fnb' ? ' kk-tablet-nav-btn-active' : ''}`}
                aria-label="Menu F&B"
                title={locked ? 'Tablet dikunci oleh kasir.' : 'Pesan makanan dan minuman'}
                aria-pressed={activePanel === 'fnb'}
                disabled={locked}
                onClick={() => setActivePanel('fnb')}
              >
                <FnbIcon />
                {collapsed ? null : <span>Menu F&amp;B</span>}
              </button>

              <button
                type="button"
                className={`kk-tablet-nav-btn kk-touch-btn${activePanel === 'bill' ? ' kk-tablet-nav-btn-active' : ''}`}
                aria-label={
                  activeOrdersBadge > 0
                    ? `Tagihan dan Pesanan (${activeOrdersBadge} aktif)`
                    : 'Tagihan dan Pesanan'
                }
                title={collapsed ? 'Tagihan & Pesanan' : undefined}
                aria-pressed={activePanel === 'bill'}
                onClick={() => setActivePanel('bill')}
              >
                <BillIcon />
                {collapsed ? null : <span>Tagihan &amp; Pesanan</span>}
                {activeOrdersBadge > 0 ? (
                  <span className="kk-tablet-nav-badge" data-testid="tablet-orders-badge">
                    {activeOrdersBadge}
                  </span>
                ) : null}
              </button>

              <button
                type="button"
                className="kk-tablet-nav-btn kk-touch-btn"
                aria-label="Tambah Waktu"
                title={
                  locked
                    ? 'Tablet dikunci oleh kasir.'
                    : pendingExtReq
                      ? 'Menunggu konfirmasi tambah waktu dari kasir.'
                      : 'Ajukan tambahan waktu sesi'
                }
                disabled={locked}
                onClick={() => setExtendModalOpen(true)}
              >
                <ClockPlusIcon />
                {collapsed ? null : <span>{pendingExtReq ? 'Menunggu Waktu' : 'Tambah Waktu'}</span>}
              </button>
            </div>

            <Button
              variant="secondary"
              className="kk-waitress-btn kk-tablet-waitress kk-touch-btn"
              onClick={openWaitressDialog}
              disabled={locked}
              aria-label="Panggil Waitress"
              title={locked ? 'Tablet dikunci oleh kasir.' : 'Panggil waitress ke ruangan ini.'}
            >
              <WaitressIcon />
              {collapsed ? null : <span>Panggil Waitress</span>}
            </Button>
          </>
        ) : null}
      </aside>

      <main className="kk-tablet-main">
        <header className="kk-tablet-topbar">
          <h1 className="kk-sr-only">Katalog</h1>
          <TimerNotch
            session={session}
            remainingSeconds={roomState?.remaining_seconds ?? 0}
            serverTime={roomState?.server_time ?? null}
            warningMessage={view.warningMessage}
          />

          <div className="kk-tablet-topbar-actions">
            <ThemeToggle />
            <div
              className="kk-connection"
              role="status"
              aria-live="assertive"
              aria-atomic="true"
            >
              <button
                type="button"
                className={`kk-connection-btn${connected ? ' kk-connection-on' : ' kk-connection-off'}`}
                aria-label={connected ? 'Terhubung' : 'Terputus'}
                title={
                  connected
                    ? 'Koneksi realtime aktif. Ketuk untuk menyegarkan.'
                    : 'Koneksi terputus. Ketuk untuk mencoba lagi.'
                }
                data-status={realtimeStatus}
                onClick={handleReconnect}
              >
                <span className="kk-connection-dot" aria-hidden="true" />
              </button>
              <span className="kk-sr-only">{connected ? 'Terhubung' : 'Terputus'}</span>
            </div>
          </div>
        </header>

        {activePanel === 'catalog' ? (
          <div className="kk-tablet-search-strip">
            <form
              className="kk-search-form"
              role="search"
              aria-label="Pencarian lagu"
              onSubmit={handleSearchSubmit}
              noValidate
            >
              <label className="kk-sr-only" htmlFor={searchInputId}>
                Cari lagu
              </label>
              <div className="kk-search-row">
                <input
                  ref={searchInputRef}
                  id={searchInputId}
                  type="search"
                  name="q"
                  className="kk-input kk-search-input"
                  value={search.input}
                  onChange={(event) => search.setInput(event.target.value)}
                  onKeyDown={handleSearchKeyDown}
                  placeholder="Cari lagu, penyanyi, atau kata kunci"
                  maxLength={100}
                  enterKeyHint="search"
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  disabled={!canControl}
                  aria-invalid={search.queryError ? 'true' : undefined}
                  aria-describedby={search.queryError ? searchErrorId : undefined}
                />
                <Button
                  type="submit"
                  variant="primary"
                  className="kk-search-submit kk-touch-btn"
                  disabled={!canControl || search.youtube.cooldownSeconds > 0}
                >
                  <SearchIcon />
                  <span>Cari</span>
                </Button>
              </div>
              {search.youtube.cooldownSeconds > 0 ? (
                <p className="kk-search-error" role="status">
                  Coba lagi dalam {search.youtube.cooldownSeconds} detik.
                </p>
              ) : null}
              {search.queryError ? (
                <p id={searchErrorId} className="kk-search-error" role="alert">
                  {search.queryError}
                </p>
              ) : null}
            </form>
          </div>
        ) : null}

        <div className="kk-tablet-stage">
          <SessionWarningBanner
            session={session}
            remainingSeconds={roomState?.remaining_seconds ?? 0}
            serverTime={roomState?.server_time ?? null}
            warningMessage={view.warningMessage}
          />

          <ExtendReminderBanner
            session={session}
            remainingSeconds={roomState?.remaining_seconds ?? 0}
            serverTime={roomState?.server_time ?? null}
            locked={locked}
            hasPendingRequest={Boolean(pendingExtReq)}
            onOpenExtend={() => setExtendModalOpen(true)}
          />

          {locked ? (
            <div className="kk-lock-banner" role="status">
              Tablet dikunci oleh kasir. Kontrol lagu dan antrean dinonaktifkan sementara.
            </div>
          ) : null}

          <div className="kk-tablet-content">
            {loading && !roomState ? <LoadingState label="Memuat status ruangan…" /> : null}

            {loadError && !roomState ? (
              <Alert
                tone="danger"
                title="Gagal memuat status ruangan"
                actions={
                  <Button size="sm" variant="secondary" onClick={() => void refresh()}>
                    Coba lagi
                  </Button>
                }
              >
                {errorMessage(loadError)}
              </Alert>
            ) : null}

            {roomState ? (
              <>
                {!locked && !canControl ? (
                  <Alert tone="info" title="Menunggu sesi dimulai">
                    Minta kasir untuk memulai sesi karaoke di ruangan ini agar Anda dapat mencari
                    dan memilih lagu.
                  </Alert>
                ) : null}

                {activePanel === 'fnb' && session ? (
                  <div className="kk-tab-panel">
                    <FnbOrderPanel
                      canOrder={canControl}
                      onAuthFailure={handleAuthFailure}
                      onOrderCreated={() => void refresh()}
                    />
                  </div>
                ) : activePanel === 'bill' && session ? (
                  <div className="kk-tab-panel">
                    <BillAndOrdersPanel
                      bill={sessionBill}
                      latestExtensionRequest={latestExtReq}
                      canControl={canControl}
                      onOpenFnb={() => setActivePanel('fnb')}
                      onOpenExtend={() => setExtendModalOpen(true)}
                      onRefresh={() => void refresh()}
                    />
                  </div>
                ) : (
                  <div className="kk-tab-panel">
                    <CatalogTab
                      query={search.debouncedQuery}
                      items={search.catalog.items}
                      meta={search.catalog.meta}
                      loading={search.catalog.loading}
                      loadingMore={search.catalog.loadingMore}
                      error={search.catalog.error}
                      sort={search.sort}
                      onSortChange={search.setSort}
                      onLoadMore={search.loadMore}
                      onRetry={search.retryCatalog}
                      playback={playback}
                      canControl={canControl}
                      actionBusy={actionBusy}
                      onAction={handleCatalogAction}
                    />
                    <YouTubeResultsSection
                      visible={search.youtube.visible}
                      searching={search.youtube.searching}
                      error={search.youtube.error}
                      results={search.youtube.results}
                      excludedVideoIds={search.catalogVideoIds}
                      canControl={canControl}
                      actionBusy={actionBusy}
                      cooldownSeconds={search.youtube.cooldownSeconds}
                      onAddResult={handleAddResult}
                      onRetry={search.retryYouTube}
                    />
                  </div>
                )}
              </>
            ) : null}
          </div>

          <QueuePanel
            open={queueOpen}
            onOpenChange={setQueueOpen}
            items={queue}
            playback={playback}
            canControl={canControl}
            actionBusy={actionBusy}
            onRemove={handleRemoveItem}
          />

          <button
            type="button"
            className="kk-queue-handle"
            aria-label={`Buka antrean (${queue.length} lagu)`}
            aria-expanded={queueOpen}
            aria-controls="kk-queue-panel"
            onClick={() => setQueueOpen((open) => !open)}
            onPointerEnter={(event) => {
              if (event.pointerType === 'mouse') setQueueOpen(true);
            }}
          >
            <QueueIcon />
            <span className="kk-queue-handle-count">{queue.length}</span>
          </button>
        </div>
      </main>

      <NowPlayingBar
        playback={playback}
        serverTime={roomState?.server_time ?? null}
        canControl={canControl}
        actionBusy={actionBusy}
        onTogglePlay={handleTogglePlay}
        onSkip={handleSkip}
      />

      {session ? (
        <ExtendTimeModal
          open={extendModalOpen}
          roomName={roomName}
          session={session}
          pendingRequest={pendingExtReq}
          onClose={() => setExtendModalOpen(false)}
          onSubmitted={() => void refresh()}
          onAuthFailure={handleAuthFailure}
        />
      ) : null}
    </div>
  );
}
