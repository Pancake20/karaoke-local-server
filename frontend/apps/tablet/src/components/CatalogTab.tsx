import { memo } from 'react';
import type { ChangeEvent } from 'react';
import { errorMessage } from '@karaoke/api-client';
import {
  catalogPlayNow,
  formatCountdown,
  youtubeThumbnailUrl,
} from '@karaoke/shared';
import type {
  PlaybackState,
  RoomCatalogItem,
  RoomCatalogMeta,
  RoomCatalogSort,
} from '@karaoke/shared';
import {
  Alert,
  Badge,
  Button,
  EmptyState,
  LoadingState,
  Select,
} from '@karaoke/ui';

const SORT_OPTIONS = [
  { value: 'recent', label: 'Terbaru' },
  { value: 'plays', label: 'Terpopuler' },
];

export interface CatalogTabProps {
  query: string;
  items: RoomCatalogItem[];
  meta: RoomCatalogMeta | null;
  loading: boolean;
  loadingMore: boolean;
  error: unknown;
  sort: RoomCatalogSort;
  onSortChange: (sort: RoomCatalogSort) => void;
  onLoadMore: () => void;
  onRetry: () => void;
  playback: PlaybackState | null;
  canControl: boolean;
  actionBusy: string | null;
  onAction: (item: RoomCatalogItem) => void | Promise<void>;
}

interface CatalogCardProps {
  item: RoomCatalogItem;
  playNow: boolean;
  disabled: boolean;
  busy: boolean;
  onAction: (item: RoomCatalogItem) => void | Promise<void>;
}

const CatalogCard = memo(function CatalogCard({
  item,
  playNow,
  disabled,
  busy,
  onAction,
}: CatalogCardProps) {
  const actionLabel = playNow ? 'Putar' : 'Antre';
  const channel = item.channel_title.trim() || 'Channel tidak diketahui';
  const duration =
    item.duration_seconds !== null ? formatCountdown(item.duration_seconds) : '—';
  const origin = item.room_name ? `Terakhir di ${item.room_name}` : 'Belum ada riwayat ruangan';

  return (
    <li className="kk-catalog-card">
      <div className="kk-catalog-cover-wrap">
        <img
          className="kk-catalog-cover"
          src={item.thumbnail_url || youtubeThumbnailUrl(item.video_id)}
          alt=""
          width={320}
          height={180}
          loading="lazy"
          decoding="async"
        />
        <span className="kk-catalog-stored">
          <Badge tone="success">Tersimpan</Badge>
        </span>
        <span className="kk-catalog-duration" aria-label={`Durasi ${duration}`}>
          {duration}
        </span>
      </div>
      <div className="kk-catalog-body">
        <h3 className="kk-catalog-title" title={item.title}>
          {item.title}
        </h3>
        <p className="kk-catalog-channel">{channel}</p>
        <p className="kk-catalog-origin">{origin}</p>
        <div className="kk-catalog-foot">
          <span className="kk-catalog-plays">{item.play_count}× diputar</span>
          <Button
            size="sm"
            variant={playNow ? 'primary' : 'secondary'}
            className="kk-touch-btn kk-catalog-action"
            disabled={disabled || busy}
            loading={busy}
            onClick={() => void onAction(item)}
          >
            {actionLabel}
          </Button>
        </div>
      </div>
    </li>
  );
});

export function CatalogTab({
  query,
  items,
  meta,
  loading,
  loadingMore,
  error,
  sort,
  onSortChange,
  onLoadMore,
  onRetry,
  playback,
  canControl,
  actionBusy,
  onAction,
}: CatalogTabProps) {
  const handleSortChange = (event: ChangeEvent<HTMLSelectElement>) => {
    onSortChange(event.target.value === 'plays' ? 'plays' : 'recent');
  };

  const playNow = catalogPlayNow(playback);
  const hasQuery = query !== '';

  return (
    <section className="kk-tablet-section kk-catalog-section" aria-label="Katalog lagu">
      <div className="kk-catalog-toolbar">
        <div className="kk-catalog-toolbar-heading">
          <h2 className="kk-results-heading">Katalog Lagu</h2>
          <p className="kk-catalog-summary" aria-live="polite">
            {loading ? 'Memuat katalog…' : meta ? `${meta.total} lagu tersimpan` : ''}
          </p>
        </div>
        <Select
          label="Urutkan"
          value={sort}
          onChange={handleSortChange}
          options={SORT_OPTIONS}
          disabled={!canControl}
          fieldClassName="kk-catalog-sort"
        />
      </div>

      {error ? (
        <Alert
          tone="danger"
          title="Gagal memuat katalog"
          actions={
            <Button size="sm" variant="secondary" onClick={onRetry}>
              Coba lagi
            </Button>
          }
        >
          {errorMessage(error)}
        </Alert>
      ) : null}

      {loading && items.length === 0 ? <LoadingState label="Memuat katalog lagu…" /> : null}

      {!loading && !error && items.length === 0 ? (
        <EmptyState
          title={hasQuery ? 'Lagu tidak ditemukan' : 'Belum ada lagu di katalog'}
          description={
            hasQuery
              ? 'Coba kata kunci lain atau periksa hasil YouTube di bawah.'
              : 'Lagu yang pernah diputar di ruangan ini akan muncul di katalog cache.'
          }
        />
      ) : null}

      {items.length > 0 ? (
        <>
          <ul className="kk-catalog-grid" aria-label="Daftar katalog lagu">
            {items.map((item) => (
              <CatalogCard
                key={item.video_id}
                item={item}
                playNow={playNow}
                disabled={!canControl}
                busy={actionBusy === `catalog-${item.video_id}`}
                onAction={onAction}
              />
            ))}
          </ul>
          {meta?.has_more ? (
            <div className="kk-catalog-more">
              <Button variant="secondary" loading={loadingMore} onClick={onLoadMore}>
                Muat lagi
              </Button>
            </div>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
