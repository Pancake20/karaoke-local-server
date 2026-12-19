import { useState } from 'react';
import type { FormEvent } from 'react';
import { errorMessage } from '@karaoke/api-client';
import {
  SITE_STATUS_LABELS,
  formatDateTime,
  labelFor,
  validateSiteForm,
} from '@karaoke/shared';
import type { FormErrors, Plan, Site, SiteStatus, Tenant } from '@karaoke/shared';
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

const SITE_STATUSES: SiteStatus[] = ['active', 'suspended', 'cancelled'];

function siteStatusTone(status: string): 'success' | 'warning' | 'neutral' {
  if (status === 'active') return 'success';
  if (status === 'suspended') return 'warning';
  return 'neutral';
}

type ConfirmAction = { kind: 'delete' | 'suspend' | 'reactivate' | 'rotate'; site: Site } | null;

interface OneTimeToken {
  kind: 'create' | 'rotate';
  siteName: string;
  token: string;
}

interface LoadedData {
  sites: Site[];
  tenants: Tenant[];
  plans: Plan[];
}

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (!navigator.clipboard?.writeText) return false;
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function SitesPage() {
  const toast = useToast();
  const { data, error, loading, reload } = useResource<LoadedData>(
    async () => {
      const [sites, tenants, plans] = await Promise.all([api.listSites(), api.listTenants(), api.listPlans()]);
      return { sites, tenants, plans };
    },
    [],
  );
  const [editing, setEditing] = useState<Site | 'create' | null>(null);
  const [confirmAction, setConfirmAction] = useState<ConfirmAction>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [oneTime, setOneTime] = useState<OneTimeToken | null>(null);

  const runConfirm = async () => {
    if (!confirmAction) return;
    setBusy(true);
    setConfirmError(null);
    try {
      const { kind, site } = confirmAction;
      if (kind === 'delete') {
        await api.deleteSite(site.id);
        toast.notify(`Site "${site.name}" dihapus.`, 'success');
      } else if (kind === 'suspend') {
        await api.suspendSite(site.id);
        toast.notify(`Site "${site.name}" ditangguhkan.`, 'success');
      } else if (kind === 'reactivate') {
        await api.reactivateSite(site.id);
        toast.notify(`Site "${site.name}" diaktifkan kembali.`, 'success');
      } else {
        const rotated = await api.rotateSiteToken(site.id);
        if (rotated.site_token) {
          setOneTime({ kind: 'rotate', siteName: rotated.name, token: rotated.site_token });
        } else {
          toast.notify('Token site dirotasi.', 'success');
        }
      }
      setConfirmAction(null);
      reload();
    } catch (caught) {
      setConfirmError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const columns: Column<Site>[] = [
    {
      key: 'name',
      header: 'Site',
      render: (row) => (
        <div>
          <strong>{row.name}</strong>
          <div className="kk-muted kk-mono" style={{ fontSize: '0.8rem' }}>
            {row.site_code}
          </div>
        </div>
      ),
    },
    {
      key: 'tenant',
      header: 'Tenant / Paket',
      render: (row) => (
        <div>
          <div>{row.tenant_name ?? row.tenant_id}</div>
          <div className="kk-muted" style={{ fontSize: '0.8rem' }}>
            {row.plan_name ?? row.plan_id}
          </div>
        </div>
      ),
    },
    { key: 'max_rooms', header: 'Maks. Ruangan', align: 'right' },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (
        <div className="kk-row" style={{ gap: '0.3rem' }}>
          <Badge tone={siteStatusTone(row.status)}>{labelFor(SITE_STATUS_LABELS, row.status)}</Badge>
          {row.license ? (
            <Badge tone={row.license.status === 'active' ? 'success' : 'warning'}>
              Lisensi: {row.license.status}
            </Badge>
          ) : null}
        </div>
      ),
    },
    {
      key: 'activity',
      header: 'Aktivitas',
      render: (row) => (
        <div style={{ fontSize: '0.82rem' }}>
          <div>
            {row.active_rooms} ruangan aktif · {row.devices_online} perangkat online
          </div>
          <div className="kk-muted">
            Heartbeat: {row.last_heartbeat_at ? formatDateTime(row.last_heartbeat_at) : 'belum pernah'}
          </div>
        </div>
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
          {row.status === 'active' ? (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setConfirmError(null);
                setConfirmAction({ kind: 'suspend', site: row });
              }}
            >
              Tangguhkan
            </Button>
          ) : (
            <Button
              size="sm"
              variant="success"
              onClick={() => {
                setConfirmError(null);
                setConfirmAction({ kind: 'reactivate', site: row });
              }}
            >
              Aktifkan
            </Button>
          )}
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setConfirmError(null);
              setConfirmAction({ kind: 'rotate', site: row });
            }}
          >
            Rotasi Token
          </Button>
          <Button
            size="sm"
            variant="danger"
            onClick={() => {
              setConfirmError(null);
              setConfirmAction({ kind: 'delete', site: row });
            }}
          >
            Hapus
          </Button>
        </div>
      ),
    },
  ];

  const confirmCopy: Record<
    NonNullable<ConfirmAction>['kind'],
    { title: string; message: string; confirmLabel: string; tone: 'danger' | 'primary' | 'success' }
  > = {
    delete: {
      title: 'Hapus site?',
      message: 'Site akan dihapus permanen. Site dengan langganan/aktivitas dapat ditolak oleh server.',
      confirmLabel: 'Hapus Site',
      tone: 'danger',
    },
    suspend: {
      title: 'Tangguhkan site?',
      message: 'Lisensi site akan dicabut dan sesi baru di local server akan diblokir saat server melakukan sinkronisasi.',
      confirmLabel: 'Tangguhkan',
      tone: 'danger',
    },
    reactivate: {
      title: 'Aktifkan kembali site?',
      message: 'Site akan diaktifkan kembali dan lisensinya diperpanjang.',
      confirmLabel: 'Aktifkan',
      tone: 'success',
    },
    rotate: {
      title: 'Rotasi token site?',
      message:
        'Token lama akan langsung tidak berlaku. Token baru hanya ditampilkan sekali dan harus segera diperbarui di konfigurasi local server (CLOUD_SITE_TOKEN).',
      confirmLabel: 'Rotasi Token',
      tone: 'primary',
    },
  };

  const copyToken = async () => {
    if (!oneTime) return;
    const ok = await copyToClipboard(oneTime.token);
    if (ok) toast.notify('Token disalin ke clipboard.', 'success');
    else toast.notify('Gagal menyalin otomatis. Salin token secara manual.', 'error');
  };

  return (
    <div>
      <PageHeader
        title="Site"
        subtitle="Kelola cabang karaoke, token gateway, status, dan lisensi."
        actions={
          <>
            <Button variant="secondary" onClick={reload} loading={loading && Boolean(data)}>
              Muat ulang
            </Button>
            <Button onClick={() => setEditing('create')}>Tambah Site</Button>
          </>
        }
      />

      {error ? (
        <Alert
          tone="danger"
          title="Gagal memuat site"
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
        rows={data?.sites ?? []}
        rowKey={(row) => row.id}
        loading={loading && !data}
        empty="Belum ada site."
        caption="Daftar site"
      />

      {editing && data ? (
        <SiteFormModal
          site={editing === 'create' ? null : editing}
          tenants={data.tenants}
          plans={data.plans}
          onClose={() => setEditing(null)}
          onSaved={(saved, token) => {
            if (token) {
              setOneTime({ kind: 'create', siteName: saved.name, token });
            }
            toast.notify(
              editing === 'create' ? `Site "${saved.name}" dibuat.` : `Site "${saved.name}" diperbarui.`,
              'success',
            );
            setEditing(null);
            reload();
          }}
        />
      ) : null}

      <ConfirmDialog
        open={Boolean(confirmAction)}
        title={confirmAction ? confirmCopy[confirmAction.kind].title : ''}
        confirmLabel={confirmAction ? confirmCopy[confirmAction.kind].confirmLabel : 'Konfirmasi'}
        tone={confirmAction ? confirmCopy[confirmAction.kind].tone : 'danger'}
        loading={busy}
        message={
          <div>
            <p>
              Site <strong>{confirmAction?.site.name}</strong>. {confirmAction ? confirmCopy[confirmAction.kind].message : ''}
            </p>
            {confirmError ? <Alert tone="danger">{confirmError}</Alert> : null}
          </div>
        }
        onConfirm={() => void runConfirm()}
        onCancel={() => {
          setConfirmAction(null);
          setConfirmError(null);
        }}
      />

      <Modal
        open={Boolean(oneTime)}
        title={oneTime?.kind === 'rotate' ? 'Token Site Baru' : 'Site Berhasil Dibuat'}
        onClose={() => setOneTime(null)}
        footer={
          <>
            <Button variant="secondary" onClick={() => void copyToken()}>
              Salin Token
            </Button>
            <Button onClick={() => setOneTime(null)}>Selesai</Button>
          </>
        }
      >
        <Alert tone="warning" title="Tampil sekali saja">
          Simpan token untuk <strong>{oneTime?.siteName}</strong> sekarang. Token tidak dapat ditampilkan lagi setelah
          dialog ditutup. Konfigurasikan sebagai <span className="kk-mono">CLOUD_SITE_TOKEN</span> di local server.
        </Alert>
        <div className="kk-code-box" data-testid="site-token">
          {oneTime?.token}
        </div>
      </Modal>
    </div>
  );
}

function SiteFormModal({
  site,
  tenants,
  plans,
  onClose,
  onSaved,
}: {
  site: Site | null;
  tenants: Tenant[];
  plans: Plan[];
  onClose: () => void;
  onSaved: (site: Site, oneTimeToken: string | null) => void;
}) {
  const [tenantId, setTenantId] = useState(site?.tenant_id ?? tenants[0]?.id ?? '');
  const [planId, setPlanId] = useState(site?.plan_id ?? plans[0]?.id ?? '');
  const [name, setName] = useState(site?.name ?? '');
  const [siteCode, setSiteCode] = useState(site?.site_code ?? '');
  const [maxRooms, setMaxRooms] = useState(String(site?.max_rooms ?? plans[0]?.max_rooms ?? 6));
  const [status, setStatus] = useState<SiteStatus>(site?.status ?? 'active');
  const [errors, setErrors] = useState<FormErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handlePlanChange = (value: string) => {
    setPlanId(value);
    if (!site) {
      const plan = plans.find((item) => item.id === value);
      if (plan) setMaxRooms(String(plan.max_rooms));
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setServerError(null);
    const payload = {
      tenant_id: tenantId,
      plan_id: planId,
      name: name.trim(),
      site_code: siteCode.trim(),
      max_rooms: Number(maxRooms),
      status,
    };
    const validation = validateSiteForm(payload);
    setErrors(validation);
    if (Object.keys(validation).length > 0) return;
    setSaving(true);
    try {
      const saved = site ? await api.updateSite(site.id, payload) : await api.createSite(payload);
      onSaved(saved, saved.site_token ?? null);
    } catch (caught) {
      setServerError(errorMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      title={site ? 'Edit Site' : 'Tambah Site'}
      onClose={saving ? undefined : onClose}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Batal
          </Button>
          <Button type="submit" form="site-form" loading={saving}>
            Simpan
          </Button>
        </>
      }
    >
      <form id="site-form" onSubmit={handleSubmit} noValidate>
        {serverError ? (
          <Alert tone="danger" title="Gagal menyimpan">
            {serverError}
          </Alert>
        ) : null}
        <TextInput
          label="Nama Site"
          value={name}
          onChange={(event) => setName(event.target.value)}
          error={errors.name}
          required
        />
        <div className="kk-form-row">
          <Select
            label="Tenant"
            value={tenantId}
            onChange={(event) => setTenantId(event.target.value)}
            options={tenants.map((tenant) => ({ value: tenant.id, label: tenant.name }))}
            placeholder="Pilih tenant"
            error={errors.tenant_id}
            required
          />
          <Select
            label="Paket Langganan"
            value={planId}
            onChange={(event) => handlePlanChange(event.target.value)}
            options={plans.map((plan) => ({ value: plan.id, label: plan.name }))}
            placeholder="Pilih paket"
            error={errors.plan_id}
            required
          />
        </div>
        <div className="kk-form-row">
          <TextInput
            label="Kode Site"
            value={siteCode}
            onChange={(event) => setSiteCode(event.target.value)}
            placeholder="karaoke-harmoni"
            error={errors.site_code}
            hint="Huruf kecil, angka, underscore, atau strip (3–64 karakter)."
            required
          />
          <TextInput
            label="Batas Ruangan"
            type="number"
            min={1}
            value={maxRooms}
            onChange={(event) => setMaxRooms(event.target.value)}
            error={errors.max_rooms}
            required
          />
        </div>
        <Select
          label="Status"
          value={status}
          onChange={(event) => setStatus(event.target.value as SiteStatus)}
          options={SITE_STATUSES.map((value) => ({ value, label: SITE_STATUS_LABELS[value] }))}
        />
        {!site ? (
          <p className="kk-hint">
            Setelah dibuat, token gateway dan lisensi awal akan ditampilkan satu kali.
          </p>
        ) : null}
      </form>
    </Modal>
  );
}
