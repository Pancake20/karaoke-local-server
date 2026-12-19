import { useState } from 'react';
import type { FormEvent } from 'react';
import { errorMessage } from '@karaoke/api-client';
import { can, formatIDR, parseAmountInput, validateRoomTypeForm } from '@karaoke/shared';
import type { FormErrors, LocalRole, RoomType } from '@karaoke/shared';
import {
  Alert,
  Button,
  ConfirmDialog,
  DataTable,
  Modal,
  PageHeader,
  TextArea,
  TextInput,
  useResource,
  useToast,
} from '@karaoke/ui';
import type { Column } from '@karaoke/ui';
import { api } from '../api';

export function RoomTypesPage({ role }: { role: LocalRole }) {
  const toast = useToast();
  const canManage = can(role, 'roomTypes.manage');
  const { data, error, loading, reload } = useResource<RoomType[]>(() => api.listRoomTypes(), []);
  const [editing, setEditing] = useState<RoomType | 'create' | null>(null);
  const [deleting, setDeleting] = useState<RoomType | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleDelete = async () => {
    if (!deleting) return;
    setBusy(true);
    setDeleteError(null);
    try {
      await api.deleteRoomType(deleting.id);
      toast.notify(`Tipe ruangan "${deleting.name}" dihapus.`, 'success');
      setDeleting(null);
      reload();
    } catch (caught) {
      setDeleteError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const columns: Column<RoomType>[] = [
    { key: 'name', header: 'Nama Tipe', render: (row) => <strong>{row.name}</strong> },
    {
      key: 'hourly_rate',
      header: 'Tarif Flat / Jam',
      align: 'right',
      render: (row) => <strong>{formatIDR(row.hourly_rate)}</strong>,
    },
    {
      key: 'description',
      header: 'Deskripsi',
      render: (row) => row.description || <span className="kk-muted">—</span>,
    },
  ];

  if (canManage) {
    columns.push({
      key: 'actions',
      header: 'Aksi',
      render: (row) => (
        <div className="kk-table-actions">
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
        </div>
      ),
    });
  }

  return (
    <div>
      <PageHeader
        title="Tipe Ruangan"
        subtitle="Templat nama, deskripsi, dan tarif flat per jam untuk ruangan."
        actions={
          <>
            <Button variant="secondary" onClick={reload} loading={loading && Boolean(data)}>
              Muat ulang
            </Button>
            {canManage ? (
              <Button onClick={() => setEditing('create')}>Tambah Tipe</Button>
            ) : null}
          </>
        }
      />

      {!canManage ? (
        <Alert tone="info" title="Mode baca-saja">
          Hanya owner yang dapat mengelola tipe ruangan.
        </Alert>
      ) : null}

      {error ? (
        <Alert
          tone="danger"
          title="Gagal memuat tipe ruangan"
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
        rows={data ?? []}
        rowKey={(row) => row.id}
        loading={loading && !data}
        empty="Belum ada tipe ruangan."
        caption="Daftar tipe ruangan"
      />

      {editing ? (
        <RoomTypeFormModal
          roomType={editing === 'create' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(saved, isCreate) => {
            toast.notify(
              isCreate ? `Tipe ruangan "${saved.name}" dibuat.` : `Tipe ruangan "${saved.name}" diperbarui.`,
              'success',
            );
            setEditing(null);
            reload();
          }}
        />
      ) : null}

      <ConfirmDialog
        open={Boolean(deleting)}
        title="Hapus tipe ruangan?"
        message={
          <div>
            <p>
              Tipe ruangan <strong>{deleting?.name}</strong> akan dihapus. Tipe yang masih dipakai ruangan dapat ditolak
              oleh server.
            </p>
            {deleteError ? <Alert tone="danger">{deleteError}</Alert> : null}
          </div>
        }
        confirmLabel="Hapus Tipe"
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

function RoomTypeFormModal({
  roomType,
  onClose,
  onSaved,
}: {
  roomType: RoomType | null;
  onClose: () => void;
  onSaved: (roomType: RoomType, isCreate: boolean) => void;
}) {
  const [name, setName] = useState(roomType?.name ?? '');
  const [hourlyRate, setHourlyRate] = useState(String(roomType?.hourly_rate ?? ''));
  const [description, setDescription] = useState(roomType?.description ?? '');
  const [errors, setErrors] = useState<FormErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const parsedRate = parseAmountInput(hourlyRate);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setServerError(null);
    const payload = { name: name.trim(), hourly_rate: parsedRate, description: description.trim() };
    const validation = validateRoomTypeForm(payload);
    setErrors(validation);
    if (Object.keys(validation).length > 0) return;
    setSaving(true);
    try {
      const saved = roomType
        ? await api.updateRoomType(roomType.id, payload)
        : await api.createRoomType(payload);
      onSaved(saved, roomType === null);
    } catch (caught) {
      setServerError(errorMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      title={roomType ? 'Edit Tipe Ruangan' : 'Tambah Tipe Ruangan'}
      onClose={saving ? undefined : onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Batal
          </Button>
          <Button type="submit" form="room-type-form" loading={saving}>
            Simpan
          </Button>
        </>
      }
    >
      <form id="room-type-form" onSubmit={handleSubmit} noValidate>
        {serverError ? (
          <Alert tone="danger" title="Gagal menyimpan">
            {serverError}
          </Alert>
        ) : null}
        <TextInput
          label="Nama Tipe"
          value={name}
          onChange={(event) => setName(event.target.value)}
          error={errors.name}
          placeholder="Reguler"
          required
        />
        <TextInput
          label="Tarif Flat / Jam (Rp)"
          inputMode="numeric"
          value={hourlyRate}
          onChange={(event) => setHourlyRate(event.target.value)}
          error={errors.hourly_rate}
          hint={`Terbaca: ${formatIDR(parsedRate)}`}
          required
        />
        <TextArea
          label="Deskripsi"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          rows={2}
          placeholder="Ruangan 4 orang"
        />
      </form>
    </Modal>
  );
}
