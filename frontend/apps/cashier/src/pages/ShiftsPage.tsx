import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { errorMessage } from '@karaoke/api-client';
import { can, formatDateTime, formatIDR } from '@karaoke/shared';
import type { CashierShiftSummary, LocalRole, LocalUser } from '@karaoke/shared';
import {
  Alert,
  Badge,
  Button,
  Card,
  DataTable,
  EmptyState,
  LoadingState,
  Modal,
  PageHeader,
  Select,
  TextArea,
  TextInput,
  alertError,
  alertSuccess,
  confirmAction,
  useResource,
} from '@karaoke/ui';
import type { Column } from '@karaoke/ui';
import { api } from '../api';

export interface ShiftsPageProps {
  role: LocalRole;
  onNavigate: (to: string) => void;
}

export function ShiftsPage({ role, onNavigate }: ShiftsPageProps) {
  if (!can(role, 'shifts.manage')) {
    return (
      <Alert
        tone="warning"
        title="Akses ditolak"
        actions={
          <Button size="sm" variant="secondary" onClick={() => onNavigate('/')}>
            Ke Dashboard
          </Button>
        }
      >
        Hanya owner yang dapat membuka dan menutup shift kasir.
      </Alert>
    );
  }

  return <ShiftsContent />;
}

function ShiftsContent() {
  const shiftsResource = useResource(() => api.listShifts('all'), []);
  const usersResource = useResource(() => api.listUsers(), []);
  const [openModalVisible, setOpenModalVisible] = useState(false);
  const [closingShiftId, setClosingShiftId] = useState<string | null>(null);
  const [detailShift, setDetailShift] = useState<CashierShiftSummary | null>(null);

  const shifts = useMemo(() => shiftsResource.data ?? [], [shiftsResource.data]);
  const openShifts = useMemo(() => shifts.filter((item) => item.status === 'open'), [shifts]);
  const closedShifts = useMemo(() => shifts.filter((item) => item.status === 'closed'), [shifts]);

  const cashiers = useMemo(
    () => (usersResource.data ?? []).filter((user) => user.role === 'cashier' && user.is_active),
    [usersResource.data],
  );
  const openCashierIds = useMemo(() => new Set(openShifts.map((shift) => shift.user_id)), [openShifts]);

  const refreshAll = () => {
    void shiftsResource.reload();
    void usersResource.reload();
  };

  const historyColumns: Column<CashierShiftSummary>[] = [
    {
      key: 'cashier',
      header: 'Kasir',
      render: (shift) => (
        <div style={{ fontWeight: 600 }}>
          {shift.cashier?.name ?? 'Kasir tidak dikenal'}
        </div>
      ),
    },
    {
      key: 'time',
      header: 'Waktu Buka / Tutup',
      render: (shift) => (
        <div style={{ fontSize: '0.82rem' }}>
          <div>Buka: {formatDateTime(shift.opened_at)}</div>
          <div className="kk-muted">Tutup: {shift.closed_at ? formatDateTime(shift.closed_at) : '-'}</div>
        </div>
      ),
    },
    {
      key: 'expected',
      header: 'Ekspektasi Laci',
      align: 'right',
      render: (shift) => (
        <span style={{ fontVariantNumeric: 'tabular-nums' }}>{formatIDR(shift.cash_drawer.expected_cash)}</span>
      ),
    },
    {
      key: 'actual',
      header: 'Uang Fisik',
      align: 'right',
      render: (shift) => (
        <span style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>
          {shift.cash_drawer.actual_cash === null ? '-' : formatIDR(shift.cash_drawer.actual_cash)}
        </span>
      ),
    },
    {
      key: 'diff',
      header: 'Selisih',
      align: 'right',
      render: (shift) => {
        const diff = shift.cash_drawer.cash_difference ?? 0;
        const color = diff === 0 ? 'var(--kk-success)' : 'var(--kk-danger)';
        const prefix = diff > 0 ? '+' : '';
        return (
          <span style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600, color }}>
            {diff === 0 ? formatIDR(0) : `${prefix}${formatIDR(diff)}`}
          </span>
        );
      },
    },
    {
      key: 'non_cash',
      header: 'Non-Tunai',
      align: 'right',
      render: (shift) => (
        <span style={{ fontVariantNumeric: 'tabular-nums' }}>{formatIDR(shift.non_cash.total)}</span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (shift) =>
        shift.cash_drawer.has_discrepancy ? (
          <Badge tone="danger">Selisih</Badge>
        ) : (
          <Badge tone="success">Cocok</Badge>
        ),
    },
    {
      key: 'actions',
      header: 'Aksi',
      align: 'right',
      render: (shift) => (
        <Button size="sm" variant="secondary" onClick={() => setDetailShift(shift)}>
          Detail
        </Button>
      ),
    },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      <PageHeader
        title="Shift Kasir"
        subtitle="Buka shift kasir, pantau laci tunai aktif secara paralel, dan sahkan closing."
        actions={
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <Button variant="secondary" onClick={refreshAll} loading={shiftsResource.loading}>
              Muat ulang
            </Button>
            <Button variant="primary" onClick={() => setOpenModalVisible(true)}>
              Buka Shift
            </Button>
          </div>
        }
      />

      {shiftsResource.error ? (
        <Alert
          tone="danger"
          title="Gagal memuat data shift"
          actions={
            <Button size="sm" variant="secondary" onClick={refreshAll}>
              Coba lagi
            </Button>
          }
        >
          {errorMessage(shiftsResource.error)}
        </Alert>
      ) : null}

      <section aria-labelledby="active-shifts-heading" style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem' }}>
          <h2 id="active-shifts-heading" style={{ margin: 0, fontSize: '1.05rem', fontWeight: 600 }}>
            Shift Aktif ({openShifts.length})
          </h2>
        </div>

        {shiftsResource.loading && !shiftsResource.data ? (
          <LoadingState label="Memuat shift kasir…" />
        ) : openShifts.length === 0 ? (
          <Card>
            <EmptyState
              title="Belum ada shift aktif"
              description="Buka shift terlebih dahulu agar kasir dapat login dan mulai menerima pembayaran."
              action={
                <Button variant="primary" onClick={() => setOpenModalVisible(true)}>
                  Buka Shift
                </Button>
              }
            />
          </Card>
        ) : (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))',
              gap: '1rem',
            }}
          >
            {openShifts.map((shift) => (
              <Card key={shift.id}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.75rem' }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: '1rem' }}>
                        {shift.cashier?.name ?? 'Kasir'}
                      </div>
                      <div className="kk-muted" style={{ fontSize: '0.85rem' }}>
                        Dibuka {formatDateTime(shift.opened_at)}
                      </div>
                    </div>
                    <Badge tone="success">Aktif</Badge>
                  </div>

                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                      gap: '0.6rem',
                      padding: '0.75rem',
                      borderRadius: 'var(--kk-radius-sm)',
                      background: 'var(--kk-bg-soft)',
                      border: '1px solid var(--kk-border)',
                    }}
                  >
                    <MetricLine label="Modal Awal" value={formatIDR(shift.cash_drawer.opening_cash)} />
                    <MetricLine label="Penjualan Tunai" value={formatIDR(shift.cash_drawer.cash_sales_total)} />
                    <MetricLine
                      label="Ekspektasi Laci"
                      value={formatIDR(shift.cash_drawer.expected_cash)}
                      strong
                    />
                    <MetricLine label="Non-Tunai" value={formatIDR(shift.non_cash.total)} />
                    <MetricLine label="Transaksi" value={`${shift.transaction_count} transaksi`} />
                    <MetricLine label="Total Penjualan" value={formatIDR(shift.total_sales)} />
                  </div>

                  {shift.opening_note ? (
                    <div className="kk-muted" style={{ fontSize: '0.82rem' }}>
                      Catatan: {shift.opening_note}
                    </div>
                  ) : null}

                  <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <Button variant="primary" onClick={() => setClosingShiftId(shift.id)}>
                      Closing / Tutup Shift
                    </Button>
                  </div>
                </div>
              </Card>
            ))}
          </div>
        )}
      </section>

      <section aria-labelledby="closed-shifts-heading" style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
        <h2 id="closed-shifts-heading" style={{ margin: 0, fontSize: '1.05rem', fontWeight: 600 }}>
          Riwayat Shift Selesai ({closedShifts.length})
        </h2>
        <Card>
          <DataTable
            columns={historyColumns}
            rows={closedShifts}
            rowKey={(shift) => shift.id}
            empty={
              <EmptyState
                title="Belum ada riwayat shift selesai"
                description="Shift yang sudah di-closing oleh owner akan tercatat di sini."
              />
            }
          />
        </Card>
      </section>

      {openModalVisible ? (
        <OpenShiftModal
          cashiers={cashiers}
          openCashierIds={openCashierIds}
          onClose={() => setOpenModalVisible(false)}
          onOpened={() => {
            setOpenModalVisible(false);
            refreshAll();
          }}
        />
      ) : null}

      {closingShiftId ? (
        <CloseShiftModal
          shiftId={closingShiftId}
          onClose={() => setClosingShiftId(null)}
          onClosed={() => {
            setClosingShiftId(null);
            refreshAll();
          }}
        />
      ) : null}

      {detailShift ? (
        <Modal
          open
          title={`Detail Shift: ${detailShift.cashier?.name ?? 'Kasir'}`}
          onClose={() => setDetailShift(null)}
          footer={
            <Button variant="secondary" onClick={() => setDetailShift(null)}>
              Tutup
            </Button>
          }
        >
          <ShiftSummaryBreakdown shift={detailShift} />
        </Modal>
      ) : null}
    </div>
  );
}

