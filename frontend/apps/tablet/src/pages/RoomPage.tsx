import { useCallback, useEffect, useId, useReducer, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent as ReactKeyboardEvent } from 'react';
import { ApiError, broadcastingAuthUrl, createRealtime, errorMessage } from '@karaoke/api-client';
import type { DeviceSession, RealtimeStatus } from '@karaoke/api-client';
import {
  activeQueue,
  buildPlaybackCommand,
  canControlPlayback,
  catalogPlayNow,
  clampVolume,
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
  Button,
  ConfirmDialog,
  LoadingState,
  QueueIcon,
  SearchIcon,
  WaitressIcon,
  useInterval,
  useToast,
} from '@karaoke/ui';
import { api, env } from '../api';
import { CatalogTab } from '../components/CatalogTab';
import { NowPlayingBar } from '../components/NowPlayingBar';
import { QueuePanel } from '../components/QueuePanel';
import { SessionTab } from '../components/SessionTab';
import { SessionWarningBanner, TimerNotch } from '../components/TimerNotch';
import { YouTubeResultsSection } from '../components/YouTubeResultsSection';
import { useRoomSearch } from '../hooks/useRoomSearch';

export interface RoomPageProps {
  deviceSession: DeviceSession;
  onUnpair: () => void;
  onReauthRequired: (message: string) => void;
}

type TabletTab = 'catalog' | 'session';

const TAB_LABELS: Record<TabletTab, string> = {
  catalog: 'Katalog',
  session: 'Sesi',
};

