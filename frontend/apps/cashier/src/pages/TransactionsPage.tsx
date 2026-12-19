import { useState } from 'react';
import type { FormEvent } from 'react';
import { errorMessage } from '@karaoke/api-client';
import {
  PAYMENT_METHOD_LABELS,
  formatDateTime,
  formatIDR,
  labelFor,
} from '@karaoke/shared';
import type { Transaction } from '@karaoke/shared';
import {
  Alert,
  Badge,
  Button,
  Card,
  DataTable,
  PageHeader,
  Select,
  TextInput,
  useResource,
} from '@karaoke/ui';
import type { Column } from '@karaoke/ui';
import { api } from '../api';

const LIMIT_OPTIONS = [50, 100, 200] as const;

interface AppliedFilters {
  from: string;
  to: string;
  limit: number;
}

export function TransactionsPage() {
  const [draftFrom, setDraftFrom] = useState('');
  const [draftTo, setDraftTo] = useState('');
  const [draftLimit, setDraftLimit] = useState<number>(100);
  const [applied, setApplied] = useState<AppliedFilters>({ from: '', to: '', limit: 100 });

  const transactions = useResource(
    () =>
      api.listTransactions({
        from: applied.from || undefined,
        to: applied.to || undefined,
        limit: applied.limit,
      }),
    [applied.from, applied.to, applied.limit],
  );

  const handleApply = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setApplied({ from: draftFrom, to: draftTo, limit: draftLimit });
  };

  const handleReset = () => {
    setDraftFrom('');
    setDraftTo('');
    setDraftLimit(100);
    setApplied({ from: '', to: '', limit: 100 });
  };

  const columns: Column<Transaction>[] = [
    {
      key: 'receipt_number',
      header: 'No. Struk',
      render: (row) => <span className="kk-mono">{row.receipt_number}</span>,
    },
    { key: 'paid_at', header: 'Waktu Bayar', render: (row) => formatDateTime(row.paid_at) },
    { key: 'room_name', header: 'Ruangan', render: (row) => <strong>{row.room_name}</strong> },
    { key: 'cashier_name', header: 'Kasir' },
    {
      key: 'payment_method',
      header: 'Metode',
      render: (row) => <Badge tone="info">{labelFor(PAYMENT_METHOD_LABELS, row.payment_method)}</Badge>,
    },
    { key: 'amount', header: 'Nominal', align: 'right', render: (row) => <strong>{formatIDR(row.amount)}</strong> },
    {
      key: 'cash',
      header: 'Tunai / Kembalian',
      align: 'right',
      render: (row) =>
        row.payment_method === 'cash' ? (
          <div style={{ fontSize: '0.82rem' }}>
            <div>{formatIDR(row.cash_received ?? 0)}</div>
            <div className="kk-muted">Kembali {formatIDR(row.change ?? 0)}</div>
          </div>
        ) : (
          <span className="kk-muted">—</span>
        ),
    },
    {
      key: 'note',
      header: 'Catatan',
      render: (row) => row.note || <span className="kk-muted">—</span>,
    },
  ];

  return (
    <div>
      <PageHeader
        title="Transaksi"
        subtitle="Riwayat pembayaran sesi karaoke, terbaru di atas."
        actions={
          <Button
            variant="secondary"
            onClick={transactions.reload}
            loading={transactions.loading && Boolean(transactions.data)}
          >
            Muat ulang
          </Button>
        }
      />

      <Card title="Filter" className="kk-filter-card">
        <form onSubmit={handleApply}>
          <div className="kk-filters">
            <TextInput
              label="Dari Tanggal"
              type="date"
              value={draftFrom}
              onChange={(event) => setDraftFrom(event.target.value)}
            />
            <TextInput
              label="Sampai Tanggal"
              type="date"
              value={draftTo}
              onChange={(event) => setDraftTo(event.target.value)}
            />
            <Select
              label="Jumlah baris"
              value={String(draftLimit)}
              onChange={(event) => setDraftLimit(Number(event.target.value))}
              options={LIMIT_OPTIONS.map((value) => ({ value: String(value), label: `${value} terbaru` }))}
            />
          </div>
          <div className="kk-row">
            <Button type="submit" variant="secondary">
              Terapkan Filter
            </Button>
            <Button type="button" variant="ghost" onClick={handleReset}>
              Reset
            </Button>
          </div>
        </form>
      </Card>

      {transactions.error ? (
        <Alert
          tone="danger"
          title="Gagal memuat transaksi"
          actions={
            <Button size="sm" variant="secondary" onClick={transactions.reload}>
              Coba lagi
            </Button>
          }
        >
          {errorMessage(transactions.error)}
        </Alert>
      ) : null}

      <DataTable
        columns={columns}
        rows={transactions.data ?? []}
        rowKey={(row) => row.id}
        loading={transactions.loading && !transactions.data}
        empty="Belum ada transaksi untuk filter ini."
        caption="Daftar transaksi"
      />
    </div>
  );
}