function MetricLine({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div>
      <div className="kk-muted" style={{ fontSize: '0.74rem' }}>
        {label}
      </div>
      <div
        style={{
          fontSize: strong ? '0.95rem' : '0.88rem',
          fontWeight: strong ? 700 : 600,
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        {value}
      </div>
    </div>
  );
}

function ShiftSummaryBreakdown({ shift }: { shift: CashierShiftSummary }) {
  const diff = shift.cash_drawer.cash_difference ?? 0;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <div className="kk-muted" style={{ fontSize: '0.85rem' }}>
        Kasir: <strong>{shift.cashier?.name ?? '-'}</strong> · Dibuka {formatDateTime(shift.opened_at)}
        {shift.closed_at ? ` · Ditutup ${formatDateTime(shift.closed_at)}` : ''}
      </div>

      <div
        style={{
          padding: '0.9rem',
          borderRadius: 'var(--kk-radius-sm)',
          background: 'var(--kk-bg-soft)',
          border: '1px solid var(--kk-border)',
          display: 'flex',
          flexDirection: 'column',
          gap: '0.45rem',
        }}
      >
        <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>Tunai (Laci Kasir)</div>
        <SummaryRow label="Modal Awal" value={formatIDR(shift.cash_drawer.opening_cash)} />
        <SummaryRow label="Penjualan Tunai" value={formatIDR(shift.cash_drawer.cash_sales_total)} />
        <SummaryRow label="Ekspektasi Laci" value={formatIDR(shift.cash_drawer.expected_cash)} strong />
        {shift.status === 'closed' ? (
          <>
            <SummaryRow
              label="Uang Fisik Aktual"
              value={shift.cash_drawer.actual_cash === null ? '-' : formatIDR(shift.cash_drawer.actual_cash)}
              strong
            />
            <SummaryRow
              label="Selisih"
              value={`${diff > 0 ? '+' : ''}${formatIDR(diff)}`}
              strong
              color={diff === 0 ? 'var(--kk-success)' : 'var(--kk-danger)'}
            />
          </>
        ) : null}
      </div>

      <div
        style={{
          padding: '0.9rem',
          borderRadius: 'var(--kk-radius-sm)',
          background: 'var(--kk-bg-soft)',
          border: '1px solid var(--kk-border)',
          display: 'flex',
          flexDirection: 'column',
          gap: '0.45rem',
        }}
      >
        <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>Non-Tunai (Referensi Terpisah)</div>
        <SummaryRow label="QRIS Statis" value={formatIDR(shift.non_cash.qris_static)} />
        <SummaryRow label="Transfer" value={formatIDR(shift.non_cash.transfer)} />
        <SummaryRow label="EDC" value={formatIDR(shift.non_cash.edc)} />
        <SummaryRow label="Total Non-Tunai" value={formatIDR(shift.non_cash.total)} strong />
      </div>

      <div className="kk-muted" style={{ fontSize: '0.82rem' }}>
        Jumlah transaksi: <strong>{shift.transaction_count}</strong>
      </div>

      {shift.opening_note ? (
        <div style={{ fontSize: '0.85rem' }}>
          <span className="kk-muted">Catatan buka: </span>
          {shift.opening_note}
        </div>
      ) : null}

      {shift.closing_note ? (
        <div style={{ fontSize: '0.85rem' }}>
          <span className="kk-muted">Catatan closing: </span>
          {shift.closing_note}
        </div>
      ) : null}
    </div>
  );
}

function SummaryRow({
  label,
  value,
  strong = false,
  color,
}: {
  label: string;
  value: string;
  strong?: boolean;
  color?: string;
}) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.75rem', fontSize: '0.86rem' }}>
      <span className={strong ? undefined : 'kk-muted'} style={{ fontWeight: strong ? 600 : 400 }}>
        {label}
      </span>
      <span style={{ fontVariantNumeric: 'tabular-nums', fontWeight: strong ? 700 : 500, color }}>
        {value}
      </span>
    </div>
  );
}