const TABS: readonly TabletTab[] = ['catalog', 'session'];
const LONG_PRESS_MS = 800;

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
  const [tab, setTab] = useState<TabletTab>('catalog');
  const [queueOpen, setQueueOpen] = useState(false);
  const [realtimeStatus, setRealtimeStatus] = useState<RealtimeStatus>('stopped');
  const [realtimeKey, setRealtimeKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [unpairOpen, setUnpairOpen] = useState(false);
  const [waitressOpen, setWaitressOpen] = useState(false);
  const [waitressBusy, setWaitressBusy] = useState(false);
  const [waitressError, setWaitressError] = useState<string | null>(null);
  const [volumeDraft, setVolumeDraft] = useState<number | null>(null);
  const searchInputId = useId();
  const searchErrorId = `${searchInputId}-error`;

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
        }
      },
    });
    client.start();
    return () => client.stop();
  }, [deviceSession.roomId, applyState, realtimeKey]);

  useInterval(() => void refresh(), realtimeStatus === 'connected' ? 30000 : 5000);

  const session =
    roomState?.session && roomState.session.status === 'active' ? roomState.session : null;
  const playback = roomState?.playback ?? null;
  const serverVolume = playback ? clampVolume(playback.volume) : 0;
  const volume = volumeDraft ?? serverVolume;

  useEffect(() => {
    setVolumeDraft(null);
  }, [serverVolume]);

  const locked = isTabletLocked(roomState);
  const canControl = canControlPlayback(roomState);
  const queue = roomState ? activeQueue(roomState.queue) : [];
  const roomName = roomState?.room.name ?? deviceSession.roomName;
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

  const handleSearchInputChange = (value: string) => {
    if (value.trim() !== '' && tab === 'session') setTab('catalog');
    search.setInput(value);
  };

  const handleSearchSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (tab === 'session' && search.input.trim() !== '') setTab('catalog');
    search.submit();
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

  const commitVolume = useCallback(async () => {
    if (
      volumeDraft === null ||
      volumeDraft === serverVolume ||
      !canControlPlayback(roomState)
    ) {
      setVolumeDraft(null);
      return;
    }
    const value = clampVolume(volumeDraft);
    const ok = await runControl('volume', () =>
      api.sendPlaybackCommand(buildPlaybackCommand('volume', { volume: value })),
    );
    if (ok) setVolumeDraft(null);
  }, [volumeDraft, serverVolume, roomState, runControl]);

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

  const openWaitressDialog = useCallback(() => {
    if (!session || locked) return;
    setWaitressError(null);
    setWaitressOpen(true);
  }, [session, locked]);

  const handleCallWaitress = useCallback(async () => {
    if (waitressBusy) return;
    setWaitressBusy(true);
    setWaitressError(null);
    try {
      const call = await api.callWaitress();
      setWaitressOpen(false);
      toast.notify(
        call.already_pending ? 'Waitress sudah dipanggil.' : 'Waitress dipanggil.',
        call.already_pending ? 'info' : 'success',
      );
    } catch (caught) {
      if (!handleAuthFailure(caught)) setWaitressError(errorMessage(caught));
    } finally {
      setWaitressBusy(false);
    }
  }, [waitressBusy, toast, handleAuthFailure]);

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
      setUnpairOpen(true);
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
      setUnpairOpen(true);
    }
  };

  return (
    <div className="kk-tablet-app">
      <aside className="kk-tablet-sidebar">
        <div className="kk-tablet-brand">
          <button
            type="button"
            className="kk-tablet-room-identity"
            aria-label={`${roomName}. Tahan lama untuk melepas tablet.`}
            onPointerDown={startLongPress}
            onPointerUp={cancelLongPress}
            onPointerLeave={cancelLongPress}
            onPointerCancel={cancelLongPress}
            onContextMenu={(event) => event.preventDefault()}
            onKeyDown={handleIdentityKeyDown}
            onClick={handleIdentityClick}
          >
            <span className="kk-tablet-room-name">{roomName}</span>
            <span className="kk-tablet-room-site">{siteLabel}</span>
          </button>
          <span className="kk-tablet-room-hint" aria-hidden="true">
            Tahan lama untuk melepas
          </span>
        </div>

        <nav className="kk-tablet-nav" aria-label="Navigasi tablet">
          {TABS.map((key) => (
            <button
              key={key}
              type="button"
              className={`kk-tablet-nav-link${tab === key ? ' kk-tablet-nav-link-active' : ''}`}
              aria-current={tab === key ? 'page' : undefined}
              onClick={() => setTab(key)}
            >
              {TAB_LABELS[key]}
            </button>
          ))}
        </nav>

        {session ? (
          <Button
            variant="secondary"
            className="kk-waitress-btn kk-tablet-waitress kk-touch-btn"
            onClick={openWaitressDialog}
            disabled={locked}
            title={
              locked ? 'Tablet dikunci oleh kasir.' : 'Panggil waitress ke ruangan ini.'
            }
          >
            <WaitressIcon />
            <span>Panggil Waitress</span>
          </Button>
        ) : null}

        <div className="kk-tablet-session-brief">
          <p className="kk-tablet-brief-label">Sesi</p>
          <p className="kk-tablet-brief-value">
            {session ? 'Sesi aktif' : 'Belum ada sesi'}
          </p>
          <p className="kk-tablet-brief-meta">{queue.length} lagu di antrean</p>
        </div>
      </aside>

      <main className="kk-tablet-main">
        <header className="kk-tablet-topbar">
          <h1 className="kk-sr-only">{TAB_LABELS[tab]}</h1>
          <form
            className="kk-topbar-search"
            role="search"
            aria-label="Pencarian lagu"
            onSubmit={handleSearchSubmit}
            noValidate
          >
            <label className="kk-sr-only" htmlFor={searchInputId}>
              Cari lagu
            </label>
            <div className="kk-topbar-search-row">
              <input
                id={searchInputId}
                type="search"
                name="q"
                className="kk-input kk-topbar-search-input"
                value={search.input}
                onChange={(event) => handleSearchInputChange(event.target.value)}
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
                className="kk-topbar-search-submit kk-touch-btn"
                disabled={!canControl || search.youtube.cooldownSeconds > 0}
              >
                <SearchIcon />
                <span>Cari</span>
              </Button>
            </div>
            {search.youtube.cooldownSeconds > 0 ? (
              <p className="kk-topbar-search-error" role="status">
                Coba lagi dalam {search.youtube.cooldownSeconds} detik.
              </p>
            ) : null}
            {search.queryError ? (
              <p id={searchErrorId} className="kk-topbar-search-error" role="alert">
                {search.queryError}
              </p>
            ) : null}
          </form>

          <TimerNotch
            session={session}
            remainingSeconds={roomState?.remaining_seconds ?? 0}
            serverTime={roomState?.server_time ?? null}
            warningMessage={view.warningMessage}
          />

          <div className="kk-tablet-topbar-actions">
            <div className="kk-connection" role="status" aria-live="polite">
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
                <span>{connected ? 'Terhubung' : 'Terputus'}</span>
              </button>
            </div>
            <Button
              variant="secondary"
              className="kk-queue-toggle"
              aria-label={`Antrean (${queue.length} lagu)`}
              aria-expanded={queueOpen}
              aria-controls="kk-queue-panel"
              onClick={() => setQueueOpen((open) => !open)}
              onPointerEnter={(event) => {
                if (event.pointerType === 'mouse') setQueueOpen(true);
              }}
            >
              <QueueIcon />
              <span>Antrean</span>
              <span className="kk-nav-badge" aria-hidden="true">
                {queue.length}
              </span>
            </Button>
          </div>
        </header>

        <SessionWarningBanner
          session={session}
          remainingSeconds={roomState?.remaining_seconds ?? 0}
          serverTime={roomState?.server_time ?? null}
          warningMessage={view.warningMessage}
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

              {tab === 'catalog' ? (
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
              ) : null}

              {tab === 'session' ? (
                <SessionTab
                  session={session}
                  remainingSeconds={roomState.remaining_seconds}
                  serverTime={roomState.server_time}
                  warningMessage={view.warningMessage}
                  locked={locked}
                />
              ) : null}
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
      </main>

      <NowPlayingBar
        playback={playback}
        serverTime={roomState?.server_time ?? null}
        canControl={canControl}
        actionBusy={actionBusy}
        volume={volume}
        onTogglePlay={handleTogglePlay}
        onSkip={handleSkip}
        onVolumeChange={setVolumeDraft}
        onVolumeCommit={() => void commitVolume()}
      />

      <ConfirmDialog
        open={unpairOpen}
        title="Lepas tablet dari ruangan?"
        message={
          <p>
            Tablet ini akan dilepas dari <strong>{roomName}</strong>. Untuk memasang kembali atau
            pindah ruangan, minta kasir membuat kode pairing baru.
          </p>
        }
        confirmLabel="Lepas Tablet"
        onConfirm={() => {
          setUnpairOpen(false);
          onUnpair();
        }}
        onCancel={() => setUnpairOpen(false)}
      />

      <ConfirmDialog
        open={waitressOpen}
        title="Panggil Waitress?"
        message={
          <div className="kk-stack">
            <p>
              Panggil waitress ke Room <strong>{roomName}</strong>?
            </p>
            {waitressError ? (
              <Alert tone="danger" title="Gagal memanggil waitress">
                {waitressError}
              </Alert>
            ) : null}
          </div>
        }
        confirmLabel="Panggil"
        cancelLabel="Batal"
        tone="primary"
        loading={waitressBusy}
        onConfirm={() => void handleCallWaitress()}
        onCancel={() => {
          if (!waitressBusy) setWaitressOpen(false);
        }}
      />
    </div>
  );
}
