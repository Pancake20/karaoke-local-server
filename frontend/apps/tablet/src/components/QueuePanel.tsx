import { memo } from 'react';
import {
  QUEUE_STATUS_LABELS,
  canRemoveQueueItem,
  isCurrentItem,
  youtubeThumbnailUrl,
} from '@karaoke/shared';
import type { PlaybackState, QueueItem } from '@karaoke/shared';
import { Badge, Button, EmptyState } from '@karaoke/ui';

export interface QueuePanelProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  items: QueueItem[];
  playback: PlaybackState | null;
  canControl: boolean;
  actionBusy: string | null;
  onRemove: (item: QueueItem) => void | Promise<void>;
}

interface QueueRowProps {
  item: QueueItem;
  current: boolean;
  canRemove: boolean;
  busy: boolean;
  onRemove: (item: QueueItem) => void | Promise<void>;
}

const QueueRow = memo(function QueueRow({
  item,
  current,
  canRemove,
  busy,
  onRemove,
}: QueueRowProps) {
  const statusLabel = current
    ? 'Diputar'
    : (QUEUE_STATUS_LABELS[item.status] ?? item.status);

  return (
    <li className="kk-queue-item">
      <img
        className="kk-queue-thumb"
        src={item.thumbnail_url || youtubeThumbnailUrl(item.youtube_video_id)}
        alt=""
        width={64}
        height={36}
        loading="lazy"
        decoding="async"
      />
      <div className="kk-queue-info">
        <p className="kk-queue-title">{item.title || item.youtube_url}</p>
        <p className="kk-queue-meta">
          #{item.position}
          {item.channel_title ? ` · ${item.channel_title}` : ''}
        </p>
      </div>
      <Badge tone={current ? 'success' : item.status === 'queued' ? 'info' : 'neutral'}>
        {statusLabel}
      </Badge>
      <Button
        size="sm"
        variant="danger"
        className="kk-touch-btn kk-queue-remove"
        disabled={!canRemove}
        loading={busy}
        onClick={() => void onRemove(item)}
      >
        Hapus
      </Button>
    </li>
  );
});

export function QueuePanel({
  open,
  onOpenChange,
  items,
  playback,
  canControl,
  actionBusy,
  onRemove,
}: QueuePanelProps) {
  return (
    <aside
      id="kk-queue-panel"
      className={`kk-queue-panel${open ? ' kk-queue-panel-open' : ''}`}
      aria-label="Antrean Lagu"
      aria-hidden={!open}
      inert={!open}
      onPointerLeave={(event) => {
        if (event.pointerType === 'mouse') onOpenChange(false);
      }}
    >
      <div className="kk-queue-panel-head">
        <div>
          <h2 className="kk-queue-panel-title">Antrean Lagu</h2>
          <p className="kk-queue-panel-sub">{items.length} lagu dalam antrean</p>
        </div>
        <button
          type="button"
          className="kk-icon-btn"
          aria-label="Tutup antrean"
          onClick={() => onOpenChange(false)}
        >
          ×
        </button>
      </div>
      <div className="kk-queue-panel-body">
        {items.length === 0 ? (
          <EmptyState
            title="Antrean kosong"
            description="Tambahkan lagu dari katalog atau pencarian YouTube."
          />
        ) : (
          <ol className="kk-queue-list" aria-label="Antrean lagu">
            {items.map((item) => (
              <QueueRow
                key={item.id}
                item={item}
                current={isCurrentItem(item, playback)}
                canRemove={canControl && canRemoveQueueItem(item, playback)}
                busy={actionBusy === `remove-${item.id}`}
                onRemove={onRemove}
              />
            ))}
          </ol>
        )}
      </div>
    </aside>
  );
}
