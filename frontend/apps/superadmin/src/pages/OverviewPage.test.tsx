// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { formatIDR, formatNumberID } from '@karaoke/shared';
import type { Overview, TelemetryLog } from '@karaoke/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { OverviewPage } from './OverviewPage';

vi.mock('../api', () => ({
  api: { overview: vi.fn() },
}));

const telemetry: TelemetryLog[] = [
  {
    id: 't1',
    site_id: 's1',
    site_code: 'JKT-01',
    site_name: 'Jakarta 01',
    recorded_at: '2026-12-19T08:00:00.000Z',
    active_rooms_count: 5,
    daily_sessions_count: 12,
    daily_revenue_summary: 1500000,
    devices_online: 8,
    server_online: true,
  },
  {
    id: 't2',
    site_id: 's2',
    site_code: 'BDG-02',
    site_name: 'Bandung 02',
    recorded_at: '2026-12-19T07:00:00.000Z',
    active_rooms_count: 2,
    daily_sessions_count: 4,
    daily_revenue_summary: 0,
    devices_online: 4,
    server_online: false,
  },
  {
    id: 't3',
    site_id: 's1',
    site_code: 'JKT-01',
    site_name: 'Jakarta 01',
    recorded_at: '2026-12-19T06:00:00.000Z',
    active_rooms_count: 3,
    daily_sessions_count: 7,
    daily_revenue_summary: 500000,
    devices_online: 6,
    server_online: true,
  },
];

const overview: Overview = {
  tenants_count: 4,
  sites_count: 10,
  active_sites: 7,
  suspended_sites: 3,
  mrr: 1500000,
  unpaid_invoices_count: 2,
  unpaid_invoices_amount: 750000,
  telemetry,
  recent_audit_logs: [
    {
      id: 'a1',
      actor: 'owner@example.com',
      site_code: 'JKT-01',
      action: 'session.started',
      metadata: {},
      created_at: '2026-12-19T08:00:00.000Z',
    },
  ],
};

