import { useState } from 'react';
import type { FormEvent } from 'react';
import { errorMessage } from '@karaoke/api-client';
import {
  TENANT_STATUSES,
  TENANT_STATUS_LABELS,
  formatDate,
  labelFor,
  validateTenantForm,
} from '@karaoke/shared';
import type { FormErrors, Tenant, TenantStatus } from '@karaoke/shared';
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

type Status = TenantStatus;

function statusTone(status: string): 'success' | 'warning' | 'neutral' {
  if (status === 'active') return 'success';
  if (status === 'suspended') return 'warning';
  return 'neutral';
}

export function TenantsPage() {
  const toast = useToast();
  const { data, error, loading, reload } = useResource(() => api.listTenants(), []);
  const [editing, setEditing] = useState<Tenant | 'create' | null>(null);
  const [deleting, setDeleting] = useState<Tenant | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const handleDelete = async () => {
    if (!deleting) return;
    setBusy(true);
    setDeleteError(null);
    try {
      await api.deleteTenant(deleting.id);
      toast.notify(`Tenant "${deleting.name}" dihapus.`, 'success');
      setDeleting(null);
      reload();
    } catch (caught) {
      setDeleteError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const columns: Column<Tenant>[] = [
    { key: 'name', header: 'Nama Tenant', render: (row) => <strong>{row.name}</strong> },
    { key: 'contact_email', header: 'Email Kontak' },
    {
      key: 'status',
      header: 'Status',
      render: (row) => <Badge tone={statusTone(row.status)}>{labelFor(TENANT_STATUS_LABELS, row.status)}</Badge>,
    },
    { key: 'site_count', header: 'Jumlah Site', align: 'right' },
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
            onClick={() => {
              setDeleteError(null);
              setDeleting(row);
            }}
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
        title="Tenant"
        subtitle="Kelola organisasi pemilik site karaoke."
        actions={
          <>
            <Button variant="secondary" onClick={reload} loading={loading && Boolean(data)}>
              Muat ulang
            </Button>
            <Button onClick={() => setEditing('create')}>Tambah Tenant</Button>
          </>
        }
      />

      {error ? (
        <Alert
          tone="danger"
          title="Gagal memuat tenant"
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
        empty="Belum ada tenant."
        caption="Daftar tenant"
      />

      {editing ? (
        <TenantFormModal
          tenant={editing === 'create' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(saved, isCreate) => {
            toast.notify(isCreate ? `Tenant "${saved.name}" dibuat.` : `Tenant "${saved.name}" diperbarui.`, 'success');
            setEditing(null);
            reload();
          }}
        />
      ) : null}

      <ConfirmDialog
        open={Boolean(deleting)}
        title="Hapus tenant?"
        message={
          <div>
            <p>
              Tenant <strong>{deleting?.name}</strong> akan dihapus permanen. Tenant yang masih memiliki site akan
              ditolak oleh server.
            </p>
            {deleteError ? <Alert tone="danger">{deleteError}</Alert> : null}
          </div>
        }
        confirmLabel="Hapus Tenant"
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

function TenantFormModal({
  tenant,
  onClose,
  onSaved,
}: {
  tenant: Tenant | null;
  onClose: () => void;
  onSaved: (tenant: Tenant, isCreate: boolean) => void;
}) {
  const [name, setName] = useState(tenant?.name ?? '');
  const [contactEmail, setContactEmail] = useState(tenant?.contact_email ?? '');
  const [status, setStatus] = useState<Status>(tenant?.status ?? 'active');
  const [errors, setErrors] = useState<FormErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setServerError(null);
    const validation = validateTenantForm({ name, contact_email: contactEmail, status });
    setErrors(validation);
    if (Object.keys(validation).length > 0) return;
    setSaving(true);
    try {
      const payload = { name: name.trim(), contact_email: contactEmail.trim(), status };
      const saved = tenant ? await api.updateTenant(tenant.id, payload) : await api.createTenant(payload);
      onSaved(saved, tenant === null);
    } catch (caught) {
      setServerError(errorMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      title={tenant ? 'Edit Tenant' : 'Tambah Tenant'}
      onClose={saving ? undefined : onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Batal
          </Button>
          <Button type="submit" form="tenant-form" loading={saving}>
            Simpan
          </Button>
        </>
      }
    >
      <form id="tenant-form" onSubmit={handleSubmit} noValidate>
        {serverError ? (
          <Alert tone="danger" title="Gagal menyimpan">
            {serverError}
          </Alert>
        ) : null}
        <TextInput
          label="Nama Tenant"
          value={name}
          onChange={(event) => setName(event.target.value)}
          error={errors.name}
          required
        />
        <TextInput
          label="Email Kontak"
          type="email"
          value={contactEmail}
          onChange={(event) => setContactEmail(event.target.value)}
          error={errors.contact_email}
          required
        />
        <Select
          label="Status"
          value={status}
          onChange={(event) => setStatus(event.target.value as Status)}
          options={TENANT_STATUSES.map((value) => ({ value, label: TENANT_STATUS_LABELS[value] }))}
        />
      </form>
    </Modal>
  );
}
