import { useState } from 'react';
import { errorMessage } from '@karaoke/api-client';
import { formatDateTime, formatIDR, formatNumberID } from '@karaoke/shared';
import {
  Alert,
  Badge,
  Button,
  Card,
  DataTable,
  PageHeader,
  Select,
  useResource,
} from '@karaoke/ui';
import type { Column } from '@karaoke/ui';
import type { TelemetryLog } from '@karaoke/shared';
import { api } from '../api';

const LIMIT_OPTIONS = [25, 50, 100] as const;

export function TelemetryPage() {
  const sites = useResource(() => api.listSites(), []);
  const [siteId, setSiteId] = useState('');
  const [limit, setLimit] = useState<number>(50);

  const telemetry = useResource(
    () => api.telemetry({ site_id: siteId || undefined, limit }),
    [siteId, limit],
  );

  const columns: Column<TelemetryLog>[] = [
    {
      key: 'site',
      header: 'Site',
      render: (row) => (
        <div>
          <div>{row.site_name}</div>
          <div className="kk-muted kk-mono" style={{ fontSize: '0.78rem' }}>
            {row.site_code}
          </div>
        </div>
      ),
    },
    { key: 'recorded_at', header: 'Waktu Catat', render: (row) => formatDateTime(row.recorded_at) },
    { key: 'active_rooms_count', header: 'Ruangan Aktif', align: 'right', render: (row) => formatNumberID(row.active_rooms_count) },
    { key: 'devices_online', header: 'Perangkat Online', align: 'right', render: (row) => formatNumberID(row.devices_online) },
    { key: 'daily_sessions_count', header: 'Sesi Hari Ini', align: 'right', render: (row) => formatNumberID(row.daily_sessions_count) },
    {
      key: 'daily_revenue_summary',
      header: 'Pendapatan Hari Ini',
      align: 'right',
      render: (row) => formatIDR(row.daily_revenue_summary),
    },
    {
      key: 'server_online',
      header: 'Server',
      render: (row) => (
        <Badge tone={row.server_online ? 'success' : 'danger'}>{row.server_online ? 'Online' : 'Offline'}</Badge>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Telemetri"
        subtitle="Heartbeat read-only dari local server tiap site."
        actions={
          <Button variant="secondary" onClick={telemetry.reload} loading={telemetry.loading && Boolean(telemetry.data)}>
            Muat ulang
          </Button>
        }
      />

      <Card title="Filter" className="kk-filter-card">
        <div className="kk-form-row">
          <Select
            label="Site"
            value={siteId}
            onChange={(event) => setSiteId(event.target.value)}
            options={(sites.data ?? []).map((site) => ({
              value: site.id,
              label: `${site.name} (${site.site_code})`,
            }))}
            placeholder="Semua site"
          />
          <Select
            label="Jumlah baris"
            value={String(limit)}
            onChange={(event) => setLimit(Number(event.target.value))}
            options={LIMIT_OPTIONS.map((value) => ({ value: String(value), label: `${value} terbaru` }))}
          />
        </div>
      </Card>

      {telemetry.error ? (
        <Alert
          tone="danger"
          title="Gagal memuat telemetri"
          actions={
            <Button size="sm" variant="secondary" onClick={telemetry.reload}>
              Coba lagi
            </Button>
          }
        >
          {errorMessage(telemetry.error)}
        </Alert>
      ) : null}

      <DataTable
        columns={columns}
        rows={telemetry.data ?? []}
        rowKey={(row) => row.id}
        loading={telemetry.loading && !telemetry.data}
        empty="Belum ada data telemetri untuk filter ini."
        caption="Riwayat telemetri"
      />
    </div>
  );
}
