import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { errorMessage } from '@karaoke/api-client';
import { formatDateTime } from '@karaoke/shared';
import type { AuditLog } from '@karaoke/shared';
import {
  Alert,
  Badge,
  Button,
  Card,
  DataTable,
  Modal,
  PageHeader,
  Select,
  TextInput,
  useResource,
} from '@karaoke/ui';
import type { Column } from '@karaoke/ui';
import { api } from '../api';
import { metadataDetailEntries, summarizeMetadata } from '../format';

const LIMIT_OPTIONS = [25, 50, 100] as const;

interface AppliedFilters {
  siteId: string;
  action: string;
  limit: number;
}

export function AuditLogsPage() {
  const sites = useResource(() => api.listSites(), []);
  const [draftSiteId, setDraftSiteId] = useState('');
  const [draftAction, setDraftAction] = useState('');
  const [draftLimit, setDraftLimit] = useState<number>(50);
  const [applied, setApplied] = useState<AppliedFilters>({ siteId: '', action: '', limit: 50 });
  const [detailLog, setDetailLog] = useState<AuditLog | null>(null);
  const detailTriggerRef = useRef<HTMLButtonElement | null>(null);
  const detailWasOpenRef = useRef(false);

  useEffect(() => {
    if (detailLog) {
      detailWasOpenRef.current = true;
      document.querySelector<HTMLButtonElement>('.kk-modal [aria-label="Tutup"]')?.focus();
      return;
    }
    if (detailWasOpenRef.current) {
      detailWasOpenRef.current = false;
      detailTriggerRef.current?.focus();
    }
  }, [detailLog]);

  const logs = useResource(
    () =>
      api.auditLogs({
        site_id: applied.siteId || undefined,
        action: applied.action || undefined,
        limit: applied.limit,
      }),
    [applied.siteId, applied.action, applied.limit],
  );

  const handleApply = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setApplied({ siteId: draftSiteId, action: draftAction.trim(), limit: draftLimit });
  };

  const columns: Column<AuditLog>[] = [
    { key: 'created_at', header: 'Waktu', render: (row) => formatDateTime(row.created_at) },
    { key: 'actor', header: 'Aktor', render: (row) => <strong>{row.actor}</strong> },
    {
      key: 'site_code',
      header: 'Site',
      render: (row) => <span className="kk-mono">{row.site_code ?? '—'}</span>,
    },
    { key: 'action', header: 'Aksi', render: (row) => <Badge tone="info">{row.action}</Badge> },
    {
      key: 'metadata',
      header: 'Metadata',
      render: (row) => {
        const hasMetadata = Boolean(row.metadata) && Object.keys(row.metadata).length > 0;
        if (!hasMetadata) {
          return <span className="kk-muted">—</span>;
        }
        return (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '0.35rem' }}>
            <span className="kk-muted" style={{ fontSize: '0.82rem' }}>
              {summarizeMetadata(row.metadata)}
            </span>
            <Button
              size="sm"
              variant="secondary"
              aria-haspopup="dialog"
              onClick={(event) => {
                detailTriggerRef.current = event.currentTarget;
                setDetailLog(row);
              }}
            >
              Lihat detail
            </Button>
          </div>
        );
      },
    },
  ];

  return (
    <div>
      <PageHeader
        title="Audit Log"
        subtitle="Jejak aktivitas read-only dari seluruh platform dan site."
        actions={
          <Button variant="secondary" onClick={logs.reload} loading={logs.loading && Boolean(logs.data)}>
            Muat ulang
          </Button>
        }
      />

      <Card title="Filter" className="kk-filter-card">
        <form onSubmit={handleApply}>
          <div className="kk-form-row">
            <Select
              label="Site"
              value={draftSiteId}
              onChange={(event) => setDraftSiteId(event.target.value)}
              options={(sites.data ?? []).map((site) => ({
                value: site.id,
                label: `${site.name} (${site.site_code})`,
              }))}
              placeholder="Semua site"
            />
            <TextInput
              label="Aksi"
              value={draftAction}
              onChange={(event) => setDraftAction(event.target.value)}
              placeholder="session.started"
            />
            <Select
              label="Jumlah baris"
              value={String(draftLimit)}
              onChange={(event) => setDraftLimit(Number(event.target.value))}
              options={LIMIT_OPTIONS.map((value) => ({ value: String(value), label: `${value} terbaru` }))}
            />
          </div>
          <Button type="submit" variant="secondary">
            Terapkan Filter
          </Button>
        </form>
      </Card>

      {logs.error ? (
        <Alert
          tone="danger"
          title="Gagal memuat audit log"
          actions={
            <Button size="sm" variant="secondary" onClick={logs.reload}>
              Coba lagi
            </Button>
          }
        >
          {errorMessage(logs.error)}
        </Alert>
      ) : null}

      <DataTable
        columns={columns}
        rows={logs.data ?? []}
        rowKey={(row) => row.id}
        loading={logs.loading && !logs.data}
        empty="Belum ada audit log untuk filter ini."
        caption="Riwayat audit log"
      />

      <MetadataDetailModal log={detailLog} onClose={() => setDetailLog(null)} />
    </div>
  );
}

function MetadataDetailModal({ log, onClose }: { log: AuditLog | null; onClose: () => void }) {
  const entries = metadataDetailEntries(log?.metadata);

  return (
    <Modal open={Boolean(log)} title="Detail Metadata" onClose={onClose} size="md">
      {log ? (
        <div>
          <p className="kk-muted" style={{ marginTop: 0, fontSize: '0.85rem' }}>
            <span className="kk-mono">{log.action}</span> oleh {log.actor}
          </p>
          {entries.length === 0 ? (
            <p className="kk-muted">Metadata kosong.</p>
          ) : (
            <dl
              style={{
                display: 'grid',
                gridTemplateColumns: 'minmax(8rem, max-content) minmax(0, 1fr)',
                gap: '0.5rem 1rem',
                margin: 0,
              }}
            >
              {entries.map((entry) => (
                <div key={entry.key} style={{ display: 'contents' }}>
                  <dt
                    className="kk-mono"
                    style={{ fontSize: '0.82rem', color: 'var(--kk-muted-strong)', overflowWrap: 'anywhere' }}
                  >
                    {entry.key}
                  </dt>
                  <dd style={{ margin: 0, fontSize: '0.85rem', overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>
                    {entry.value}
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      ) : null}
    </Modal>
  );
}
