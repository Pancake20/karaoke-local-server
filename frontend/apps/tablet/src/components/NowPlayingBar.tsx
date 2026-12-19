import {
  PLAYBACK_PREPARING_LABEL,
  PLAYBACK_STATUS_LABELS,
  VOLUME_MAX,
  VOLUME_MIN,
  computeLivePositionSeconds,
  formatCountdown,
  playbackAwaitingConfirmation,
  playbackIsPlaying,
  youtubeThumbnailUrl,
} from '@karaoke/shared';
import type { PlaybackState } from '@karaoke/shared';
import { Badge, Button, VolumeIcon } from '@karaoke/ui';
import { useNow } from '../hooks/useNow';

export interface NowPlayingBarProps {
  playback: PlaybackState | null;
  serverTime: string | null;
  canControl: boolean;
  actionBusy: string | null;
  volume: number;
  onTogglePlay: () => void;
  onSkip: () => void;
  onVolumeChange: (value: number) => void;
  onVolumeCommit: () => void;
}

export function NowPlayingBar({
  playback,
  serverTime,
  canControl,
  actionBusy,
  volume,
  onTogglePlay,
  onSkip,
  onVolumeChange,
  onVolumeCommit,
}: NowPlayingBarProps) {
  const nowMs = useNow();
  const item = playback?.current_item ?? null;
  const title = item ? (item.title?.trim() ? item.title : item.youtube_url) : null;
  const livePosition =
    playback && serverTime
      ? computeLivePositionSeconds(
          playback.position_seconds,
          playback.updated_at,
          serverTime,
          playback.status,
          nowMs,
          playback.confirmed_at,
        )
      : 0;
  const awaitingStart = playbackAwaitingConfirmation(playback);
  const playing = playbackIsPlaying(playback);
  const duration = playback?.duration_seconds ?? null;
  const progressPercent =
    duration && duration > 0
      ? Math.min(100, Math.max(0, Math.round((livePosition / duration) * 100)))
      : 0;
  const statusLabel = awaitingStart
    ? PLAYBACK_PREPARING_LABEL
    : playback
      ? (PLAYBACK_STATUS_LABELS[playback.status] ?? playback.status)
      : 'Menunggu';
  const statusTone = awaitingStart ? 'info' : playing ? 'success' : 'neutral';

  return (
    <footer className="kk-playerbar" aria-label="Pemutar lagu">
      <div className="kk-playerbar-now">
        {item ? (
          <img
            className="kk-player-cover"
            src={item.thumbnail_url || youtubeThumbnailUrl(item.youtube_video_id)}
            alt=""
            width={56}
            height={56}
            decoding="async"
          />
        ) : (
          <div className="kk-player-cover kk-player-cover-empty" aria-hidden="true">
            ♪
          </div>
        )}
        <div className="kk-playerbar-meta">
          <p className="kk-playerbar-title" title={title ?? undefined}>
            {title ?? 'Belum ada lagu diputar'}
          </p>
          <div className="kk-playerbar-sub">
            <Badge tone={statusTone}>{statusLabel}</Badge>
            <span className="kk-playerbar-position" data-testid="playback-position">
              Posisi {formatCountdown(livePosition)}
            </span>
          </div>
          <div className="kk-progress kk-playerbar-progress" aria-hidden="true">
            <div className="kk-progress-bar" style={{ width: `${progressPercent}%` }} />
          </div>
        </div>
      </div>

      <div className="kk-playerbar-controls">
        <Button
          size="lg"
          variant="primary"
          className="kk-touch-btn"
          disabled={!canControl || !playback}
          loading={actionBusy === 'playback'}
          onClick={onTogglePlay}
        >
          {playing ? 'Jeda' : 'Putar'}
        </Button>
        <Button
          size="lg"
          variant="secondary"
          className="kk-touch-btn"
          disabled={!canControl || !playback}
          loading={actionBusy === 'skip'}
          onClick={onSkip}
        >
          Lewati
        </Button>
      </div>

      <div className="kk-playerbar-volume">
        <VolumeIcon className="kk-playerbar-volume-icon" />
        <span className="kk-playerbar-volume-label">Volume</span>
        <input
          type="range"
          min={VOLUME_MIN}
          max={VOLUME_MAX}
          step={5}
          value={volume}
          aria-label="Volume pemutar"
          disabled={!canControl || !playback}
          onChange={(event) => onVolumeChange(Number(event.target.value))}
          onPointerUp={onVolumeCommit}
          onKeyUp={onVolumeCommit}
        />
        <span className="kk-playerbar-volume-value">{volume}%</span>
      </div>
    </footer>
  );
}
