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
import { Alert, Badge, Card } from '@karaoke/ui';
import { useNow } from '../hooks/useNow';

export interface SessionTabProps {
  session: KaraokeSession | null;
  remainingSeconds: number;
  serverTime: string | null;
  warningMessage: string | null;
  locked: boolean;
}

export function SessionTab({
  session,
  remainingSeconds,
  serverTime,
  warningMessage,
  locked,
}: SessionTabProps) {
  const nowMs = useNow();
  const remaining =
    session && serverTime
      ? computeLiveRemainingSeconds(remainingSeconds, serverTime, nowMs)
      : 0;
  const warningLevel = session ? getSessionWarningLevel(remaining) : 'normal';
  const progress = session
    ? sessionProgressPercent(session.started_at, session.scheduled_end_at, nowMs)
    : 0;
  const warningText =
    warningLevel === 'warning'
      ? (warningMessage ?? buildWarningMessage(remaining))
      : warningLevel === 'ended'
        ? 'Waktu sesi telah habis. Hubungi kasir untuk menyelesaikan pembayaran.'
        : null;

  return (
    <section className="kk-tab-panel" aria-label="Sesi">
      <Card
        title="Status Ruangan"
        subtitle={
          session
            ? `Sesi aktif · mulai ${formatDateTime(session.started_at)}`
            : 'Belum ada sesi aktif di ruangan ini'
        }
      >
        {session ? (
          <div className="kk-tablet-section">
            <div className="kk-timer-row">
              <span
                className={`kk-timer-big${
                  warningLevel === 'warning' || warningLevel === 'ended'
                    ? ' kk-timer-warning'
                    : ''
                }`}
                data-testid="session-countdown"
              >
                {formatCountdown(remaining)}
              </span>
              <Badge
                tone={
                  warningLevel === 'ended'
                    ? 'danger'
                    : warningLevel === 'warning'
                      ? 'warning'
                      : 'success'
                }
              >
                {warningLevel === 'ended'
                  ? 'Waktu habis'
                  : warningLevel === 'warning'
                    ? 'Segera berakhir'
                    : 'Berjalan'}
              </Badge>
            </div>
            <div className="kk-progress" aria-hidden="true">
              <div className="kk-progress-bar" style={{ width: `${progress}%` }} />
            </div>
            <p className="kk-player-meta">
              Paket {session.duration_minutes} menit · berakhir{' '}
              {formatDateTime(session.scheduled_end_at)} · tarif{' '}
              {formatIDR(session.rate_per_hour)}/jam
            </p>
            {warningText ? (
              <Alert tone={warningLevel === 'ended' ? 'danger' : 'warning'}>
                {warningText}
              </Alert>
            ) : null}
          </div>
        ) : (
          <p className="kk-muted">
            Sesi karaoke belum dimulai. Minta kasir untuk memulai sesi di ruangan ini.
          </p>
        )}
      </Card>

      <Card title="Kunci Tablet" subtitle={locked ? 'Dikunci kasir' : 'Tidak dikunci'}>
        <p className="kk-muted">
          {locked
            ? 'Tablet sedang dikunci oleh kasir. Kontrol lagu dan antrean dinonaktifkan sementara.'
            : 'Kontrol lagu aktif selama sesi berjalan dan tablet tidak dikunci kasir.'}
        </p>
      </Card>

      <Card title="Melepas Tablet">
        <p className="kk-muted">
          Tahan lama nama ruangan di sidebar sekitar 1 detik untuk melepas tablet dari
          ruangan ini. Untuk memasang kembali, minta kode pairing baru dari kasir.
        </p>
      </Card>
    </section>
  );
}
