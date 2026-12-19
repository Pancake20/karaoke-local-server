import { memo } from 'react';
import { youtubeThumbnailUrl } from '@karaoke/shared';
import type { YouTubeSearchResult } from '@karaoke/shared';
import { Alert, Button, LoadingState } from '@karaoke/ui';

export interface YouTubeResultsSectionProps {
  visible: boolean;
  searching: boolean;
  error: string | null;
  results: YouTubeSearchResult[] | null;
  excludedVideoIds: ReadonlySet<string>;
  canControl: boolean;
  actionBusy: string | null;
  onAddResult: (result: YouTubeSearchResult) => void | Promise<void>;
  onRetry: () => void;
}

interface YouTubeResultRowProps {
  result: YouTubeSearchResult;
  canControl: boolean;
  busy: boolean;
  onAddResult: (result: YouTubeSearchResult) => void | Promise<void>;
}

const YouTubeResultRow = memo(function YouTubeResultRow({
  result,
  canControl,
  busy,
  onAddResult,
}: YouTubeResultRowProps) {
  return (
    <li className="kk-youtube-item">
      <img
        className="kk-youtube-thumb"
        src={result.thumbnail_url || youtubeThumbnailUrl(result.video_id)}
        alt=""
        width={96}
        height={54}
        loading="lazy"
        decoding="async"
      />
      <div className="kk-youtube-info">
        <p className="kk-youtube-title">{result.title}</p>
        <p className="kk-youtube-channel">{result.channel_title}</p>
      </div>
      <Button
        size="lg"
        variant="secondary"
        className="kk-touch-btn"
        disabled={!canControl}
        loading={busy}
        onClick={() => void onAddResult(result)}
      >
        Tambah
      </Button>
    </li>
  );
});

export function YouTubeResultsSection({
  visible,
  searching,
  error,
  results,
  excludedVideoIds,
  canControl,
  actionBusy,
  onAddResult,
  onRetry,
}: YouTubeResultsSectionProps) {
  if (!visible) return null;

  const visibleResults = results
    ? results.filter((result) => !excludedVideoIds.has(result.video_id))
    : null;
  const resultSummary =
    !searching && !error && visibleResults ? `${visibleResults.length} hasil dari YouTube` : '';

  return (
    <section className="kk-tablet-section kk-youtube-section" aria-label="Hasil dari YouTube">
      <div className="kk-youtube-heading">
        <h2 className="kk-results-heading">Hasil dari YouTube</h2>
        <p className="kk-catalog-summary" aria-live="polite">
          {resultSummary}
        </p>
      </div>

      {error ? (
        <Alert
          tone="danger"
          title="Pencarian YouTube gagal"
          actions={
            <Button size="sm" variant="secondary" onClick={onRetry} disabled={!canControl}>
              Coba lagi
            </Button>
          }
        >
          {error}
        </Alert>
      ) : null}

      {searching ? <LoadingState label="Mencari di YouTube…" /> : null}

      {!searching && !error && results ? (
        results.length === 0 ? (
          <p className="kk-muted">Tidak ada hasil untuk kata kunci tersebut.</p>
        ) : visibleResults && visibleResults.length > 0 ? (
          <ul className="kk-youtube-results" aria-label="Hasil pencarian YouTube">
            {visibleResults.map((result) => (
              <YouTubeResultRow
                key={result.video_id}
                result={result}
                canControl={canControl}
                busy={actionBusy === `add-${result.video_id}`}
                onAddResult={onAddResult}
              />
            ))}
          </ul>
        ) : (
          <p className="kk-muted">
            Semua hasil YouTube untuk kata kunci ini sudah tersedia di katalog.
          </p>
        )
      ) : null}
    </section>
  );
}
