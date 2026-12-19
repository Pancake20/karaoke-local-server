import { useEffect, useState } from 'react';
import { broadcastingAuthUrl, createRealtime, errorMessage } from '@karaoke/api-client';
import type { RealtimeStatus } from '@karaoke/api-client';
import {
  LICENSE_INFO_STATUS_LABELS,
  ROOM_STATUS_LABELS,
  buildWarningMessage,
  can,
  computeLiveRemainingSeconds,
  formatCountdown,
  formatDateTime,
  formatIDR,
  formatNumberID,
  getSessionWarningLevel,
  labelFor,
  sessionProgressPercent,
} from '@karaoke/shared';
import type { Dashboard, LicenseInfo, LocalRole, RoomSummary } from '@karaoke/shared';
import {
  Alert,
  Badge,
  Button,
  Card,
  LoadingState,
  PageHeader,
  StatCard,
  useInterval,
  useResource,
  useToast,
} from '@karaoke/ui';
import { api, env } from '../api';
import { EndSessionModal, ExtendSessionModal, StartSessionModal } from '../components/SessionModals';
import { ReceiptModal } from '../components/ReceiptModal';
import type { Receipt } from '@karaoke/shared';

function roomStatusTone(status: string): 'success' | 'info' | 'warning' | 'neutral' {
  if (status === 'available') return 'success';
  if (status === 'occupied') return 'info';
  if (status === 'maintenance') return 'warning';
  return 'neutral';
}

function licenseStatusTone(status: LicenseInfo['status']): 'success' | 'info' | 'warning' | 'danger' | 'neutral' {
  if (status === 'active') return 'success';
  if (status === 'trial') return 'info';
  if (status === 'grace_period') return 'warning';
  if (status === 'suspended' || status === 'cancelled' || status === 'expired') return 'danger';
  return 'neutral';
}

function realtimeBadge(status: RealtimeStatus): { label: string; tone: 'success' | 'warning' | 'info' | 'neutral' } {
  if (status === 'connected') return { label: 'Realtime aktif', tone: 'success' };
  if (status === 'connecting') return { label: 'Menghubungkan realtime…', tone: 'info' };
  if (status === 'polling') return { label: 'Mode polling', tone: 'warning' };
  return { label: 'Realtime nonaktif', tone: 'neutral' };
}

