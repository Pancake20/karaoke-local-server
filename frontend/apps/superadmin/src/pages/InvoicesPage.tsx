import { useState } from 'react';
import type { FormEvent } from 'react';
import { errorMessage } from '@karaoke/api-client';
import {
  INVOICE_STATUS_LABELS,
  formatDate,
  formatIDR,
  parseAmountInput,
  validateInvoiceForm,
} from '@karaoke/shared';
import type { FormErrors, Invoice, InvoiceStatus, Plan, Site } from '@karaoke/shared';
import {
  Alert,
  Badge,
  Button,
  ConfirmDialog,
  DataTable,
  Modal,
  PageHeader,
  Select,
  TextArea,
  TextInput,
  useResource,
  useToast,
} from '@karaoke/ui';
import type { Column } from '@karaoke/ui';
import { api } from '../api';
import { dateInputToEndIso, todayDateInput } from '../format';

function statusTone(status: InvoiceStatus): 'success' | 'warning' | 'danger' | 'neutral' {
  if (status === 'paid') return 'success';
  if (status === 'overdue') return 'danger';
  if (status === 'unpaid') return 'warning';
  return 'neutral';
}

type ConfirmKind = 'paid' | 'void';

interface LoadedData {
  invoices: Invoice[];
  sites: Site[];
  plans: Plan[];
}

