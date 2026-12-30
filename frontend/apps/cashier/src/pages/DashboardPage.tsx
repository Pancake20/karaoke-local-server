import { useState } from 'react';
import { errorMessage } from '@karaoke/api-client';
import {
  DASHBOARD_PERIOD_LABELS,
  LICENSE_INFO_STATUS_LABELS,
  ROOM_STATUS_LABELS,
  can,
  formatDateTime,
  formatIDR,
  formatNumberID,
  labelFor,
} from '@karaoke/shared';
import type { DashboardPeriodPreset, LocalRole, RoomSummary } from '@karaoke/shared';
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
  TextInput,
  useToast,
} from '@karaoke/ui';
import type { Column } from '@karaoke/ui';
import { api } from '../api';
import { licenseStatusTone, realtimeBadge, roomStatusTone } from '../format';
import { useDashboardData } from '../useDashboardData';

const roomColumns: Column<RoomSummary>[] = [
  {
    key: 'room',
    header: 'Ruangan',
    render: (room) => (
      <div>
        <div>{room.name}</div>
        <div className="kk-muted" style={{ fontSize: '0.8rem' }}>
          {room.room_type_name}
        </div>
      </div>
    ),
  },
  {
    key: 'status',
    header: 'Status',
    render: (room) => <Badge tone={roomStatusTone(room.status)}>{labelFor(ROOM_STATUS_LABELS, room.status)}</Badge>,
  },
  {
    key: 'session',
    header: 'Sesi',
    render: (room) =>
      room.session ? <Badge tone="info">Sesi aktif</Badge> : <span className="kk-muted">Tanpa sesi</span>,
  },
  {
    key: 'devices',
    header: 'Perangkat',
    render: (room) => (
      <div className="kk-row" style={{ gap: '0.3rem', flexWrap: 'wrap' }}>
        <Badge tone={room.device_online ? 'success' : 'neutral'}>
          Room Client {room.device_online ? 'online' : 'offline'}
        </Badge>
        <Badge tone={room.tablet_online ? 'success' : 'neutral'}>
          Tablet {room.tablet_online ? 'online' : 'offline'}
        </Badge>
      </div>
    ),
  },
];

const PERIOD_PRESETS: readonly DashboardPeriodPreset[] = ['today', '7d', '30d', 'month', 'custom'];

function formatSoldHours(totalMinutes: number | undefined, totalHours: number | undefined): string {
  const hours =
    typeof totalHours === 'number'
      ? totalHours
      : typeof totalMinutes === 'number'
        ? Math.round((totalMinutes / 60) * 100) / 100
        : 0;
  return `${new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }).format(hours)} jam`;
}