function OpenShiftModal({
  cashiers,
  openCashierIds,
  onClose,
  onOpened,
}: {
  cashiers: LocalUser[];
  openCashierIds: Set<string>;
  onClose: () => void;
  onOpened: () => void;
}) {
  const availableCashiers = cashiers.filter((cashier) => !openCashierIds.has(cashier.id));
  const [userId, setUserId] = useState(availableCashiers[0]?.id ?? '');
  const [openingCash, setOpeningCash] = useState('100000');
  const [openingNote, setOpeningNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);

    if (!userId) {
      setError('Pilih kasir yang tersedia.');
      return;
    }
    const parsedCash = Number(openingCash);
    if (!Number.isInteger(parsedCash) || parsedCash < 0) {
      setError('Modal awal laci harus berupa bilangan bulat 0 atau lebih.');
      return;
    }

    const selectedCashier = availableCashiers.find((cashier) => cashier.id === userId);

    setSubmitting(true);
    try {
      await api.openShift({
        user_id: userId,
        opening_cash: parsedCash,
        opening_note: openingNote.trim() || undefined,
      });
      await alertSuccess(`Shift ${selectedCashier?.name ?? 'kasir'} berhasil dibuka.`, 'Shift dibuka');
      onOpened();
    } catch (caught) {
      const msg = errorMessage(caught);
      setError(msg);
      await alertError(msg, 'Gagal membuka shift');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open
      title="Buka Shift Kasir"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Batal
          </Button>
          <Button
            variant="primary"
            type="submit"
            form="open-shift-form"
            loading={submitting}
            disabled={availableCashiers.length === 0}
          >
            Buka Shift
          </Button>
        </>
      }
    >
      <form id="open-shift-form" onSubmit={(e) => void handleSubmit(e)} style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
        {error ? (
          <Alert tone="danger" title="Tidak dapat membuka shift">
            {error}
          </Alert>
        ) : null}

        {availableCashiers.length === 0 ? (
          <Alert tone="warning" title="Tidak ada kasir tersedia">
            Semua akun kasir aktif saat ini sudah memiliki shift terbuka, atau belum ada akun kasir aktif di menu Pengguna.
          </Alert>
        ) : null}

        <Select
          label="Kasir"
          value={userId}
          onChange={(e) => setUserId(e.target.value)}
          required
          disabled={availableCashiers.length === 0}
          placeholder={availableCashiers.length === 0 ? 'Tidak ada kasir tersedia' : undefined}
          options={availableCashiers.map((cashier) => ({
            value: cashier.id,
            label: `${cashier.name} (${cashier.email})`,
          }))}
        />

        <TextInput
          label="Modal Awal Laci (Rp)"
          type="number"
          min={0}
          step={1}
          inputMode="numeric"
          value={openingCash}
          onChange={(e) => setOpeningCash(e.target.value)}
          required
        />

        <TextArea
          label="Catatan Pembukaan (Opsional)"
          rows={2}
          placeholder="Contoh: Pecahan kecil Rp 5.000 & Rp 10.000"
          value={openingNote}
          onChange={(e) => setOpeningNote(e.target.value)}
        />
      </form>
    </Modal>
  );
}

