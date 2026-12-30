import { useState } from 'react';
import { errorMessage } from '@karaoke/api-client';
import {
  LICENSE_INFO_STATUS_LABELS,
  ROOM_STATUS_LABELS,
  buildWarningMessage,
  can,
  computeLiveRemainingSeconds,
  formatCountdown,
  formatDateTime,
  formatIDR,
  getSessionWarningLevel,
  labelFor,
  sessionProgressPercent,
} from '@karaoke/shared';
import type { LicenseInfo, LocalRole, Receipt, RoomSummary } from '@karaoke/shared';
import { Alert, Badge, Button, Card, LoadingState, PageHeader, useInterval, useToast } from '@karaoke/ui';
import { api } from '../api';
import { EndSessionModal, ExtendSessionModal, StartSessionModal } from '../components/SessionModals';
import { ReceiptModal } from '../components/ReceiptModal';
import { realtimeBadge, roomStatusTone } from '../format';
import { useDashboardData } from '../useDashboardData';

export function OpenSessionPage({
  role,
  onNavigate,
}: {
  role: LocalRole;
  onNavigate: (to: string) => void;
}) {
  if (!can(role, 'sessions.operate')) {
    return (
      <Alert
        tone="warning"
        title="Akses ditolak"
        actions={
          <Button size="sm" variant="secondary" onClick={() => onNavigate('/')}>
            Ke Dashboard
          </Button>
        }
      >
        Hanya pengguna dengan izin operasi sesi yang dapat membuka halaman Buka Sesi.
      </Alert>
    );
  }
  return <OpenSessionContent role={role} />;
}

function OpenSessionContent({ role }: { role: LocalRole }) {
  const toast = useToast();
  const { data, error, loading, reload, realtimeStatus } = useDashboardData();
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [lockingId, setLockingId] = useState<string | null>(null);
  const [startRoom, setStartRoom] = useState<RoomSummary | null>(null);
  const [extendRoom, setExtendRoom] = useState<RoomSummary | null>(null);
  const [endRoom, setEndRoom] = useState<RoomSummary | null>(null);
  const [receipt, setReceipt] = useState<Receipt | null>(null);

  useInterval(() => setNowMs(Date.now()), 1000);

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

  const license = data?.license ?? null;
  const realtime = realtimeBadge(realtimeStatus);

  return (
    <div>
      <PageHeader
        title="Buka Sesi"
        subtitle={data ? `${data.site.name} · ${data.site.site_code}` : 'Operasional sesi dan ruangan'}
        actions={
          <>
            <Badge tone={realtime.tone}>{realtime.label}</Badge>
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

      {data && license ? (
        <div className="kk-stack">
          {!license.can_start_session ? (
            <Alert tone="warning" title="Sesi baru sedang diblokir">
              Status lisensi <strong>{labelFor(LICENSE_INFO_STATUS_LABELS, license.status)}</strong> tidak
              mengizinkan sesi baru dimulai. Sesi yang sudah berjalan tetap dapat diakhiri dan dibayar.
            </Alert>
          ) : null}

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
          role={role}
          onClose={() => setExtendRoom(null)}
          onExtended={(response) => {
            if (response.mode === 'free') {
              toast.notify(
                `Tambahan durasi gratis +${response.added_minutes ?? 0} menit untuk ${extendRoom.name} tersimpan.`,
                'success',
              );
            } else {
              toast.notify(
                `Sesi ${extendRoom.name} diperpanjang. Pembayaran ${response.transaction?.receipt_number ?? ''} tersimpan.`,
                'success',
              );
              if (response.receipt) setReceipt(response.receipt);
            }
            setExtendRoom(null);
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
        {session && (session.unpaid_bill_amount ?? 0) > 0 ? (
          <Badge tone="warning">Open Bill {formatIDR(session.unpaid_bill_amount ?? 0)}</Badge>
        ) : null}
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
              {session.is_prepaid && (session.unpaid_bill_amount ?? 0) === 0 ? 'Akhiri Sesi' : 'Akhiri & Bayar'}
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