export function DashboardPage({
  role,
  onNavigate,
}: {
  role: LocalRole;
  onNavigate: (to: string) => void;
}) {
  const toast = useToast();
  const [period, setPeriod] = useState<DashboardPeriodPreset>('today');
  const [fromDate, setFromDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [toDate, setToDate] = useState(() => new Date().toISOString().slice(0, 10));
  const { data, error, loading, reload, realtimeStatus } = useDashboardData(
    period === 'custom' ? { period, from: fromDate, to: toDate } : { period },
  );
  const [licenseRefreshing, setLicenseRefreshing] = useState(false);
  const [licenseError, setLicenseError] = useState<string | null>(null);

  const handleRefreshLicense = async () => {
    setLicenseRefreshing(true);
    setLicenseError(null);
    try {
      await api.refreshLicense();
      toast.notify('Lisensi berhasil divalidasi ulang ke cloud.', 'success');
      reload();
    } catch (caught) {
      setLicenseError(errorMessage(caught));
    } finally {
      setLicenseRefreshing(false);
    }
  };

  const license = data?.license ?? null;
  const stats = data?.stats ?? null;
  const realtime = realtimeBadge(realtimeStatus);
  const totalRooms = stats ? stats.available_rooms + stats.occupied_rooms + stats.maintenance_rooms : 0;
  const occupancyPercent = stats && totalRooms > 0 ? (stats.occupied_rooms / totalRooms) * 100 : 0;
  const roomChart =
    stats && totalRooms > 0
      ? [
          {
            key: 'available',
            label: 'Tersedia',
            value: stats.available_rooms,
            valueLabel: formatNumberID(stats.available_rooms),
          },
          {
            key: 'occupied',
            label: 'Terisi',
            value: stats.occupied_rooms,
            valueLabel: formatNumberID(stats.occupied_rooms),
            highlight: true,
          },
          {
            key: 'maintenance',
            label: 'Perawatan',
            value: stats.maintenance_rooms,
            valueLabel: formatNumberID(stats.maintenance_rooms),
          },
        ]
      : [];

  return (
    <div>
      <PageHeader
        title="Dashboard"
        subtitle={data ? `${data.site.name} · ${data.site.site_code}` : 'Ringkasan operasional site'}
        actions={
          <>
            <Badge tone={realtime.tone}>{realtime.label}</Badge>
            {can(role, 'sessions.operate') ? (
              <Button variant="primary" onClick={() => onNavigate('/open-session')}>
                Buka Sesi
              </Button>
            ) : null}
            <Button variant="secondary" onClick={reload} loading={loading && Boolean(data)}>
              Muat ulang
            </Button>
          </>
        }
      />

      {loading && !data ? <LoadingState label="Memuat dashboard…" /> : null}

      {error ? (
        <Alert
          tone="danger"
          title="Gagal memuat dashboard"
          actions={
            <Button size="sm" variant="secondary" onClick={reload}>
              Coba lagi
            </Button>
          }
        >
          {errorMessage(error)}
        </Alert>
      ) : null}

      {data && stats && license ? (
        <>
          <div className="kk-period-bar" role="region" aria-label="Filter periode dashboard">
            <div className="kk-row" style={{ flexWrap: 'wrap' }}>
              {PERIOD_PRESETS.map((preset) => (
                <Button
                  key={preset}
                  size="sm"
                  variant={period === preset ? 'primary' : 'secondary'}
                  onClick={() => setPeriod(preset)}
                >
                  {labelFor(DASHBOARD_PERIOD_LABELS, preset)}
                </Button>
              ))}
            </div>
            {period === 'custom' ? (
              <div className="kk-row" style={{ alignItems: 'flex-end' }}>
                <TextInput
                  label="Dari"
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                />
                <TextInput
                  label="Sampai"
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                />
              </div>
            ) : null}
          </div>

          <div className="kk-bento">
          <div className="kk-bento-item kk-bento-span-4">
            <MetricCard
              label={period === 'today' ? 'Pendapatan Hari Ini' : 'Pendapatan Periode'}
              value={formatIDR(stats.period_revenue ?? stats.today_revenue)}
              hint={`${formatNumberID(stats.period_transactions ?? stats.today_transactions)} transaksi`}
              tone="accent"
            />
          </div>
          <div className="kk-bento-item kk-bento-span-2">
            <MetricCard label="Sesi Aktif" value={formatNumberID(stats.active_sessions)} />
          </div>
          <div className="kk-bento-item kk-bento-span-2">
            <MetricCard label="Ruangan Tersedia" value={formatNumberID(stats.available_rooms)} />
          </div>
          <div className="kk-bento-item kk-bento-span-2">
            <MetricCard label="Ruangan Terisi" value={formatNumberID(stats.occupied_rooms)} />
          </div>
          <div className="kk-bento-item kk-bento-span-2">
            <MetricCard
              label="Dalam Perawatan"
              value={formatNumberID(stats.maintenance_rooms)}
              tone={stats.maintenance_rooms > 0 ? 'warning' : 'default'}
            />
          </div>

          <div className="kk-bento-item kk-bento-span-2">
            <MetricCard
              label={period === 'today' ? 'Sesi Hari Ini' : 'Total Sesi'}
              value={formatNumberID(stats.period_sessions ?? stats.today_sessions)}
            />
          </div>
          <div className="kk-bento-item kk-bento-span-2">
            <MetricCard
              label="Total Jam Terjual"
              value={formatSoldHours(stats.total_sold_minutes, stats.total_sold_hours)}
              hint={`${formatNumberID(stats.total_sold_minutes ?? 0)} menit berbayar`}
            />
          </div>
          <div className="kk-bento-item kk-bento-span-4">
            <div className="kk-metric">
              <p className="kk-metric-label">Okupansi Ruangan</p>
              <p className="kk-metric-value">{`${Math.round(occupancyPercent)}%`}</p>
              <ProgressMeter
                label="Okupansi Ruangan"
                percent={occupancyPercent}
                caption={`${formatNumberID(stats.occupied_rooms)} dari ${formatNumberID(totalRooms)} ruangan terisi`}
              />
            </div>
          </div>
          <div className="kk-bento-item kk-bento-span-4">
            <Card title="Status Ruangan" subtitle="Jumlah ruangan menurut status saat ini.">
              <BarChart
                items={roomChart}
                ariaLabel="Status ruangan"
                empty="Belum ada ruangan terdaftar di site ini."
              />
            </Card>
          </div>

          {!license.can_start_session ? (
            <div className="kk-bento-item kk-bento-span-12">
              <Alert tone="warning" title="Sesi baru sedang diblokir">
                Status lisensi <strong>{labelFor(LICENSE_INFO_STATUS_LABELS, license.status)}</strong> tidak
                mengizinkan sesi baru dimulai. Sesi yang sudah berjalan tetap dapat diakhiri dan dibayar.
              </Alert>
            </div>
          ) : null}

          <div className="kk-bento-item kk-bento-span-12">
            <Card
              title="Status Lisensi"
              subtitle={`${license.site_name} · ${license.site_code}`}
              actions={
                can(role, 'license.refresh') ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => void handleRefreshLicense()}
                    loading={licenseRefreshing}
                  >
                    Sinkronkan Lisensi
                  </Button>
                ) : null
              }
            >
              {licenseError ? (
                <Alert tone="danger" title="Sinkronisasi lisensi gagal">
                  {licenseError}
                </Alert>
              ) : null}
              <div className="kk-row" style={{ flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.75rem' }}>
                <Badge tone={licenseStatusTone(license.status)}>
                  {labelFor(LICENSE_INFO_STATUS_LABELS, license.status)}
                </Badge>
                <Badge tone={license.can_start_session ? 'success' : 'danger'}>
                  {license.can_start_session ? 'Sesi baru diizinkan' : 'Sesi baru diblokir'}
                </Badge>
                <Badge tone={license.can_extend_session ? 'success' : 'warning'}>
                  {license.can_extend_session ? 'Perpanjangan diizinkan' : 'Perpanjangan dibatasi'}
                </Badge>
              </div>
              <div className="kk-meta-grid">
                <div>
                  <span className="kk-muted">Maks. ruangan:</span> {license.max_rooms}
                </div>
                <div>
                  <span className="kk-muted">Berlaku sampai:</span> {formatDateTime(license.expires_at)}
                </div>
                <div>
                  <span className="kk-muted">Hari offline:</span> {license.offline_days_count} /{' '}
                  {license.offline_grace_days}
                </div>
                <div>
                  <span className="kk-muted">Verifikasi online terakhir:</span>{' '}
                  {license.last_verified_online_at
                    ? formatDateTime(license.last_verified_online_at)
                    : 'belum pernah'}
                </div>
              </div>
            </Card>
          </div>

          <div className="kk-bento-item kk-bento-span-12">
            <Card title="Ringkasan Ruangan" subtitle="Status ruangan dan perangkat tanpa aksi sesi.">
              <DataTable
                columns={roomColumns}
                rows={data.rooms}
                rowKey={(room) => room.id}
                empty="Belum ada ruangan terdaftar di site ini."
              />
            </Card>
          </div>
        </div>
        </>
      ) : null}
    </div>
  );
}
