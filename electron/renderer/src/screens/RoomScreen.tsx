import { useEffect, useMemo, useState } from 'react';
import type { AppStatus, PlayerErrorReport, RoomSnapshot } from '../../../shared/ipc';
import { formatRemaining } from '../../../shared/format';
import { useRemainingSeconds } from '../hooks/useRemainingSeconds';
import type { WarningState } from '../hooks/useBridge';

export interface RoomScreenProps {
  status: AppStatus;
  snapshot: RoomSnapshot | null;
  warning: WarningState | null;
  playerError: PlayerErrorReport | null;
}

function describeConnection(status: AppStatus): { label: string; tone: 'ok' | 'warn' | 'bad' } {
  if (status.connection === 'online') {
    return {
      label: status.realtime === 'connected' ? 'Online · Realtime' : 'Online',
      tone: 'ok',
    };
  }
  if (status.connection === 'connecting') return { label: 'Menyambung…', tone: 'warn' };
  if (status.connection === 'auth_error') return { label: 'Token ditolak', tone: 'bad' };
  if (status.connection === 'offline') return { label: 'Offline · mencoba ulang', tone: 'bad' };
  return { label: 'Belum terpasang', tone: 'warn' };
}

export function RoomScreen({ status, snapshot, warning, playerError }: RoomScreenProps) {
  const [now, setNow] = useState(() => new Date());

  const state = snapshot?.state ?? null;
  const device = status.device;
  const session = state?.session ?? null;
  const playback = state?.playback ?? null;
  const currentItem = playback?.current_item ?? null;
  const currentVideoId = currentItem?.youtube_video_id ?? null;

  const remaining = useRemainingSeconds(snapshot, warning);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  const siteName = state?.branding?.site_name?.trim() || device?.siteName || 'Karaoke';
  const roomName = state?.room?.name?.trim() || device?.roomName || 'Room';
  const brandingLogo = snapshot?.brandingLogo?.dataUrl ?? null;
  const connection = describeConnection(status);

  const queue = useMemo(() => state?.queue ?? [], [state]);
  const upcoming = queue.filter((item) => item.status === 'queued' || item.status === 'playing');
  const queueCount = upcoming.length;
  const currentTitle =
    currentItem?.title?.trim() || (currentVideoId ? `Video YouTube ${currentVideoId}` : null);

  const sessionActive = Boolean(session);
  const waitingForSession = !sessionActive;
  const sessionWarning =
    sessionActive && remaining !== null && remaining <= 300 && remaining > 0
      ? `Sesi akan berakhir dalam ${formatRemaining(remaining)}`
      : null;

  const visiblePlayerError =
    sessionActive &&
    currentItem &&
    playerError &&
    (playerError.videoId === null || playerError.videoId === currentVideoId)
      ? playerError
      : null;

  return (
    <main className={`room-screen ${sessionActive ? 'is-active' : 'is-waiting'}`}>
      {sessionActive && remaining !== null ? (
        <div
          className={remaining <= 300 ? 'timer-notch timer-warn' : 'timer-notch'}
          role="timer"
        >
          <span className="timer-label">Sisa waktu</span>
          <span className="timer-value">{formatRemaining(remaining)}</span>
        </div>
      ) : null}

      {waitingForSession ? (
        <div className="waiting-notch" role="status">
          <span className="waiting-notch-dot" />
          <span className="waiting-notch-label">Menunggu sesi aktif</span>
          <span className="waiting-notch-room">{roomName}</span>
        </div>
      ) : null}

      <header className="room-topbar">
        <div className="room-identity">
          {brandingLogo ? (
            <img className="brand-logo" src={brandingLogo} alt="" />
          ) : (
            <span className="brand-dot" />
          )}
          <div>
            <div className="site-name">{siteName}</div>
            <div className="room-name">{roomName}</div>
          </div>
        </div>

        <div className="room-status">
          <div className={`connection-pill connection-${connection.tone}`}>
            <span className="pill-dot" />
            {connection.label}
          </div>
          <div className="clock">{now.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}</div>
        </div>
      </header>

      {waitingForSession ? (
        brandingLogo ? (
          <div className="waiting-stage">
            <img className="waiting-logo" src={brandingLogo} alt={`Logo ${siteName}`} />
          </div>
        ) : null
      ) : (
        <section className="room-bottom">
          <div className="now-playing">
            <div className="section-label">Sedang diputar</div>
            {currentItem ? (
              <>
                <h1 className="now-title">{currentTitle}</h1>
                <div className="now-meta">
                  {playback?.status === 'playing'
                    ? 'Memutar'
                    : playback?.status === 'paused'
                      ? 'Dijeda'
                      : playback?.status === 'ended'
                        ? 'Selesai'
                        : 'Menunggu perintah'}{' '}
                  · Volume {playback?.volume ?? 0}%
                </div>
              </>
            ) : (
              <h1 className="now-title now-empty">Menunggu lagu dipilih dari tablet</h1>
            )}
          </div>

          <aside className="queue-panel">
            <h2 className="section-label">Antrean ({queueCount})</h2>
            {queueCount === 0 ? (
              <div className="queue-empty">Belum ada lagu dalam antrean.</div>
            ) : (
              <ol className="queue-list">
                {upcoming.slice(0, 5).map((item) => (
                  <li key={item.id} className={item.status === 'playing' ? 'queue-current' : ''}>
                    <span className="queue-title">{item.title?.trim() || item.youtube_video_id}</span>
                  </li>
                ))}
              </ol>
            )}
            {queueCount > 5 ? <div className="queue-more">+{queueCount - 5} lagu lainnya</div> : null}
          </aside>
        </section>
      )}

      <div className="toast-region" role="region" aria-label="Notifikasi">
        {sessionActive && sessionWarning ? (
          <div className="toast-slot toast-slot-warning">
            <div className="toast toast-warning" aria-hidden="true">
              {sessionWarning}
            </div>
          </div>
        ) : null}

        <div className="toast-slot toast-slot-error" role="alert" aria-atomic="true">
          {visiblePlayerError ? (
            <div className="toast toast-error">{visiblePlayerError.message}</div>
          ) : null}
        </div>

        <div className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">
          {sessionActive && sessionWarning ? 'Sesi akan berakhir kurang dari lima menit.' : ''}
        </div>
      </div>

      {status.connection !== 'online' ? (
        <div className={`connection-banner connection-banner-${connection.tone}`}>
          <strong>{connection.label}</strong>
          {status.error ? <span> — {status.error}</span> : null}
        </div>
      ) : null}
    </main>
  );
}