function metricCards(container: HTMLElement, label: string): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>('.kk-metric')).filter(
    (card) => card.querySelector('.kk-metric-label')?.textContent === label,
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('superadmin OverviewPage', () => {
  it('shows a loading state before data resolves', () => {
    vi.mocked(api.overview).mockReturnValue(new Promise(() => {}));
    render(<OverviewPage />);
    expect(screen.getAllByText('Memuat ringkasan platform…').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText('Total Tenant')).toBeNull();
  });

  it('renders bento summary cards, MRR highlight, chart, progress, and tables from api data', async () => {
    vi.mocked(api.overview).mockResolvedValue(overview);
    const { container } = render(<OverviewPage />);

    expect(await screen.findByText('Total Tenant')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Ringkasan Platform' })).toBeTruthy();

    const tenant = metricCards(container, 'Total Tenant')[0];
    expect(tenant.textContent).toContain(formatNumberID(4));

    const sites = metricCards(container, 'Total Site')[0];
    expect(sites.textContent).toContain(formatNumberID(10));
    expect(sites.textContent).toContain('7 aktif · 3 ditangguhkan');

    const mrr = metricCards(container, 'MRR')[0];
    expect(mrr.className).toContain('kk-metric-accent');
    expect(mrr.textContent).toContain(formatIDR(1500000));
    expect(mrr.textContent).toContain('Pendapatan berulang bulanan');

    const invoices = metricCards(container, 'Invoice Tertunggak')[0];
    expect(invoices.className).toContain('kk-metric-warning');
    expect(invoices.textContent).toContain(formatNumberID(2));
    expect(invoices.textContent).toContain(formatIDR(750000));

    expect(metricCards(container, 'Site Aktif')[0].textContent).toContain(formatNumberID(7));
    expect(metricCards(container, 'Site Ditangguhkan')[0].textContent).toContain(formatNumberID(3));

    const chart = container.querySelector<HTMLElement>('.kk-chart');
    expect(chart).toBeTruthy();
    const columns = Array.from(chart!.querySelectorAll<HTMLElement>('.kk-chart-col'));
    expect(columns.length).toBe(2);
    expect(columns[0].textContent).toContain('JKT-01');
    expect(columns[0].textContent).toContain(formatIDR(1500000));
    expect(columns[0].textContent).not.toContain(formatIDR(500000));
    expect(columns[0].getAttribute('title')).toContain(formatIDR(1500000));
    expect(columns[1].textContent).toContain('BDG-02');
    expect(columns[1].textContent).toContain(formatIDR(0));

    const bars = chart!.querySelectorAll<HTMLElement>('.kk-chart-bar');
    expect(bars[0].style.height).toBe('100%');
    expect(bars[0].className).toContain('kk-chart-bar-accent');
    expect(bars[0].getAttribute('aria-hidden')).toBe('true');
    expect(bars[1].style.height).toBe('0%');

    const progress = screen.getByRole('progressbar', { name: 'Site Aktif' });
    expect(progress.getAttribute('aria-valuemin')).toBe('0');
    expect(progress.getAttribute('aria-valuemax')).toBe('100');
    expect(progress.getAttribute('aria-valuenow')).toBe('70');
    expect(container.querySelector<HTMLElement>('.kk-meter-fill')?.style.width).toBe('70%');
    expect(screen.getByText('7 dari 10 site aktif')).toBeTruthy();

    expect(screen.getByRole('heading', { name: 'Pendapatan Hari Ini per Site' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Aktivitas Terbaru' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Telemetri Terbaru' })).toBeTruthy();
    expect(container.querySelectorAll('table').length).toBe(2);

    const auditCard = screen.getByRole('heading', { name: 'Aktivitas Terbaru' }).closest('.kk-card') as HTMLElement;
    const audit = within(auditCard);
    expect(audit.getByText('owner@example.com')).toBeTruthy();
    expect(audit.getByText('session.started')).toBeTruthy();
    expect(audit.getByRole('columnheader', { name: 'Waktu' })).toBeTruthy();
    expect(audit.getByRole('columnheader', { name: 'Aktor' })).toBeTruthy();
    expect(audit.getByRole('columnheader', { name: 'Site' })).toBeTruthy();
    expect(audit.getByRole('columnheader', { name: 'Aksi' })).toBeTruthy();

    const telemetryCard = screen.getByRole('heading', { name: 'Telemetri Terbaru' }).closest('.kk-card') as HTMLElement;
    const telemetryTable = within(telemetryCard);
    expect(telemetryTable.getByText('Bandung 02')).toBeTruthy();
    expect(telemetryTable.getByRole('columnheader', { name: 'Ruangan Aktif' })).toBeTruthy();
    expect(telemetryTable.getByRole('columnheader', { name: 'Perangkat Online' })).toBeTruthy();
  });

  it('handles zero sites and empty telemetry without dividing by zero', async () => {
    vi.mocked(api.overview).mockResolvedValue({
      ...overview,
      sites_count: 0,
      active_sites: 0,
      suspended_sites: 0,
      telemetry: [],
      recent_audit_logs: [],
    });
    const { container } = render(<OverviewPage />);

    const progress = await screen.findByRole('progressbar', { name: 'Site Aktif' });
    expect(progress.getAttribute('aria-valuenow')).toBe('0');
    expect(container.querySelector<HTMLElement>('.kk-meter-fill')?.style.width).toBe('0%');
    expect(screen.getByText('0 dari 0 site aktif')).toBeTruthy();
    expect(container.querySelector('.kk-chart')).toBeNull();
    expect(screen.getAllByText('Belum ada data telemetri.').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Belum ada aktivitas tercatat.')).toBeTruthy();
  });

  it('shows an error alert with retry when overview fails', async () => {
    vi.mocked(api.overview).mockRejectedValue(new Error('Server cloud tidak dapat dihubungi'));
    render(<OverviewPage />);

    expect(await screen.findByText('Gagal memuat ringkasan')).toBeTruthy();
    expect(screen.getByText('Server cloud tidak dapat dihubungi')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Coba lagi' })).toBeTruthy();
  });
});
