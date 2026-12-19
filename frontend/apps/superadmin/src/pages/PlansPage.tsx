import { useState } from 'react';
import type { FormEvent } from 'react';
import { errorMessage } from '@karaoke/api-client';
import { formatIDR, formatNumberID, validatePlanForm } from '@karaoke/shared';
import type { FormErrors, Plan } from '@karaoke/shared';
import {
  Alert,
  Badge,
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

export function PlansPage() {
  const toast = useToast();
  const { data, error, loading, reload } = useResource(() => api.listPlans(), []);
  const [editing, setEditing] = useState<Plan | 'create' | null>(null);
  const [deleting, setDeleting] = useState<Plan | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleDelete = async () => {
    if (!deleting) return;
    setBusy(true);
    setDeleteError(null);
    try {
      await api.deletePlan(deleting.id);
      toast.notify(`Paket "${deleting.name}" dihapus.`, 'success');
      setDeleting(null);
      reload();
    } catch (caught) {
      setDeleteError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const columns: Column<Plan>[] = [
    { key: 'name', header: 'Nama Paket', render: (row) => <strong>{row.name}</strong> },
    { key: 'max_rooms', header: 'Batas Ruangan', align: 'right' },
    { key: 'price_monthly', header: 'Harga Bulanan', align: 'right', render: (row) => formatIDR(row.price_monthly) },
    {
      key: 'features',
      header: 'Fitur',
      render: (row) =>
        row.features.length > 0 ? (
          <div className="kk-row" style={{ gap: '0.3rem' }}>
            {row.features.map((feature) => (
              <Badge key={feature} tone="accent">
                {feature}
              </Badge>
            ))}
          </div>
        ) : (
          <span className="kk-muted">—</span>
        ),
    },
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
        title="Paket Langganan"
        subtitle={`${formatNumberID(data?.length ?? 0)} paket terdaftar.`}
        actions={
          <>
            <Button variant="secondary" onClick={reload} loading={loading && Boolean(data)}>
              Muat ulang
            </Button>
            <Button onClick={() => setEditing('create')}>Tambah Paket</Button>
          </>
        }
      />

      {error ? (
        <Alert
          tone="danger"
          title="Gagal memuat paket"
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
        empty="Belum ada paket langganan."
        caption="Daftar paket langganan"
      />

      {editing ? (
        <PlanFormModal
          plan={editing === 'create' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(saved, isCreate) => {
            toast.notify(isCreate ? `Paket "${saved.name}" dibuat.` : `Paket "${saved.name}" diperbarui.`, 'success');
            setEditing(null);
            reload();
          }}
        />
      ) : null}

      <ConfirmDialog
        open={Boolean(deleting)}
        title="Hapus paket?"
        message={
          <div>
            <p>
              Paket <strong>{deleting?.name}</strong> akan dihapus. Paket yang masih dipakai site dapat ditolak server.
            </p>
            {deleteError ? <Alert tone="danger">{deleteError}</Alert> : null}
          </div>
        }
        confirmLabel="Hapus Paket"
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

function PlanFormModal({
  plan,
  onClose,
  onSaved,
}: {
  plan: Plan | null;
  onClose: () => void;
  onSaved: (plan: Plan, isCreate: boolean) => void;
}) {
  const [name, setName] = useState(plan?.name ?? '');
  const [maxRooms, setMaxRooms] = useState(String(plan?.max_rooms ?? 6));
  const [priceMonthly, setPriceMonthly] = useState(String(plan?.price_monthly ?? 0));
  const [featuresText, setFeaturesText] = useState((plan?.features ?? []).join('\n'));
  const [errors, setErrors] = useState<FormErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setServerError(null);
    const features = featuresText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    const payload = {
      name: name.trim(),
      max_rooms: Number(maxRooms),
      price_monthly: Number(priceMonthly),
      features,
    };
    const validation = validatePlanForm(payload);
    setErrors(validation);
    if (Object.keys(validation).length > 0) return;
    setSaving(true);
    try {
      const saved = plan ? await api.updatePlan(plan.id, payload) : await api.createPlan(payload);
      onSaved(saved, plan === null);
    } catch (caught) {
      setServerError(errorMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      title={plan ? 'Edit Paket' : 'Tambah Paket'}
      onClose={saving ? undefined : onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Batal
          </Button>
          <Button type="submit" form="plan-form" loading={saving}>
            Simpan
          </Button>
        </>
      }
    >
      <form id="plan-form" onSubmit={handleSubmit} noValidate>
        {serverError ? (
          <Alert tone="danger" title="Gagal menyimpan">
            {serverError}
          </Alert>
        ) : null}
        <TextInput
          label="Nama Paket"
          value={name}
          onChange={(event) => setName(event.target.value)}
          error={errors.name}
          required
        />
        <div className="kk-form-row">
          <TextInput
            label="Batas Ruangan"
            type="number"
            min={1}
            value={maxRooms}
            onChange={(event) => setMaxRooms(event.target.value)}
            error={errors.max_rooms}
            required
          />
          <TextInput
            label="Harga Bulanan (Rp)"
            type="number"
            min={0}
            value={priceMonthly}
            onChange={(event) => setPriceMonthly(event.target.value)}
            error={errors.price_monthly}
            required
          />
        </div>
        <TextArea
          label="Fitur (satu per baris)"
          value={featuresText}
          onChange={(event) => setFeaturesText(event.target.value)}
          placeholder={'6 rooms\npriority support'}
          rows={4}
        />
      </form>
    </Modal>
  );
}