export function DashboardPage({ role }: { role: LocalRole }) {
  const toast = useToast();
  const dashboard = useResource<Dashboard>(() => api.getDashboard(), []);
  const reload = dashboard.reload;
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [realtimeStatus, setRealtimeStatus] = useState<RealtimeStatus>('stopped');
  const [lockingId, setLockingId] = useState<string | null>(null);
  const [licenseRefreshing, setLicenseRefreshing] = useState(false);
  const [licenseError, setLicenseError] = useState<string | null>(null);
  const [startRoom, setStartRoom] = useState<RoomSummary | null>(null);
  const [extendRoom, setExtendRoom] = useState<RoomSummary | null>(null);
  const [endRoom, setEndRoom] = useState<RoomSummary | null>(null);
  const [receipt, setReceipt] = useState<Receipt | null>(null);

  useInterval(() => setNowMs(Date.now()), 1000);

  useEffect(() => {
    const token = api.getToken();
    if (!token) return;
    const client = createRealtime({
      wsUrl: env.localWsUrl,
      appKey: env.reverbAppKey,
      authUrl: broadcastingAuthUrl(env.localApiUrl),
      token,
      channels: ['site.monitoring'],
      onStatus: setRealtimeStatus,
      onEvent: (event) => {
        if (event.event === 'site.monitoring') reload();
      },
    });
    client.start();
    return () => client.stop();
  }, [reload]);

  useInterval(reload, realtimeStatus === 'connected' ? 30000 : 5000);

  const handleToggleLock = async (room: RoomSummary) => {
    setLockingId(room.id);
    try {
      const updated = await api.toggleRoomLock(room.id);
      toast.notify(
        updated.is_tablet_locked ? `Tablet ${room.name} dikunci.` : `Kunci tablet ${room.name} dibuka.`,
        'success',
      );
      reload();
    } catch (caught) {
      toast.notify(errorMessage(caught), 'error');
    } finally {
      setLockingId(null);
    }
  };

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

  const data = dashboard.data;
  const realtime = realtimeBadge(realtimeStatus);
  const license = data?.license ?? null;

  return (
    <div>
      <PageHeader
        title="Dashboard"
        subtitle={data ? `${data.site.name} · ${data.site.site_code}` : 'Ringkasan operasional site'}
        actions={
          <>
            <Badge tone={realtime.tone}>{realtime.label}</Badge>
            <Button variant="secondary" onClick={reload} loading={dashboard.loading && Boolean(data)}>
              Muat ulang
            </Button>
          </>
        }
      />

      {dashboard.loading && !data ? <LoadingState label="Memuat dashboard…" /> : null}

      {dashboard.error ? (
        <Alert
          tone="danger"
          title="Gagal memuat dashboard"
          actions={
            <Button size="sm" variant="secondary" onClick={reload}>
              Coba lagi
            </Button>
          }
        >
          {errorMessage(dashboard.error)}
        </Alert>
      ) : null}

      {data && license ? (
        <div className="kk-stack">
          <div className="kk-stat-grid">
            <StatCard label="Sesi Aktif" value={formatNumberID(data.stats.active_sessions)} />
            <StatCard label="Ruangan Tersedia" value={formatNumberID(data.stats.available_rooms)} tone="success" />
            <StatCard label="Ruangan Terisi" value={formatNumberID(data.stats.occupied_rooms)} />
            <StatCard
              label="Dalam Perawatan"
              value={formatNumberID(data.stats.maintenance_rooms)}
              tone={data.stats.maintenance_rooms > 0 ? 'warning' : 'default'}
            />
            <StatCard
              label="Pendapatan Hari Ini"
              value={formatIDR(data.stats.today_revenue)}
              hint={`${formatNumberID(data.stats.today_transactions)} transaksi`}
              tone="success"
            />
            <StatCard label="Sesi Hari Ini" value={formatNumberID(data.stats.today_sessions)} />
          </div>

          {!license.can_start_session ? (
            <Alert tone="warning" title="Sesi baru sedang diblokir">
              Status lisensi <strong>{labelFor(LICENSE_INFO_STATUS_LABELS, license.status)}</strong> tidak mengizinkan sesi
              baru dimulai. Sesi yang sudah berjalan tetap dapat diakhiri dan dibayar.
            </Alert>
          ) : null}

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
                {license.last_verified_online_at ? formatDateTime(license.last_verified_online_at) : 'belum pernah'}
              </div>
            </div>
          </Card>

          <div>
            <h2 className="kk-section-title">Ruangan</h2>
            {data.rooms.length === 0 ? (
              <Card>
                <p className="kk-muted">Belum ada ruangan terdaftar di site ini.</p>
              </Card>
            ) : (
              <div className="kk-room-grid">
                {data.rooms.map((room) => (
                  <RoomCard
                    key={room.id}
                    room={room}
                    serverTime={data.server_time}
                    nowMs={nowMs}
                    license={license}
                    locking={lockingId === room.id}
                    onStart={() => setStartRoom(room)}
                    onExtend={() => setExtendRoom(room)}
                    onEnd={() => setEndRoom(room)}
                    onToggleLock={() => void handleToggleLock(room)}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      ) : null}

      {startRoom ? (
        <StartSessionModal
          room={startRoom}
          onClose={() => setStartRoom(null)}
          onStarted={(response) => {
            toast.notify(
              `Sesi ${startRoom.name} dimulai. Pembayaran ${response.transaction.receipt_number} tersimpan.`,
              'success',
            );
            setStartRoom(null);
            setReceipt(response.receipt);
            reload();
          }}
        />
      ) : null}

      {extendRoom && extendRoom.session ? (
        <ExtendSessionModal
          roomName={extendRoom.name}
          session={extendRoom.session}
          onClose={() => setExtendRoom(null)}
          onExtended={(response) => {
            toast.notify(
              `Sesi ${extendRoom.name} diperpanjang. Pembayaran ${response.transaction.receipt_number} tersimpan.`,
              'success',
            );
            setExtendRoom(null);
            setReceipt(response.receipt);
            reload();
          }}
        />
      ) : null}

      {endRoom && endRoom.session ? (
        <EndSessionModal
          room={endRoom}
          session={endRoom.session}
          onClose={() => setEndRoom(null)}
          onEnded={(response) => {
            if (response.receipt) {
              toast.notify(
                `Sesi ${endRoom.name} selesai. Pembayaran ${response.transaction?.receipt_number ?? response.receipt.receipt_number} tersimpan.`,
                'success',
              );
              setReceipt(response.receipt);
            } else {
              toast.notify(`Sesi ${endRoom.name} diakhiri.`, 'success');
            }
            setEndRoom(null);
            reload();
          }}
        />
      ) : null}

      {receipt ? <ReceiptModal receipt={receipt} onClose={() => setReceipt(null)} /> : null}
    </div>
  );
}

function RoomCard({
  room,
  serverTime,
  nowMs,
  license,
  locking,
  onStart,
  onExtend,
  onEnd,
  onToggleLock,
}: {
  room: RoomSummary;
  serverTime: string;
  nowMs: number;
  license: LicenseInfo;
  locking: boolean;
  onStart: () => void;
  onExtend: () => void;
  onEnd: () => void;
  onToggleLock: () => void;
}) {
  const session = room.session;
  const remaining = session ? computeLiveRemainingSeconds(room.remaining_seconds, serverTime, nowMs) : 0;
  const warningLevel = session ? getSessionWarningLevel(remaining) : 'normal';
  const progress = session ? sessionProgressPercent(session.started_at, session.scheduled_end_at, nowMs) : 0;

  return (
    <article className={`kk-room-card${session ? ' kk-room-card-busy' : ''}`}>
      <div className="kk-room-head">
        <div>
          <h3 className="kk-room-name">{room.name}</h3>
          <p className="kk-room-meta">
            {room.room_type_name} · {formatIDR(room.hourly_rate)}/jam
          </p>
        </div>
        <div className="kk-row" style={{ gap: '0.3rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          <Badge tone={roomStatusTone(room.status)}>{labelFor(ROOM_STATUS_LABELS, room.status)}</Badge>
          {room.is_tablet_locked ? <Badge tone="warning">Tablet terkunci</Badge> : null}
        </div>
      </div>

      <div className="kk-room-devices">
        <Badge tone={room.device_online ? 'success' : 'neutral'}>
          Room Client {room.device_online ? 'online' : 'offline'}
        </Badge>
        <Badge tone={room.tablet_online ? 'success' : 'neutral'}>
          Tablet {room.tablet_online ? 'online' : 'offline'}
        </Badge>
        {session ? <Badge tone="info">Antrean {room.queue_count}</Badge> : null}
      </div>

      {session ? (
        <div className="kk-room-session">
          <div className="kk-timer-row">
            <span className={`kk-timer${warningLevel === 'warning' || warningLevel === 'ended' ? ' kk-timer-warning' : ''}`}>
              {formatCountdown(remaining)}
            </span>
            <span className="kk-muted">s.d. {formatDateTime(session.scheduled_end_at)}</span>
          </div>
          <div className="kk-progress" aria-hidden="true">
            <div className="kk-progress-bar" style={{ width: `${progress}%` }} />
          </div>
          {warningLevel === 'ended' ? (
            <Alert tone="danger">
              {session.is_prepaid
                ? 'Waktu sesi telah habis. Sesi akan diakhiri otomatis tanpa tagihan tambahan.'
                : 'Waktu sesi telah habis. Segera akhiri sesi dan proses pembayaran.'}
            </Alert>
          ) : warningLevel === 'warning' ? (
            <Alert tone="warning">{buildWarningMessage(remaining)}</Alert>
          ) : null}
          <p className="kk-hint">
            {session.duration_minutes} menit · mulai {formatDateTime(session.started_at)} · kasir {session.cashier_name}
            {session.is_prepaid ? ' · dibayar di muka' : ''}
          </p>
        </div>
      ) : (
        <p className="kk-room-meta">
          {room.status === 'maintenance' ? 'Ruangan sedang dalam perawatan.' : 'Ruangan siap dipakai.'}
        </p>
      )}

      <div className="kk-room-actions">
        {session ? (
          <>
            <Button
              size="sm"
              variant="secondary"
              onClick={onExtend}
              disabled={!license.can_extend_session}
              title={!license.can_extend_session ? 'Perpanjangan dibatasi oleh status lisensi' : undefined}
            >
              Perpanjang
            </Button>
            <Button size="sm" variant="success" onClick={onEnd}>
              {session.is_prepaid ? 'Akhiri Sesi' : 'Akhiri & Bayar'}
            </Button>
          </>
        ) : (
          <Button
            size="sm"
            onClick={onStart}
            disabled={room.status !== 'available' || !license.can_start_session}
            title={
              !license.can_start_session
                ? 'Sesi baru diblokir oleh status lisensi'
                : room.status !== 'available'
                  ? 'Ruangan tidak tersedia'
                  : undefined
            }
          >
            Mulai Sesi
          </Button>
        )}
        <Button size="sm" variant="secondary" onClick={onToggleLock} loading={locking} disabled={locking}>
          {room.is_tablet_locked ? 'Buka Kunci Tablet' : 'Kunci Tablet'}
        </Button>
      </div>
    </article>
  );
}