function CloseShiftModal({
  shiftId,
  onClose,
  onClosed,
}: {
  shiftId: string;
  onClose: () => void;
  onClosed: () => void;
}) {
  const preview = useResource(() => api.getShift(shiftId), [shiftId]);
  const [actualCashInput, setActualCashInput] = useState('');
  const [closingNote, setClosingNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const shift = preview.data;
  const expectedCash = shift?.cash_drawer.expected_cash ?? 0;
  const parsedActual = actualCashInput.trim() === '' ? null : Number(actualCashInput);
  const isValidActual = parsedActual !== null && Number.isInteger(parsedActual) && parsedActual >= 0;
  const difference = isValidActual ? parsedActual - expectedCash : null;
  const hasDiscrepancy = difference !== null && difference !== 0;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!shift) return;
    setError(null);

    if (!isValidActual || parsedActual === null) {
      setError('Uang fisik aktual di laci wajib diisi berupa bilangan bulat 0 atau lebih.');
      return;
    }
    const cleanNote = closingNote.trim();
    if (difference !== 0 && !cleanNote) {
      setError('Catatan closing wajib diisi karena terdapat selisih uang fisik.');
      return;
    }

    const diffValue = parsedActual - expectedCash;
    const diffText =
      diffValue === 0
        ? 'Saldo laci cocok (selisih Rp 0).'
        : `Terdapat selisih ${diffValue > 0 ? '+' : ''}${formatIDR(diffValue)}.`;

    const cashierName = shift.cashier?.name ?? 'Kasir';

    const confirmed = await confirmAction({
      title: `Tutup Shift ${cashierName}?`,
      text: `Ekspektasi ${formatIDR(expectedCash)}, uang fisik ${formatIDR(parsedActual)}. ${diffText} Sesi login kasir akan langsung dicabut.`,
      confirmLabel: 'Sahkan Closing',
      cancelLabel: 'Batal',
      danger: true,
      icon: diffValue !== 0 ? 'warning' : 'question',
    });
    if (!confirmed) return;

    setSubmitting(true);
    try {
      await api.closeShift(shift.id, {
        actual_cash: parsedActual,
        closing_note: cleanNote || undefined,
      });
      await alertSuccess(`Shift ${cashierName} telah di-closing.`, 'Shift ditutup');
      onClosed();
    } catch (caught) {
      const msg = errorMessage(caught);
      setError(msg);
      await alertError(msg, 'Gagal menutup shift');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open
      title={shift ? `Closing Shift: ${shift.cashier?.name ?? 'Kasir'}` : 'Closing Shift'}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Batal
          </Button>
          <Button
            variant="primary"
            type="submit"
            form="close-shift-form"
            loading={submitting}
            disabled={!shift || preview.loading}
          >
            Sahkan Closing
          </Button>
        </>
      }
    >
      {preview.loading && !shift ? (
        <LoadingState label="Menghitung ringkasan laci…" />
      ) : preview.error ? (
        <Alert tone="danger" title="Gagal memuat ringkasan shift">
          {errorMessage(preview.error)}
        </Alert>
      ) : shift ? (
        <form id="close-shift-form" onSubmit={(e) => void handleSubmit(e)} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {error ? (
            <Alert tone="danger" title="Closing ditolak">
              {error}
            </Alert>
          ) : null}

          <ShiftSummaryBreakdown shift={shift} />

          <TextInput
            label="Uang Fisik Aktual di Laci (Rp)"
            type="number"
            min={0}
            step={1}
            inputMode="numeric"
            placeholder={String(expectedCash)}
            value={actualCashInput}
            onChange={(e) => setActualCashInput(e.target.value)}
            required
          />

          {difference !== null ? (
            <Alert
              tone={hasDiscrepancy ? 'danger' : 'success'}
              title={hasDiscrepancy ? 'Terdapat selisih uang fisik' : 'Saldo laci cocok'}
            >
              <span style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>
                Selisih: {difference > 0 ? '+' : ''}
                {formatIDR(difference)}
              </span>
              {hasDiscrepancy
                ? ' Catatan closing wajib diisi sebelum mengesahkan penutupan shift.'
                : ' Tidak ada selisih antara ekspektasi dan uang fisik.'}
            </Alert>
          ) : null}

          <TextArea
            label={hasDiscrepancy ? 'Catatan Closing (Wajib karena selisih)' : 'Catatan Closing (Opsional)'}
            rows={2}
            placeholder={
              hasDiscrepancy
                ? 'Jelaskan alasan selisih kas fisik...'
                : 'Catatan tambahan penutupan shift (opsional)'
            }
            value={closingNote}
            onChange={(e) => setClosingNote(e.target.value)}
            required={hasDiscrepancy}
          />
        </form>
      ) : null}
    </Modal>
  );
}
