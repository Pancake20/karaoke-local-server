import { useNow } from '../hooks/useNow';
import {
  buildWarningMessage,
  computeLiveRemainingSeconds,
  formatCountdown,
  getSessionWarningLevel,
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

  return { remaining, level, status, warningText };
}

export function TimerNotch(props: TimerNotchProps) {
  const { session } = props;
  const { remaining, level, status } = useSessionNotchData(props);

  return (
    <div className="kk-notch-wrap">
      <div className="kk-notch">
        <span
          className={`kk-notch-time${session && level !== 'normal' ? ' kk-notch-time-warning' : ''}`}
          data-testid="room-countdown"
        >
          {session ? formatCountdown(remaining) : '--:--'}
        </span>
        <Badge tone={status.tone}>{status.label}</Badge>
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
