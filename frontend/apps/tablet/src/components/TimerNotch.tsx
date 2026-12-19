import { useNow } from '../hooks/useNow';
import { useId, useState } from 'react';
import {
  buildWarningMessage,
  computeLiveRemainingSeconds,
  formatCountdown,
  formatDateTime,
  formatIDR,
  getSessionWarningLevel,
  sessionProgressPercent,
} from '@karaoke/shared';
import type { KaraokeSession } from '@karaoke/shared';
import { Alert, Badge } from '@karaoke/ui';

export interface TimerNotchProps {
  session: KaraokeSession | null;
  remainingSeconds: number;
  serverTime: string | null;
  warningMessage: string | null;
}

function useSessionNotchData({
  session,
  remainingSeconds,
  serverTime,
  warningMessage,
}: TimerNotchProps) {
  const nowMs = useNow();
  const remaining =
    session && serverTime
      ? computeLiveRemainingSeconds(remainingSeconds, serverTime, nowMs)
      : 0;
  const level = session ? getSessionWarningLevel(remaining) : 'normal';
  const progress = session
    ? sessionProgressPercent(session.started_at, session.scheduled_end_at, nowMs)
    : 0;

  const status = !session
    ? { label: 'Belum ada sesi', tone: 'neutral' as const }
    : level === 'ended'
      ? { label: 'Waktu habis', tone: 'danger' as const }
      : level === 'warning'
        ? { label: 'Segera berakhir', tone: 'warning' as const }
        : { label: 'Berjalan', tone: 'success' as const };

  const warningText = !session
    ? null
    : level === 'ended'
      ? 'Waktu sesi telah habis. Hubungi kasir untuk menyelesaikan pembayaran.'
      : level === 'warning'
        ? (warningMessage ?? buildWarningMessage(remaining))
        : null;

  return { remaining, level, progress, status, warningText };
}

export function TimerNotch(props: TimerNotchProps) {
  const { session } = props;
  const [open, setOpen] = useState(false);
  const detailsId = useId();
  const { remaining, level, progress, status } = useSessionNotchData(props);

  return (
    <div
      className="kk-notch-wrap"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open) setOpen(false);
      }}
    >
      <div className="kk-notch">
        <button
          type="button"
          className="kk-notch-button"
          aria-expanded={open}
          aria-controls={detailsId}
          title="Lihat detail sesi"
          onClick={() => setOpen((value) => !value)}
        >
          <span
            className={`kk-notch-time${session && level !== 'normal' ? ' kk-notch-time-warning' : ''}`}
            data-testid="room-countdown"
          >
            {session ? formatCountdown(remaining) : '--:--'}
          </span>
          <Badge tone={status.tone}>{status.label}</Badge>
          <span className="kk-notch-chevron" aria-hidden="true">
            {open ? '▲' : '▼'}
          </span>
        </button>
        <div
          id={detailsId}
          className="kk-notch-details"
          hidden={!open}
          data-testid="timer-notch-details"
        >
          <button
            type="button"
            className="kk-notch-close kk-icon-btn"
            aria-label="Tutup detail sesi"
            onClick={() => setOpen(false)}
          >
            <span aria-hidden="true">×</span>
          </button>
          {session ? (
            <>
              <p className="kk-notch-meta">
                Paket {session.duration_minutes} menit · berakhir{' '}
                {formatDateTime(session.scheduled_end_at)} · tarif{' '}
                {formatIDR(session.rate_per_hour)}/jam
              </p>
              <div className="kk-progress" aria-hidden="true">
                <div className="kk-progress-bar" style={{ width: `${progress}%` }} />
              </div>
            </>
          ) : (
            <p className="kk-muted">Belum ada sesi aktif di ruangan ini.</p>
          )}
        </div>
      </div>
    </div>
  );
}

export function SessionWarningBanner(props: TimerNotchProps) {
  const { level, warningText } = useSessionNotchData(props);
  if (!warningText) return null;
  return (
    <div className="kk-tablet-banner">
      <Alert tone={level === 'ended' ? 'danger' : 'warning'}>{warningText}</Alert>
    </div>
  );
}