export function InvoicesPage() {
  const toast = useToast();
  const { data, error, loading, reload } = useResource<LoadedData>(async () => {
    const [invoices, sites, plans] = await Promise.all([
      api.listInvoices(),
      api.listSites(),
      api.listPlans(),
    ]);
    return { invoices, sites, plans };
  }, []);
  const [creating, setCreating] = useState(false);
  const [confirming, setConfirming] = useState<{ kind: ConfirmKind; invoice: Invoice } | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const runConfirm = async () => {
    if (!confirming) return;
    setBusy(true);
    setConfirmError(null);
    try {
      const { kind, invoice } = confirming;
      if (kind === 'paid') {
        const updated = await api.markInvoicePaid(invoice.id);
        toast.notify(
          `Invoice ${updated.invoice_number} ditandai lunas${updated.license ? ' dan lisensi diterbitkan' : ''}.`,
          'success',
        );
      } else {
        await api.voidInvoice(invoice.id);
        toast.notify(`Invoice ${invoice.invoice_number} dibatalkan.`, 'success');
      }
      setConfirming(null);
      reload();
    } catch (caught) {
      setConfirmError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const columns: Column<Invoice>[] = [
    {
      key: 'invoice_number',
      header: 'Nomor Invoice',
      render: (row) => <span className="kk-mono">{row.invoice_number}</span>,
    },
    {
      key: 'site',
      header: 'Site / Paket',
      render: (row) => (
        <div>
          <div>{row.site_name ?? row.site_id}</div>
          <div className="kk-muted" style={{ fontSize: '0.8rem' }}>
            {row.plan_name ?? '—'}
          </div>
        </div>
      ),
    },
    { key: 'amount', header: 'Nominal', align: 'right', render: (row) => <strong>{formatIDR(row.amount)}</strong> },
    {
      key: 'status',
      header: 'Status',
      render: (row) => <Badge tone={statusTone(row.status)}>{INVOICE_STATUS_LABELS[row.status] ?? row.status}</Badge>,
    },
    {
      key: 'due_at',
      header: 'Jatuh Tempo',
      render: (row) => (
        <div style={{ fontSize: '0.85rem' }}>
          <div>{formatDate(row.due_at)}</div>
          {row.paid_at ? (
            <div className="kk-muted">
              Lunas {formatDate(row.paid_at)}
              {row.verified_by ? ` · ${row.verified_by}` : ''}
            </div>
          ) : row.note ? (
            <div className="kk-muted">{row.note}</div>
          ) : null}
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Aksi',
      render: (row) => (
        <div className="kk-table-actions">
          {row.status === 'unpaid' || row.status === 'overdue' ? (
            <>
              <Button
                size="sm"
                variant="success"
                onClick={() => {
                  setConfirmError(null);
                  setConfirming({ kind: 'paid', invoice: row });
                }}
              >
                Tandai Lunas
              </Button>
              <Button
                size="sm"
                variant="danger"
                onClick={() => {
                  setConfirmError(null);
                  setConfirming({ kind: 'void', invoice: row });
                }}
              >
                Batalkan
              </Button>
            </>
          ) : (
            <span className="kk-muted">—</span>
          )}
        </div>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Invoice"
        subtitle="Terbitkan tagihan langganan dan verifikasi pembayaran."
        actions={
          <>
            <Button variant="secondary" onClick={reload} loading={loading && Boolean(data)}>
              Muat ulang
            </Button>
            <Button onClick={() => setCreating(true)} disabled={!data}>
              Buat Invoice
            </Button>
          </>
        }
      />

      {error ? (
        <Alert
          tone="danger"
          title="Gagal memuat invoice"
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
        rows={data?.invoices ?? []}
        rowKey={(row) => row.id}
        loading={loading && !data}
        empty="Belum ada invoice."
        caption="Daftar invoice"
      />

      {creating && data ? (
        <InvoiceFormModal
          sites={data.sites}
          plans={data.plans}
          onClose={() => setCreating(false)}
          onSaved={(invoice) => {
            toast.notify(`Invoice ${invoice.invoice_number} dibuat.`, 'success');
            setCreating(false);
            reload();
          }}
        />
      ) : null}

      <ConfirmDialog
        open={Boolean(confirming)}
        title={confirming?.kind === 'paid' ? 'Tandai invoice lunas?' : 'Batalkan invoice?'}
        confirmLabel={confirming?.kind === 'paid' ? 'Tandai Lunas' : 'Batalkan Invoice'}
        tone={confirming?.kind === 'paid' ? 'success' : 'danger'}
        loading={busy}
        message={
          <div>
            {confirming?.kind === 'paid' ? (
              <p>
                Invoice <strong>{confirming.invoice.invoice_number}</strong> sebesar{' '}
                <strong>{formatIDR(confirming.invoice.amount)}</strong> akan ditandai lunas. Site akan diaktifkan
                kembali dan lisensi baru diterbitkan.
              </p>
            ) : (
              <p>
                Invoice <strong>{confirming?.invoice.invoice_number}</strong> akan dibatalkan (void). Tindakan ini
                tidak dapat diurungkan.
              </p>
            )}
            {confirmError ? <Alert tone="danger">{confirmError}</Alert> : null}
          </div>
        }
        onConfirm={() => void runConfirm()}
        onCancel={() => {
          setConfirming(null);
          setConfirmError(null);
        }}
      />
    </div>
  );
}

function InvoiceFormModal({
  sites,
  plans,
  onClose,
  onSaved,
}: {
  sites: Site[];
  plans: Plan[];
  onClose: () => void;
  onSaved: (invoice: Invoice) => void;
}) {
  const [siteId, setSiteId] = useState(sites[0]?.id ?? '');
  const [amount, setAmount] = useState(() => {
    const firstSite = sites[0];
    const plan = plans.find((item) => item.id === firstSite?.plan_id);
    return plan ? String(plan.price_monthly) : '';
  });
  const [dueAt, setDueAt] = useState(todayDateInput(7));
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<FormErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handleSiteChange = (value: string) => {
    setSiteId(value);
    const site = sites.find((item) => item.id === value);
    const plan = plans.find((item) => item.id === site?.plan_id);
    if (plan) setAmount(String(plan.price_monthly));
  };

  const parsedAmount = parseAmountInput(amount);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setServerError(null);
    const payload = {
      site_id: siteId,
      amount: parsedAmount,
      due_at: dueAt ? dateInputToEndIso(dueAt) : '',
      note: note.trim() || undefined,
    };
    const validation = validateInvoiceForm(payload);
    setErrors(validation);
    if (Object.keys(validation).length > 0) return;
    setSaving(true);
    try {
      const saved = await api.createInvoice(payload);
      onSaved(saved);
    } catch (caught) {
      setServerError(errorMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      title="Buat Invoice"
      onClose={saving ? undefined : onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Batal
          </Button>
          <Button type="submit" form="invoice-form" loading={saving}>
            Terbitkan
          </Button>
        </>
      }
    >
      <form id="invoice-form" onSubmit={handleSubmit} noValidate>
        {serverError ? (
          <Alert tone="danger" title="Gagal menerbitkan invoice">
            {serverError}
          </Alert>
        ) : null}
        <Select
          label="Site"
          value={siteId}
          onChange={(event) => handleSiteChange(event.target.value)}
          options={sites.map((site) => ({ value: site.id, label: `${site.name} (${site.site_code})` }))}
          placeholder="Pilih site"
          error={errors.site_id}
          required
        />
        <div className="kk-form-row">
          <TextInput
            label="Nominal (Rp)"
            inputMode="numeric"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            error={errors.amount}
            hint={parsedAmount > 0 ? `Terbaca: ${formatIDR(parsedAmount)}` : 'Kosongkan untuk harga paket site.'}
            required
          />
          <TextInput
            label="Jatuh Tempo"
            type="date"
            value={dueAt}
            onChange={(event) => setDueAt(event.target.value)}
            error={errors.due_at}
            required
          />
        </div>
        <TextArea
          label="Catatan"
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder="Invoice Desember"
          rows={2}
        />
      </form>
    </Modal>
  );
}
