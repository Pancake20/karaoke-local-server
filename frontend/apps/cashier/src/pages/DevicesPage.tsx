import { useMemo, useState } from 'react';
import { errorMessage } from '@karaoke/api-client';
import { DEVICE_TYPE_LABELS, can, formatDateTime } from '@karaoke/shared';
import type { DeviceRow, DeviceType, LocalRole, Room } from '@karaoke/shared';
import {
  Alert,
  Badge,
  Button,
  DataTable,
  PageHeader,
  alertError,
  alertSuccess,
  confirmAction,
  useInterval,
  useResource,
} from '@karaoke/ui';
import type { Column } from '@karaoke/ui';
import { api } from '../api';
import { PairingCodeModal } from '../components/PairingCodeModal';

interface LoadedData {
  devices: DeviceRow[];
  rooms: Room[];
}

export function DevicesPage({ role }: { role: LocalRole }) {
  const canManage = can(role, 'devices.manage');
  const { data, error, loading, reload } = useResource<LoadedData>(async () => {
    const [devices, rooms] = await Promise.all([api.listDevices(), api.listRooms()]);
    return { devices, rooms };
  }, []);
  const [pairingRoom, setPairingRoom] = useState<{ id: string; name: string } | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  useInterval(reload, 15000);

  const rows = useMemo<DeviceRow[]>(() => {
    if (!data) return [];
    const byRoom = new Map(data.devices.map((row) => [row.room_id, row]));
    return data.rooms.map(
      (room) =>
        byRoom.get(room.id) ?? {
          room_id: room.id,
          room_name: room.name,
          room_client_online: false,
          tablet_online: false,
          room_client_last_seen_at: null,
          tablet_last_seen_at: null,
        },
    );
  }, [data]);

  const handleRevoke = async (row: DeviceRow, deviceType: DeviceType) => {
    const label = DEVICE_TYPE_LABELS[deviceType];
    const confirmed = await confirmAction({
      title: 'Cabut perangkat?',
      text: `${label} di ${row.room_name} akan dicabut. Perangkat tersebut harus melakukan pairing ulang untuk dapat mengakses ruangan.`,
      confirmLabel: 'Cabut Perangkat',
      danger: true,
    });
    if (!confirmed) return;

    const key = `${row.room_id}:${deviceType}`;
    setBusyKey(key);
    try {
      await api.revokeDevice(row.room_id, deviceType);
      void alertSuccess(`${label} di ${row.room_name} dicabut.`);
      reload();
    } catch (caught) {
      void alertError(errorMessage(caught));
    } finally {
      setBusyKey(null);
    }
  };

  const columns: Column<DeviceRow>[] = [
    { key: 'room_name', header: 'Ruangan', render: (row) => <strong>{row.room_name}</strong> },
    {
      key: 'room_client',
      header: 'Room Client',
      render: (row) => (
        <div style={{ fontSize: '0.85rem' }}>
          <Badge tone={row.room_client_online ? 'success' : 'neutral'}>
            {row.room_client_online ? 'Online' : 'Offline'}
          </Badge>
          <div className="kk-muted" style={{ marginTop: '0.2rem' }}>
            Terakhir aktif:{' '}
            {row.room_client_last_seen_at ? formatDateTime(row.room_client_last_seen_at) : 'belum pernah'}
          </div>
        </div>
      ),
    },
    {
      key: 'tablet',
      header: 'Tablet',
      render: (row) => (
        <div style={{ fontSize: '0.85rem' }}>
          <Badge tone={row.tablet_online ? 'success' : 'neutral'}>{row.tablet_online ? 'Online' : 'Offline'}</Badge>
          <div className="kk-muted" style={{ marginTop: '0.2rem' }}>
            Terakhir aktif: {row.tablet_last_seen_at ? formatDateTime(row.tablet_last_seen_at) : 'belum pernah'}
          </div>
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Aksi',
      render: (row) => (
        <div className="kk-table-actions">
          <Button
            size="sm"
            onClick={() => setPairingRoom({ id: row.room_id, name: row.room_name })}
          >
            Kode Pairing
          </Button>
          {canManage ? (
            <>
              <Button
                size="sm"
                variant="secondary"
                disabled={(!row.room_client_online && !row.room_client_last_seen_at) || busyKey === `${row.room_id}:room_client`}
                onClick={() => void handleRevoke(row, 'room_client')}
              >
                Cabut {DEVICE_TYPE_LABELS.room_client}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={(!row.tablet_online && !row.tablet_last_seen_at) || busyKey === `${row.room_id}:tablet`}
                onClick={() => void handleRevoke(row, 'tablet')}
              >
                Cabut {DEVICE_TYPE_LABELS.tablet}
              </Button>
            </>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Perangkat & Pairing"
        subtitle="Pasangkan room client dan tablet ke ruangan memakai kode pairing 6 digit."
        actions={
          <Button variant="secondary" onClick={reload} loading={loading && Boolean(data)}>
            Muat ulang
          </Button>
        }
      />

      <Alert tone="info" title="Cara kerja pairing">
        Kode pairing terdiri dari 6 digit angka dan berlaku terbatas (default 30 menit). Kode bersifat sekali pakai;
        membuat kode baru otomatis membatalkan kode sebelumnya untuk ruangan yang sama. Perangkat yang dipasangkan
        menerima device token sekali saja.
      </Alert>

      {error ? (
        <Alert
          tone="danger"
          title="Gagal memuat perangkat"
          actions={
            <Button size="sm" variant="secondary" onClick={reload}>
              Coba lagi
            </Button>
          }
        >
          {errorMessage(error)}
        </Alert>
      ) : null}

      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(row) => row.room_id}
        loading={loading && !data}
        empty="Belum ada ruangan/perangkat."
        caption="Daftar perangkat per ruangan"
      />

      {pairingRoom ? (
        <PairingCodeModal
          roomId={pairingRoom.id}
          roomName={pairingRoom.name}
          onClose={() => {
            setPairingRoom(null);
            reload();
          }}
        />
      ) : null}
    </div>
  );
}
