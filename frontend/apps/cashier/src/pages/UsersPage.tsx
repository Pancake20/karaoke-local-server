import { useState } from 'react';
import type { FormEvent } from 'react';
import { errorMessage } from '@karaoke/api-client';
import { LOCAL_ROLE_LABELS, formatDate, labelFor, validateUserForm } from '@karaoke/shared';
import type { FormErrors, LocalRole, LocalUser, LocalUserInput } from '@karaoke/shared';
import {
  Alert,
  Badge,
  Button,
  CheckboxField,
  DataTable,
  Modal,
  PageHeader,
  Select,
  TextInput,
  alertError,
  alertSuccess,
  confirmAction,
  useResource,
} from '@karaoke/ui';
import type { Column } from '@karaoke/ui';
import { api } from '../api';

const ROLE_OPTIONS: readonly LocalRole[] = ['owner', 'cashier'];

export function UsersPage({ currentUser }: { currentUser: LocalUser }) {
  const { data, error, loading, reload } = useResource<LocalUser[]>(() => api.listUsers(), []);
  const [editing, setEditing] = useState<LocalUser | 'create' | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const handleDelete = async (user: LocalUser) => {
    const confirmed = await confirmAction({
      title: 'Hapus pengguna?',
      text: `Pengguna "${user.name}" (${user.email}) akan dihapus. Owner aktif terakhir tidak dapat dihapus oleh sistem.`,
      confirmLabel: 'Hapus Pengguna',
      danger: true,
    });
    if (!confirmed) return;

    setDeletingId(user.id);
    try {
      await api.deleteUser(user.id);
      void alertSuccess(`Pengguna "${user.name}" dihapus.`);
      reload();
    } catch (caught) {
      void alertError(errorMessage(caught));
    } finally {
      setDeletingId(null);
    }
  };

  const columns: Column<LocalUser>[] = [
    { key: 'name', header: 'Nama', render: (row) => <strong>{row.name}</strong> },
    { key: 'email', header: 'Email' },
    {
      key: 'role',
      header: 'Role',
      render: (row) => (
        <Badge tone={row.role === 'owner' ? 'accent' : 'info'}>{labelFor(LOCAL_ROLE_LABELS, row.role)}</Badge>
      ),
    },
    {
      key: 'is_active',
      header: 'Status',
      render: (row) => (
        <Badge tone={row.is_active ? 'success' : 'neutral'}>{row.is_active ? 'Aktif' : 'Nonaktif'}</Badge>
      ),
    },
    { key: 'created_at', header: 'Dibuat', render: (row) => formatDate(row.created_at) },
    {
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
            disabled={row.id === currentUser.id || deletingId === row.id}
            title={row.id === currentUser.id ? 'Tidak dapat menghapus akun sendiri' : undefined}
            onClick={() => void handleDelete(row)}
          >
            Hapus
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Pengguna"
        subtitle="Kelola akun owner dan kasir di server lokal."
        actions={
          <>
            <Button variant="secondary" onClick={reload} loading={loading && Boolean(data)}>
              Muat ulang
            </Button>
            <Button onClick={() => setEditing('create')}>Tambah Pengguna</Button>
          </>
        }
      />

      {error ? (
        <Alert
          tone="danger"
          title="Gagal memuat pengguna"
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
        empty="Belum ada pengguna."
        caption="Daftar pengguna"
      />

      {editing ? (
        <UserFormModal
          user={editing === 'create' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(saved, isCreate) => {
            void alertSuccess(isCreate ? `Pengguna "${saved.name}" dibuat.` : `Pengguna "${saved.name}" diperbarui.`);
            setEditing(null);
            reload();
          }}
        />
      ) : null}
    </div>
  );
}

function UserFormModal({
  user,
  onClose,
  onSaved,
}: {
  user: LocalUser | null;
  onClose: () => void;
  onSaved: (user: LocalUser, isCreate: boolean) => void;
}) {
  const [name, setName] = useState(user?.name ?? '');
  const [email, setEmail] = useState(user?.email ?? '');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<LocalRole>(user?.role ?? 'cashier');
  const [isActive, setIsActive] = useState(user?.is_active ?? true);
  const [errors, setErrors] = useState<FormErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setServerError(null);
    const validation = validateUserForm({ name, email, password, role }, { requirePassword: user === null });
    setErrors(validation);
    if (Object.keys(validation).length > 0) return;
    setSaving(true);
    try {
      const payload: LocalUserInput = {
        name: name.trim(),
        email: email.trim(),
        role,
        is_active: isActive,
        ...(password ? { password } : {}),
      };
      const saved = user ? await api.updateUser(user.id, payload) : await api.createUser(payload);
      onSaved(saved, user === null);
    } catch (caught) {
      setServerError(errorMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      title={user ? 'Edit Pengguna' : 'Tambah Pengguna'}
      onClose={saving ? undefined : onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Batal
          </Button>
          <Button type="submit" form="user-form" loading={saving}>
            Simpan
          </Button>
        </>
      }
    >
      <form id="user-form" onSubmit={handleSubmit} noValidate>
        {serverError ? (
          <Alert tone="danger" title="Gagal menyimpan">
            {serverError}
          </Alert>
        ) : null}
        <TextInput
          label="Nama"
          value={name}
          onChange={(event) => setName(event.target.value)}
          error={errors.name}
          required
        />
        <TextInput
          label="Email"
          type="email"
          autoComplete="off"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          error={errors.email}
          required
        />
        <div className="kk-form-row">
          <TextInput
            label={user ? 'Kata Sandi Baru (opsional)' : 'Kata Sandi'}
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            error={errors.password}
            hint={user ? 'Kosongkan jika tidak ingin mengubah kata sandi.' : 'Minimal 8 karakter.'}
            required={user === null}
          />
          <Select
            label="Role"
            value={role}
            onChange={(event) => setRole(event.target.value as LocalRole)}
            options={ROLE_OPTIONS.map((value) => ({ value, label: labelFor(LOCAL_ROLE_LABELS, value) }))}
            error={errors.role}
          />
        </div>
        <CheckboxField
          label="Akun aktif"
          checked={isActive}
          onChange={(event) => setIsActive(event.target.checked)}
        />
        <p className="kk-hint">
          Sistem menolak menghapus atau menurunkan role owner aktif terakhir, serta menolak menghapus akun sendiri.
        </p>
      </form>
    </Modal>
  );
}
