import { useState } from 'react';
import type { FormEvent } from 'react';
import { errorMessage } from '@karaoke/api-client';
import {
  ROOM_STATUSES,
  ROOM_STATUS_LABELS,
  can,
  formatIDR,
  parseAmountInput,
  validateRoomForm,
} from '@karaoke/shared';
import type { FormErrors, LocalRole, Room, RoomStatus, RoomType } from '@karaoke/shared';
import {
  Alert,
  Badge,
  Button,
  ConfirmDialog,
  DataTable,
  Modal,
  PageHeader,
  Select,
  TextInput,
  useResource,
  useToast,
} from '@karaoke/ui';
import type { Column } from '@karaoke/ui';
import { api } from '../api';

function statusTone(status: string): 'success' | 'info' | 'warning' | 'neutral' {
  if (status === 'available') return 'success';
  if (status === 'occupied') return 'info';
  if (status === 'maintenance') return 'warning';
  return 'neutral';
}

interface LoadedData {
  rooms: Room[];
  roomTypes: RoomType[];
}

export function RoomsPage({ role }: { role: LocalRole }) {
  const toast = useToast();
  const canManage = can(role, 'rooms.manage');
  const { data, error, loading, reload } = useResource<LoadedData>(async () => {
    const [rooms, roomTypes] = await Promise.all([api.listRooms(), api.listRoomTypes()]);
    return { rooms, roomTypes };
  }, []);
  const [editing, setEditing] = useState<Room | 'create' | null>(null);
  const [deleting, setDeleting] = useState<Room | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [lockingId, setLockingId] = useState<string | null>(null);

  const handleDelete = async () => {
    if (!deleting) return;
    setBusy(true);
    setDeleteError(null);
    try {
      await api.deleteRoom(deleting.id);
      toast.notify(`Ruangan "${deleting.name}" dihapus.`, 'success');
      setDeleting(null);
      reload();
    } catch (caught) {
      setDeleteError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const handleToggleLock = async (room: Room) => {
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

  const columns: Column<Room>[] = [
    {
      key: 'name',
      header: 'Ruangan',
      render: (row) => (
        <div>
          <strong>{row.name}</strong>
          <div className="kk-muted" style={{ fontSize: '0.8rem' }}>
            {row.room_type_name}
          </div>
        </div>
      ),
    },
    {
      key: 'hourly_rate',
      header: 'Tarif Flat / Jam',
      align: 'right',
      render: (row) => <strong>{formatIDR(row.hourly_rate)}</strong>,
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (
        <div className="kk-row" style={{ gap: '0.3rem', flexWrap: 'wrap' }}>
          <Badge tone={statusTone(row.status)}>{ROOM_STATUS_LABELS[row.status] ?? row.status}</Badge>
          {row.is_tablet_locked ? <Badge tone="warning">Tablet terkunci</Badge> : null}
        </div>
      ),
    },
    {
      key: 'devices',
      header: 'Perangkat',
      render: (row) => (
        <div className="kk-row" style={{ gap: '0.3rem', flexWrap: 'wrap' }}>
          <Badge tone={row.device_online ? 'success' : 'neutral'}>
            Client {row.device_online ? 'online' : 'offline'}
          </Badge>
          <Badge tone={row.tablet_online ? 'success' : 'neutral'}>
            Tablet {row.tablet_online ? 'online' : 'offline'}
          </Badge>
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
            variant="secondary"
            onClick={() => void handleToggleLock(row)}
            loading={lockingId === row.id}
            disabled={lockingId === row.id}
          >
            {row.is_tablet_locked ? 'Buka Kunci' : 'Kunci Tablet'}
          </Button>
          {canManage ? (
            <>
              <Button size="sm" variant="secondary" onClick={() => setEditing(row)}>
                Edit
              </Button>
              <Button
                size="sm"
                variant="danger"
                onClick={() => {
                  setDeleteError(null);
                  setDeleting(row);
                }}
              >
                Hapus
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
        title="Ruangan"
        subtitle="Kelola ruangan karaoke dengan tarif flat per jam."
        actions={
          <>
            <Button variant="secondary" onClick={reload} loading={loading && Boolean(data)}>
              Muat ulang
            </Button>
            {canManage ? (
              <Button onClick={() => setEditing('create')} disabled={!data}>
                Tambah Ruangan
              </Button>
            ) : null}
          </>
        }
      />

      {!canManage ? (
        <Alert tone="info" title="Mode baca-saja">
          Hanya owner yang dapat menambah, mengubah, atau menghapus ruangan. Anda tetap dapat mengunci/membuka tablet.
        </Alert>
      ) : null}

      {error ? (
        <Alert
          tone="danger"
          title="Gagal memuat ruangan"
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
        rows={data?.rooms ?? []}
        rowKey={(row) => row.id}
        loading={loading && !data}
        empty="Belum ada ruangan."
        caption="Daftar ruangan"
      />

      {editing && data ? (
        <RoomFormModal
          room={editing === 'create' ? null : editing}
          roomTypes={data.roomTypes}
          onClose={() => setEditing(null)}
          onSaved={(saved, isCreate) => {
            toast.notify(isCreate ? `Ruangan "${saved.name}" dibuat.` : `Ruangan "${saved.name}" diperbarui.`, 'success');
            setEditing(null);
            reload();
          }}
        />
      ) : null}

      <ConfirmDialog
        open={Boolean(deleting)}
        title="Hapus ruangan?"
        message={
          <div>
            <p>
              Ruangan <strong>{deleting?.name}</strong> akan dihapus permanen. Ruangan dengan sesi aktif tidak dapat
              dihapus.
            </p>
            {deleteError ? <Alert tone="danger">{deleteError}</Alert> : null}
          </div>
        }
        confirmLabel="Hapus Ruangan"
        loading={busy}
        onConfirm={() => void handleDelete()}
        onCancel={() => {
          setDeleting(null);
          setDeleteError(null);
        }}
      />
    </div>
  );
}

function RoomFormModal({
  room,
  roomTypes,
  onClose,
  onSaved,
}: {
  room: Room | null;
  roomTypes: RoomType[];
  onClose: () => void;
  onSaved: (room: Room, isCreate: boolean) => void;
}) {
  const [name, setName] = useState(room?.name ?? '');
  const [roomTypeId, setRoomTypeId] = useState(room?.room_type_id ?? roomTypes[0]?.id ?? '');
  const [hourlyRate, setHourlyRate] = useState(
    String(room?.hourly_rate ?? roomTypes[0]?.hourly_rate ?? ''),
  );
  const [status, setStatus] = useState<RoomStatus>(room?.status ?? 'available');
  const [errors, setErrors] = useState<FormErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handleRoomTypeChange = (value: string) => {
    setRoomTypeId(value);
    if (!room) {
      const type = roomTypes.find((item) => item.id === value);
      if (type) setHourlyRate(String(type.hourly_rate));
    }
  };

  const parsedRate = parseAmountInput(hourlyRate);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setServerError(null);
    const payload = {
      name: name.trim(),
      room_type_id: roomTypeId,
      hourly_rate: parsedRate,
      status,
    };
    const validation = validateRoomForm(payload);
    setErrors(validation);
    if (Object.keys(validation).length > 0) return;
    setSaving(true);
    try {
      const saved = room ? await api.updateRoom(room.id, payload) : await api.createRoom(payload);
      onSaved(saved, room === null);
    } catch (caught) {
      setServerError(errorMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      title={room ? 'Edit Ruangan' : 'Tambah Ruangan'}
      onClose={saving ? undefined : onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Batal
          </Button>
          <Button type="submit" form="room-form" loading={saving}>
            Simpan
          </Button>
        </>
      }
    >
      <form id="room-form" onSubmit={handleSubmit} noValidate>
        {serverError ? (
          <Alert tone="danger" title="Gagal menyimpan">
            {serverError}
          </Alert>
        ) : null}
        <TextInput
          label="Nama Ruangan"
          value={name}
          onChange={(event) => setName(event.target.value)}
          error={errors.name}
          placeholder="Ruang 1"
          required
        />
        <Select
          label="Tipe Ruangan"
          value={roomTypeId}
          onChange={(event) => handleRoomTypeChange(event.target.value)}
          options={roomTypes.map((type) => ({
            value: type.id,
            label: `${type.name} — ${formatIDR(type.hourly_rate)}/jam`,
          }))}
          placeholder="Pilih tipe ruangan"
          error={errors.room_type_id}
          required
        />
        <div className="kk-form-row">
          <TextInput
            label="Tarif Flat / Jam (Rp)"
            inputMode="numeric"
            value={hourlyRate}
            onChange={(event) => setHourlyRate(event.target.value)}
            error={errors.hourly_rate}
            hint={`Terbaca: ${formatIDR(parsedRate)} · tarif flat per jam, tanpa blok waktu.`}
            required
          />
          <Select
            label="Status"
            value={status}
            onChange={(event) => setStatus(event.target.value as RoomStatus)}
            options={ROOM_STATUSES.map((value) => ({ value, label: ROOM_STATUS_LABELS[value] }))}
            error={errors.status}
          />
        </div>
        <p className="kk-hint">
          Ruangan dengan sesi aktif tidak dapat dipindah ke status perawatan. Jumlah ruangan dibatasi oleh lisensi site.
        </p>
      </form>
    </Modal>
  );
}
