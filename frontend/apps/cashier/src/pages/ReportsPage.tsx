import { useState } from 'react';
import type { FormEvent } from 'react';
import { errorMessage } from '@karaoke/api-client';
import {
  addDaysToDateInput,
  formatIDR,
  formatNumberID,
  todayDateInputValue,
} from '@karaoke/shared';
import type { ReportGroupBy, ReportResponse } from '@karaoke/shared';
import {
  Alert,
  Button,
  Card,
  DataTable,
  PageHeader,
  Select,
  StatCard,
  TextInput,
  useResource,
} from '@karaoke/ui';
import type { Column } from '@karaoke/ui';
import { api } from '../api';

interface AppliedFilters {
  from: string;
  to: string;
  groupBy: ReportGroupBy;
}

export function ReportsPage() {
  const defaultTo = todayDateInputValue();
  const defaultFrom = addDaysToDateInput(defaultTo, -6);
  const [draftFrom, setDraftFrom] = useState(defaultFrom);
  const [draftTo, setDraftTo] = useState(defaultTo);
  const [draftGroupBy, setDraftGroupBy] = useState<ReportGroupBy>('room');
  const [formError, setFormError] = useState<string | null>(null);
  const [applied, setApplied] = useState<AppliedFilters>({
    from: defaultFrom,
    to: defaultTo,
    groupBy: 'room',
  });

  const report = useResource<ReportResponse>(
    () => api.getReport({ from: applied.from, to: applied.to, group_by: applied.groupBy }),
    [applied.from, applied.to, applied.groupBy],
  );

  const handleApply = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);
    if (!draftFrom || !draftTo) {
      setFormError('Tanggal mulai dan tanggal akhir wajib diisi.');
      return;
    }
    if (draftFrom > draftTo) {
      setFormError('Tanggal mulai tidak boleh setelah tanggal akhir.');
      return;
    }
    setApplied({ from: draftFrom, to: draftTo, groupBy: draftGroupBy });
  };

  const rows = report.data?.rows ?? [];
  const columns: Column<ReportResponse['rows'][number]>[] = [
    {
      key: 'label',
      header: applied.groupBy === 'room' ? 'Ruangan' : 'Kasir',
      render: (row) => <strong>{row.label}</strong>,
    },
    {
      key: 'sessions',
      header: 'Jumlah Sesi',
      align: 'right',
      render: (row) => formatNumberID(row.sessions),
    },
    {
      key: 'transactions',
      header: 'Jumlah Transaksi',
      align: 'right',
      render: (row) => formatNumberID(row.transactions),
    },
    {
      key: 'revenue',
      header: 'Pendapatan',
      align: 'right',
      render: (row) => <strong>{formatIDR(row.revenue)}</strong>,
    },
  ];

  return (
    <div>
      <PageHeader
        title="Laporan"
        subtitle="Rekap sesi, transaksi, dan pendapatan per ruangan atau kasir."
        actions={
          <Button variant="secondary" onClick={report.reload} loading={report.loading && Boolean(report.data)}>
            Muat ulang
          </Button>
        }
      />

      <Card title="Filter Laporan" className="kk-filter-card">
        <form onSubmit={handleApply}>
          <div className="kk-filters">
            <TextInput
              label="Dari Tanggal"
              type="date"
              value={draftFrom}
              onChange={(event) => setDraftFrom(event.target.value)}
              required
            />
            <TextInput
              label="Sampai Tanggal"
              type="date"
              value={draftTo}
              onChange={(event) => setDraftTo(event.target.value)}
              required
            />
            <Select
              label="Kelompokkan per"
              value={draftGroupBy}
              onChange={(event) => setDraftGroupBy(event.target.value as ReportGroupBy)}
              options={[
                { value: 'room', label: 'Ruangan' },
                { value: 'cashier', label: 'Kasir' },
              ]}
            />
          </div>
          {formError ? <Alert tone="warning">{formError}</Alert> : null}
          <Button type="submit" variant="secondary">
            Tampilkan Laporan
          </Button>
        </form>
      </Card>

      {report.error ? (
        <Alert
          tone="danger"
          title="Gagal memuat laporan"
          actions={
            <Button size="sm" variant="secondary" onClick={report.reload}>
              Coba lagi
            </Button>
          }
        >
          {errorMessage(report.error)}
        </Alert>
      ) : null}

      {report.data ? (
        <div className="kk-stack">
          <div className="kk-stat-grid">
            <StatCard label="Total Sesi" value={formatNumberID(report.data.totals.sessions)} />
            <StatCard label="Total Transaksi" value={formatNumberID(report.data.totals.transactions)} />
            <StatCard
              label="Total Pendapatan"
              value={formatIDR(report.data.totals.revenue)}
              tone="success"
              hint={`${report.data.from} s.d. ${report.data.to}`}
            />
          </div>
        </div>
      ) : null}

      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(row) => row.key}
        loading={report.loading && !report.data}
        empty="Tidak ada data laporan untuk periode ini."
        caption="Rincian laporan"
      />
    </div>
  );
}
