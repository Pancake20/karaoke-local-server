import { useState } from 'react';
import type { FormEvent } from 'react';
import { errorMessage } from '@karaoke/api-client';
import {
  SUBSCRIPTION_STATUS_LABELS,
  formatDate,
  validateSubscriptionForm,
} from '@karaoke/shared';
import type { FormErrors, Plan, Site, Subscription, SubscriptionStatus } from '@karaoke/shared';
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
import { dateInputToEndIso, dateInputToStartIso, isoToDateInput, subscriptionLicenseExpiry, todayDateInput } from '../format';

const SUBSCRIPTION_STATUSES: readonly SubscriptionStatus[] = ['active', 'past_due', 'cancelled', 'expired'];

function statusTone(status: SubscriptionStatus): 'success' | 'warning' | 'danger' | 'neutral' {
  if (status === 'active') return 'success';
  if (status === 'past_due') return 'warning';
  if (status === 'expired') return 'danger';
  return 'neutral';
}

interface LoadedData {
  subscriptions: Subscription[];
  sites: Site[];
  plans: Plan[];
}

export function SubscriptionsPage() {
  const toast = useToast();
  const { data, error, loading, reload } = useResource<LoadedData>(async () => {
    const [subscriptions, sites, plans] = await Promise.all([
      api.listSubscriptions(),
      api.listSites(),
      api.listPlans(),
    ]);
    return { subscriptions, sites, plans };
  }, []);
  const [editing, setEditing] = useState<Subscription | 'create' | null>(null);
  const [deleting, setDeleting] = useState<Subscription | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleDelete = async () => {
    if (!deleting) return;
    setBusy(true);
    setDeleteError(null);
    try {
      await api.deleteSubscription(deleting.id);
      toast.notify('Langganan dihapus.', 'success');
      setDeleting(null);
      reload();
    } catch (caught) {
      setDeleteError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const columns: Column<Subscription>[] = [
    {
      key: 'site',
      header: 'Site',
      render: (row) => (
        <div>
          <strong>{row.site_name ?? row.site_id}</strong>
          <div className="kk-muted" style={{ fontSize: '0.8rem' }}>
            {row.plan_name ?? row.plan_id}
          </div>
        </div>
      ),
    },
    {
      key: 'period',
      header: 'Periode',
      render: (row) => (
        <div style={{ fontSize: '0.85rem' }}>
          <div>{formatDate(row.starts_at)}</div>
          <div className="kk-muted">s.d. {formatDate(row.ends_at)}</div>
        </div>
      ),
    },
    { key: 'grace_days', header: 'Masa Tenggang', align: 'right', render: (row) => `${row.grace_days} hari` },
    {
      key: 'license_expiry',
      header: 'Lisensi Berlaku s.d.',
      render: (row) => {
        if (row.status === 'cancelled') {
          return <span className="kk-muted">Lisensi dibatalkan</span>;
        }
        const expiry = subscriptionLicenseExpiry(row);
        return expiry ? formatDate(expiry) : '-';
      },
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (
        <Badge tone={statusTone(row.status)}>{SUBSCRIPTION_STATUS_LABELS[row.status] ?? row.status}</Badge>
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
        title="Langganan"
        subtitle="Kelola periode langganan tiap site. Tanggal akhir ditambah masa tenggang menentukan masa berlaku lisensi site."
        actions={
          <>
            <Button variant="secondary" onClick={reload} loading={loading && Boolean(data)}>
              Muat ulang
            </Button>
            <Button onClick={() => setEditing('create')} disabled={!data}>
              Tambah Langganan
            </Button>
          </>
        }
      />

      {error ? (
        <Alert
          tone="danger"
          title="Gagal memuat langganan"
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
        rows={data?.subscriptions ?? []}
        rowKey={(row) => row.id}
        loading={loading && !data}
        empty="Belum ada langganan."
        caption="Daftar langganan"
      />

      {editing && data ? (
        <SubscriptionFormModal
          subscription={editing === 'create' ? null : editing}
          sites={data.sites}
          plans={data.plans}
          onClose={() => setEditing(null)}
          onSaved={(saved, isCreate) => {
            toast.notify(isCreate ? 'Langganan dibuat.' : 'Langganan diperbarui.', 'success');
            setEditing(null);
            reload();
            return saved;
          }}
        />
      ) : null}

      <ConfirmDialog
        open={Boolean(deleting)}
        title="Hapus langganan?"
        message={
          <div>
            <p>Langganan untuk site <strong>{deleting?.site_name ?? deleting?.site_id}</strong> akan dihapus.</p>
            {deleteError ? <Alert tone="danger">{deleteError}</Alert> : null}
          </div>
        }
        confirmLabel="Hapus Langganan"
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

function SubscriptionFormModal({
  subscription,
  sites,
  plans,
  onClose,
  onSaved,
}: {
  subscription: Subscription | null;
  sites: Site[];
  plans: Plan[];
  onClose: () => void;
  onSaved: (subscription: Subscription, isCreate: boolean) => void;
}) {
  const [siteId, setSiteId] = useState(subscription?.site_id ?? sites[0]?.id ?? '');
  const [planId, setPlanId] = useState(subscription?.plan_id ?? plans[0]?.id ?? '');
  const [startsAt, setStartsAt] = useState(isoToDateInput(subscription?.starts_at) || todayDateInput());
  const [endsAt, setEndsAt] = useState(
    isoToDateInput(subscription?.ends_at) || todayDateInput(30),
  );
  const [graceDays, setGraceDays] = useState(String(subscription?.grace_days ?? 7));
  const [status, setStatus] = useState<SubscriptionStatus>(subscription?.status ?? 'active');
  const [errors, setErrors] = useState<FormErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setServerError(null);
    const payload = {
      site_id: siteId,
      plan_id: planId,
      starts_at: startsAt ? dateInputToStartIso(startsAt) : '',
      ends_at: endsAt ? dateInputToEndIso(endsAt) : '',
      grace_days: Number(graceDays),
      status,
    };
    const validation = validateSubscriptionForm(payload);
    setErrors(validation);
    if (Object.keys(validation).length > 0) return;
    setSaving(true);
    try {
      const saved = subscription
        ? await api.updateSubscription(subscription.id, payload)
        : await api.createSubscription(payload);
      onSaved(saved, subscription === null);
    } catch (caught) {
      setServerError(errorMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      title={subscription ? 'Edit Langganan' : 'Tambah Langganan'}
      onClose={saving ? undefined : onClose}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Batal
          </Button>
          <Button type="submit" form="subscription-form" loading={saving}>
            Simpan
          </Button>
        </>
      }
    >
      <form id="subscription-form" onSubmit={handleSubmit} noValidate>
        {serverError ? (
          <Alert tone="danger" title="Gagal menyimpan">
            {serverError}
          </Alert>
        ) : null}
        <div className="kk-form-row">
          <Select
            label="Site"
            value={siteId}
            onChange={(event) => setSiteId(event.target.value)}
            options={sites.map((site) => ({ value: site.id, label: `${site.name} (${site.site_code})` }))}
            placeholder="Pilih site"
            error={errors.site_id}
            required
          />
          <Select
            label="Paket"
            value={planId}
            onChange={(event) => setPlanId(event.target.value)}
            options={plans.map((plan) => ({ value: plan.id, label: plan.name }))}
            placeholder="Pilih paket"
            error={errors.plan_id}
            required
          />
        </div>
        <div className="kk-form-row">
          <TextInput
            label="Tanggal Mulai"
            type="date"
            value={startsAt}
            onChange={(event) => setStartsAt(event.target.value)}
            error={errors.starts_at}
            required
          />
          <TextInput
            label="Tanggal Akhir"
            type="date"
            value={endsAt}
            onChange={(event) => setEndsAt(event.target.value)}
            error={errors.ends_at}
            required
          />
        </div>
        <div className="kk-form-row">
          <TextInput
            label="Masa Tenggang (hari)"
            type="number"
            min={0}
            max={60}
            value={graceDays}
            onChange={(event) => setGraceDays(event.target.value)}
            error={errors.grace_days}
            required
          />
          <Select
            label="Status"
            value={status}
            onChange={(event) => setStatus(event.target.value as SubscriptionStatus)}
            options={SUBSCRIPTION_STATUSES.map((value) => ({
              value,
              label: SUBSCRIPTION_STATUS_LABELS[value],
            }))}
          />
        </div>
        <p className="kk-hint">
          Lisensi site berlaku sampai tanggal akhir langganan ditambah masa tenggang. Perubahan
          tanggal berlaku pada sinkronisasi berikutnya, biasanya dalam 5 menit. Langganan
          berstatus Dibatalkan membuat lisensi berstatus Dibatalkan.
        </p>
      </form>
    </Modal>
  );
}
