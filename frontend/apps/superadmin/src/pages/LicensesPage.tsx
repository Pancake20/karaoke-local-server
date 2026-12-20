import { useState } from 'react';
import type { FormEvent } from 'react';
import { errorMessage } from '@karaoke/api-client';
import { LICENSE_STATUS_LABELS, formatDateTime, labelFor } from '@karaoke/shared';
import type { LicenseDocument, LicenseStatus, Site, Subscription } from '@karaoke/shared';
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
import {
  dateInputToEndIso,
  downloadJson,
  isLicenseActiveNow,
  isLicenseExpiringSoon,
  licenseSiteId,
  licenseSiteLabel,
  licenseValiditySource,
} from '../format';

function statusTone(status: LicenseStatus): 'success' | 'warning' | 'danger' | 'neutral' | 'info' {
  if (status === 'active') return 'success';
  if (status === 'grace_period' || status === 'suspended') return 'warning';
  if (status === 'expired' || status === 'revoked') return 'danger';
  if (status === 'trial') return 'info';
  return 'neutral';
}

interface LoadedData {
  licenses: LicenseDocument[];
  sites: Site[];
  subscriptions: Subscription[];
}

export function LicensesPage() {
  const toast = useToast();
  const { data, error, loading, reload } = useResource<LoadedData>(async () => {
    const [licenses, sites, subscriptions] = await Promise.all([
      api.listLicenses(),
      api.listSites(),
      api.listSubscriptions(),
    ]);
    return { licenses, sites, subscriptions };
  }, []);
  const [issuing, setIssuing] = useState(false);
  const [revoking, setRevoking] = useState<LicenseDocument | null>(null);
  const [revokeError, setRevokeError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [ensuring, setEnsuring] = useState(false);
  const [ensureReport, setEnsureReport] = useState<string | null>(null);

  const handleRevoke = async () => {
    if (!revoking) return;
    setBusy(true);
    setRevokeError(null);
    try {
      await api.revokeLicense(revoking.id);
      toast.notify('Lisensi dicabut.', 'success');
      setRevoking(null);
      reload();
    } catch (caught) {
      setRevokeError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const handleEnsure = async () => {
    if (!data) return;
    setEnsuring(true);
    setEnsureReport(null);
    const now = Date.now();
    const missing = data.sites.filter((site) => {
      const siteLicenses = data.licenses.filter((doc) => licenseSiteId(doc) === site.id);
      return !siteLicenses.some((doc) => isLicenseActiveNow(doc, now));
    });
    if (missing.length === 0) {
      setEnsuring(false);
      toast.notify('Semua site sudah memiliki lisensi aktif.', 'info');
      return;
    }
    const failures: string[] = [];
    let issued = 0;
    for (const site of missing) {
      try {
        await api.ensureLicense(site.id);
        issued += 1;
      } catch (caught) {
        failures.push(`${site.name}: ${errorMessage(caught)}`);
      }
    }
    setEnsuring(false);
    if (failures.length > 0) {
      setEnsureReport(`Berhasil menerbitkan ${issued} lisensi. Gagal: ${failures.join('; ')}`);
      toast.notify(`Sebagian lisensi gagal diterbitkan (${failures.length} site).`, 'error');
    } else {
      toast.notify(`${issued} lisensi diterbitkan untuk site yang belum aktif.`, 'success');
    }
    reload();
  };

  const handleDownload = (doc: LicenseDocument) => {
    const contractSite = doc.site_code ?? doc.payload.site_code ?? 'site';
    downloadJson(`license-${contractSite}-${doc.id}.json`, doc);
    toast.notify('Dokumen lisensi diunduh.', 'success');
  };

  const expiringSoon = data ? data.licenses.filter((row) => isLicenseExpiringSoon(row)) : [];

  const columns: Column<LicenseDocument>[] = [
    {
      key: 'site',
      header: 'Site',
      render: (row) => (
        <div>
          <strong>{data ? licenseSiteLabel(row, data.sites) : licenseSiteId(row)}</strong>
          <div className="kk-muted kk-mono" style={{ fontSize: '0.78rem' }}>
            {row.payload.site_code ?? row.site_code ?? row.id}
          </div>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (
        <Badge tone={statusTone(row.status)}>{labelFor(LICENSE_STATUS_LABELS, row.status)}</Badge>
      ),
    },
    { key: 'max_rooms', header: 'Maks. Ruangan', align: 'right', render: (row) => row.payload.max_rooms },
    { key: 'issued_at', header: 'Diterbitkan', render: (row) => formatDateTime(row.issued_at) },
    {
      key: 'expires_at',
      header: 'Berlaku s.d.',
      render: (row) => (
        <div>
          <div>{formatDateTime(row.expires_at)}</div>
          <div className="kk-muted" style={{ fontSize: '0.78rem' }}>
            {data ? licenseValiditySource(row, data.subscriptions) : ''}
          </div>
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Aksi',
      render: (row) => (
        <div className="kk-table-actions">
          <Button size="sm" variant="secondary" onClick={() => handleDownload(row)}>
            Unduh JSON
          </Button>
          {isLicenseActiveNow(row) ? (
            <Button
              size="sm"
              variant="danger"
              onClick={() => {
                setRevokeError(null);
                setRevoking(row);
              }}
            >
              Cabut
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Lisensi"
        subtitle="Lisensi bertanda tangan Ed25519 yang diverifikasi local server tiap site. Masa berlaku mengikuti tanggal akhir langganan ditambah masa tenggang."
        actions={
          <>
            <Button variant="secondary" onClick={reload} loading={loading && Boolean(data)}>
              Muat ulang
            </Button>
            <Button
              variant="secondary"
              onClick={() => void handleEnsure()}
              loading={ensuring}
              disabled={!data || Boolean(ensuring)}
            >
              Pastikan Lisensi Site
            </Button>
            <Button onClick={() => setIssuing(true)} disabled={!data}>
              Terbitkan Lisensi
            </Button>
          </>
        }
      />

      {error ? (
        <Alert
          tone="danger"
          title="Gagal memuat lisensi"
          actions={
            <Button size="sm" variant="secondary" onClick={reload}>
              Coba lagi
            </Button>
          }
        >
          {errorMessage(error)}
        </Alert>
      ) : null}

      {data && expiringSoon.length > 0 ? (
        <Alert tone="warning" title="Lisensi mendekati kedaluwarsa">
          <ul style={{ margin: 0, paddingLeft: '1.1rem' }}>
            {expiringSoon.map((row) => (
              <li key={row.id}>
                <strong>{licenseSiteLabel(row, data.sites)}</strong>:{' '}
                {labelFor(LICENSE_STATUS_LABELS, row.status)} sampai {formatDateTime(row.expires_at)}
              </li>
            ))}
          </ul>
        </Alert>
      ) : null}

      {ensureReport ? (
        <Alert tone="warning" title="Sebagian proses gagal">
          {ensureReport}
        </Alert>
      ) : null}

      <DataTable
        columns={columns}
        rows={data?.licenses ?? []}
        rowKey={(row) => row.id}
        loading={loading && !data}
        empty="Belum ada lisensi."
        caption="Daftar lisensi"
      />

      {issuing && data ? (
        <IssueLicenseModal
          sites={data.sites}
          onClose={() => setIssuing(false)}
          onSaved={() => {
            toast.notify('Lisensi baru diterbitkan. Lisensi aktif sebelumnya dicabut.', 'success');
            setIssuing(false);
            reload();
          }}
        />
      ) : null}

      <ConfirmDialog
        open={Boolean(revoking)}
        title="Cabut lisensi?"
        message={
          <div>
            <p>
              Lisensi untuk site <strong>{revoking && data ? licenseSiteLabel(revoking, data.sites) : ''}</strong>{' '}
              akan dicabut. Local server akan memblokir sesi baru setelah sinkronisasi berikutnya.
            </p>
            {revokeError ? <Alert tone="danger">{revokeError}</Alert> : null}
          </div>
        }
        confirmLabel="Cabut Lisensi"
        loading={busy}
        onConfirm={() => void handleRevoke()}
        onCancel={() => {
          setRevoking(null);
          setRevokeError(null);
        }}
      />
    </div>
  );
}

function IssueLicenseModal({
  sites,
  onClose,
  onSaved,
}: {
  sites: Site[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [siteId, setSiteId] = useState(sites[0]?.id ?? '');
  const [expiresAt, setExpiresAt] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    if (!siteId) {
      setError('Pilih site terlebih dahulu.');
      return;
    }
    setSaving(true);
    try {
      await api.issueLicense(
        siteId,
        expiresAt ? { status: 'active', expires_at: dateInputToEndIso(expiresAt) } : {},
      );
      onSaved();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      title="Terbitkan Lisensi"
      onClose={saving ? undefined : onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Batal
          </Button>
          <Button type="submit" form="license-form" loading={saving}>
            Terbitkan
          </Button>
        </>
      }
    >
      <form id="license-form" onSubmit={handleSubmit} noValidate>
        {error ? (
          <Alert tone="danger" title="Gagal menerbitkan lisensi">
            {error}
          </Alert>
        ) : null}
        <Select
          label="Site"
          value={siteId}
          onChange={(event) => setSiteId(event.target.value)}
          options={sites.map((site) => ({ value: site.id, label: `${site.name} (${site.site_code})` }))}
          placeholder="Pilih site"
          required
        />
        <TextInput
          label="Kedaluwarsa manual (opsional)"
          type="date"
          value={expiresAt}
          onChange={(event) => setExpiresAt(event.target.value)}
          hint="Kosongkan agar status dan masa berlaku mengikuti tanggal akhir langganan ditambah masa tenggang. Site tanpa langganan memakai masa berlaku bergulir bawaan."
        />
        <p className="kk-hint">
          Mengisi tanggal manual menerbitkan lisensi aktif dengan tanggal tersebut. Penerbitan
          lisensi baru otomatis mencabut lisensi aktif sebelumnya untuk site yang sama.
        </p>
      </form>
    </Modal>
  );
}
