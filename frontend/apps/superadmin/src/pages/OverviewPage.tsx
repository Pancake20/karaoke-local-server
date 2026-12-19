import { errorMessage } from '@karaoke/api-client';
import { formatDateTime, formatIDR, formatNumberID } from '@karaoke/shared';
import { Alert, Badge, Button, Card, DataTable, LoadingState, PageHeader, StatCard, useResource } from '@karaoke/ui';
import type { Column } from '@karaoke/ui';
import { api } from '../api';

export function OverviewPage() {
  const { data, error, loading, reload } = useResource(() => api.overview(), []);

  return (
    <div>
      <PageHeader
        title="Ringkasan Platform"
        subtitle="Kondisi agregat tenant, site, langganan, dan telemetri."
        actions={
          <Button variant="secondary" onClick={reload} loading={loading && Boolean(data)}>
            Muat ulang
          </Button>
        }
      />

      {loading && !data ? <LoadingState label="Memuat ringkasan platform…" /> : null}

      {error ? (
        <Alert
          tone="danger"
          title="Gagal memuat ringkasan"
          actions={
            <Button size="sm" variant="secondary" onClick={reload}>
              Coba lagi
            </Button>
          }
        >
          {errorMessage(error)}
        </Alert>
      ) : null}

      {data ? (
        <div className="kk-stack">
          <div className="kk-stat-grid">
            <StatCard label="Total Tenant" value={formatNumberID(data.tenants_count)} />
            <StatCard
              label="Total Site"
              value={formatNumberID(data.sites_count)}
              hint={`${formatNumberID(data.active_sites)} aktif · ${formatNumberID(data.suspended_sites)} ditangguhkan`}
            />
            <StatCard label="MRR" value={formatIDR(data.mrr)} hint="Pendapatan berulang bulanan" tone="success" />
            <StatCard
              label="Invoice Tertunggak"
              value={formatNumberID(data.unpaid_invoices_count)}
              hint={formatIDR(data.unpaid_invoices_amount)}
              tone={data.unpaid_invoices_count > 0 ? 'warning' : 'default'}
            />
          </div>

          <Card title="Telemetri Terbaru" subtitle="Laporan heartbeat dari local server tiap site.">
            <OverviewTelemetryTable rows={data.telemetry} />
          </Card>

          <Card title="Aktivitas Terbaru" subtitle="Audit log terakhir dari seluruh platform.">
            <OverviewAuditTable rows={data.recent_audit_logs} />
          </Card>
        </div>
      ) : null}
    </div>
  );
}

function OverviewTelemetryTable({ rows }: { rows: Awaited<ReturnType<typeof api.overview>>['telemetry'] }) {
  const columns: Column<(typeof rows)[number]>[] = [
    {
      key: 'site',
      header: 'Site',
      render: (row) => (
        <div>
          <div>{row.site_name}</div>
          <div className="kk-muted kk-mono" style={{ fontSize: '0.8rem' }}>
            {row.site_code}
          </div>
        </div>
      ),
    },
    { key: 'recorded_at', header: 'Waktu', render: (row) => formatDateTime(row.recorded_at) },
    { key: 'active_rooms_count', header: 'Ruangan Aktif', align: 'right' },
    { key: 'daily_sessions_count', header: 'Sesi Hari Ini', align: 'right' },
    {
      key: 'daily_revenue_summary',
      header: 'Pendapatan Hari Ini',
      align: 'right',
      render: (row) => formatIDR(row.daily_revenue_summary),
    },
    { key: 'devices_online', header: 'Perangkat Online', align: 'right' },
    {
      key: 'server_online',
      header: 'Server',
      render: (row) => (
        <Badge tone={row.server_online ? 'success' : 'danger'}>{row.server_online ? 'Online' : 'Offline'}</Badge>
      ),
    },
  ];
  return <DataTable columns={columns} rows={rows} rowKey={(row) => row.id} empty="Belum ada data telemetri." />;
}

function OverviewAuditTable({ rows }: { rows: Awaited<ReturnType<typeof api.overview>>['recent_audit_logs'] }) {
  const columns: Column<(typeof rows)[number]>[] = [
    { key: 'created_at', header: 'Waktu', render: (row) => formatDateTime(row.created_at) },
    { key: 'actor', header: 'Aktor' },
    {
      key: 'site_code',
      header: 'Site',
      render: (row) => <span className="kk-mono">{row.site_code ?? '—'}</span>,
    },
    { key: 'action', header: 'Aksi', render: (row) => <Badge tone="info">{row.action}</Badge> },
  ];
  return (
    <DataTable
      columns={columns}
      rows={rows}
      rowKey={(row) => row.id}
      empty="Belum ada aktivitas tercatat."
    />
  );
}
