import { useMemo } from 'react';
import { errorMessage } from '@karaoke/api-client';
import { formatDateTime, formatIDR, formatNumberID } from '@karaoke/shared';
import type { TelemetryLog } from '@karaoke/shared';
import {
  Alert,
  Badge,
  BarChart,
  Button,
  Card,
  DataTable,
  LoadingState,
  MetricCard,
  PageHeader,
  ProgressMeter,
  useResource,
} from '@karaoke/ui';
import type { Column } from '@karaoke/ui';
import { api } from '../api';

export function OverviewPage() {
  const { data, error, loading, reload } = useResource(() => api.overview(), []);

  const siteRevenue = useMemo(() => {
    const latest = new Map<string, TelemetryLog>();
    for (const entry of data?.telemetry ?? []) {
      if (!latest.has(entry.site_id)) latest.set(entry.site_id, entry);
    }
    return Array.from(latest.values());
  }, [data]);

  const activePercent = data && data.sites_count > 0 ? (data.active_sites / data.sites_count) * 100 : 0;
  const chartItems = siteRevenue.map((entry, index) => ({
    key: entry.site_id,
    label: entry.site_code,
    value: entry.daily_revenue_summary,
    valueLabel: formatIDR(entry.daily_revenue_summary),
    title: `${entry.site_name}: ${formatIDR(entry.daily_revenue_summary)}`,
    highlight: index === 0,
  }));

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
        <div className="kk-bento">
          <div className="kk-bento-item kk-bento-span-3">
            <MetricCard label="Total Tenant" value={formatNumberID(data.tenants_count)} />
          </div>
          <div className="kk-bento-item kk-bento-span-3">
            <MetricCard
              label="Total Site"
              value={formatNumberID(data.sites_count)}
              hint={`${formatNumberID(data.active_sites)} aktif · ${formatNumberID(data.suspended_sites)} ditangguhkan`}
            />
          </div>
          <div className="kk-bento-item kk-bento-span-3">
            <MetricCard
              label="MRR"
              value={formatIDR(data.mrr)}
              hint="Pendapatan berulang bulanan"
              tone="accent"
            />
          </div>
          <div className="kk-bento-item kk-bento-span-3">
            <MetricCard
              label="Invoice Tertunggak"
              value={formatNumberID(data.unpaid_invoices_count)}
              hint={formatIDR(data.unpaid_invoices_amount)}
              tone={data.unpaid_invoices_count > 0 ? 'warning' : 'default'}
            />
          </div>

          <div className="kk-bento-item kk-bento-span-3">
            <MetricCard label="Site Aktif" value={formatNumberID(data.active_sites)} />
          </div>
          <div className="kk-bento-item kk-bento-span-3">
            <MetricCard label="Site Ditangguhkan" value={formatNumberID(data.suspended_sites)} />
          </div>
          <div className="kk-bento-item kk-bento-span-6">
            <div className="kk-metric">
              <p className="kk-metric-label">Site Aktif</p>
              <p className="kk-metric-value">{`${Math.round(activePercent)}%`}</p>
              <ProgressMeter
                label="Site Aktif"
                percent={activePercent}
                caption={`${formatNumberID(data.active_sites)} dari ${formatNumberID(data.sites_count)} site aktif`}
              />
            </div>
          </div>

          <div className="kk-bento-item kk-bento-span-12">
            <Card title="Pendapatan Hari Ini per Site" subtitle="Nilai telemetri terbaru tiap site.">
              <BarChart
                items={chartItems}
                ariaLabel="Pendapatan hari ini per site"
                empty="Belum ada data telemetri."
              />
            </Card>
          </div>

          <div className="kk-bento-item kk-bento-span-12">
            <Card title="Aktivitas Terbaru" subtitle="Audit log terakhir dari seluruh platform.">
              <OverviewAuditTable rows={data.recent_audit_logs} />
            </Card>
          </div>

          <div className="kk-bento-item kk-bento-span-12">
            <Card title="Telemetri Terbaru" subtitle="Laporan heartbeat dari local server tiap site.">
              <OverviewTelemetryTable rows={data.telemetry} />
            </Card>
          </div>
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
