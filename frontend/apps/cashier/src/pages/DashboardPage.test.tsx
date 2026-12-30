// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { formatIDR, formatNumberID } from '@karaoke/shared';
import { ToastProvider } from '@karaoke/ui';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { dashboardFixture } from '../test-fixtures';
import { DashboardPage } from './DashboardPage';

vi.mock('../api', () => ({
  api: {
    getDashboard: vi.fn(),
    getToken: vi.fn(() => null),
    refreshLicense: vi.fn(),
    toggleRoomLock: vi.fn(),
  },
  env: { localWsUrl: 'ws://localhost:8080', reverbAppKey: 'app-key', localApiUrl: 'http://localhost:8000' },
}));

function renderPage(role: 'owner' | 'cashier', onNavigate = vi.fn()) {
  const result = render(
    <ToastProvider>
      <DashboardPage role={role} onNavigate={onNavigate} />
    </ToastProvider>,
  );
  return { ...result, onNavigate };
}

function metricCards(container: HTMLElement): Map<string, HTMLElement> {
  const map = new Map<string, HTMLElement>();
  container.querySelectorAll<HTMLElement>('.kk-metric').forEach((card) => {
    const label = card.querySelector('.kk-metric-label')?.textContent;
    if (label) map.set(label, card);
  });
  return map;
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('cashier DashboardPage', () => {
  it('renders summary metrics, chart, license status, and read-only rooms without session controls', async () => {
    const dashboard = dashboardFixture();
    vi.mocked(api.getDashboard).mockResolvedValue(dashboard);
    const { container, onNavigate } = renderPage('owner');

    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeTruthy();
    expect(screen.getAllByText('Karaoke Harmoni · JKT-01').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole('button', { name: 'Muat ulang' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Buka Sesi' }));
    expect(onNavigate).toHaveBeenCalledWith('/open-session');

    const metrics = metricCards(container);
    const revenue = metrics.get('Pendapatan Hari Ini');
    expect(revenue?.className).toContain('kk-metric-accent');
    expect(revenue?.textContent).toContain(formatIDR(450000));
    expect(revenue?.textContent).toContain('4 transaksi');
    expect(metrics.get('Sesi Aktif')?.textContent).toContain(formatNumberID(1));
    expect(metrics.get('Ruangan Tersedia')?.textContent).toContain(formatNumberID(3));
    expect(metrics.get('Ruangan Terisi')?.textContent).toContain(formatNumberID(1));
    expect(metrics.get('Dalam Perawatan')?.className).toContain('kk-metric-warning');
    expect(metrics.get('Dalam Perawatan')?.textContent).toContain(formatNumberID(1));
    expect(metrics.get('Sesi Hari Ini')?.textContent).toContain(formatNumberID(6));

    const progress = screen.getByRole('progressbar', { name: 'Okupansi Ruangan' });
    expect(progress.getAttribute('aria-valuenow')).toBe('20');
    expect(container.querySelector<HTMLElement>('.kk-meter-fill')?.style.width).toBe('20%');
    expect(screen.getByText('1 dari 5 ruangan terisi')).toBeTruthy();

    const chart = screen.getByRole('list', { name: 'Status ruangan' });
    const columns = within(chart).getAllByRole('listitem');
    expect(columns.length).toBe(3);
    expect(columns[0].textContent).toContain('Tersedia');
    expect(columns[1].textContent).toContain('Terisi');
    expect(columns[2].textContent).toContain('Perawatan');
    const bars = chart.querySelectorAll<HTMLElement>('.kk-chart-bar');
    expect(bars[0].style.height).toBe('100%');
    expect(bars[1].className).toContain('kk-chart-bar-accent');
    expect(Number.parseFloat(bars[1].style.height)).toBeGreaterThan(0);
    expect(Number.parseFloat(bars[1].style.height)).toBeLessThan(100);

    expect(screen.getByRole('heading', { name: 'Status Lisensi' })).toBeTruthy();
    expect(screen.getByText('Aktif')).toBeTruthy();
    expect(screen.getByText('Sesi baru diizinkan')).toBeTruthy();
    expect(screen.getByText('Perpanjangan diizinkan')).toBeTruthy();
    expect(screen.getByText('Maks. ruangan:').parentElement?.textContent).toContain('10');
    expect(screen.getByText('Berlaku sampai:')).toBeTruthy();
    expect(screen.getByText('Hari offline:').parentElement?.textContent).toContain('2 / 7');
    expect(screen.getByText('Verifikasi online terakhir:')).toBeTruthy();

    vi.mocked(api.refreshLicense).mockResolvedValue(dashboard.license);
    fireEvent.click(screen.getByRole('button', { name: 'Sinkronkan Lisensi' }));
    await waitFor(() => expect(api.refreshLicense).toHaveBeenCalledOnce());
    expect(await screen.findByText('Lisensi berhasil divalidasi ulang ke cloud.')).toBeTruthy();
    await waitFor(() => expect(api.getDashboard).toHaveBeenCalledTimes(2));

    expect(screen.getByRole('heading', { name: 'Ringkasan Ruangan' })).toBeTruthy();
    expect(screen.getByText('Ruang 1')).toBeTruthy();
    expect(screen.getByText('Ruang 2')).toBeTruthy();
    expect(screen.getByText('Sesi aktif')).toBeTruthy();
    expect(screen.getByText('Tanpa sesi')).toBeTruthy();
    expect(screen.getAllByText('Room Client online').length).toBeGreaterThanOrEqual(1);

    for (const name of [/Mulai Sesi/, /Perpanjang/, /Akhiri & Bayar/, /Akhiri Sesi/, /Kunci Tablet/, /Buka Kunci Tablet/]) {
      expect(screen.queryByRole('button', { name })).toBeNull();
    }
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows the license blocked alert and hides license refresh for cashiers', async () => {
    const base = dashboardFixture();
    vi.mocked(api.getDashboard).mockResolvedValue({
      ...base,
      license: { ...base.license, status: 'suspended', can_start_session: false },
    });
    renderPage('cashier');

    expect(await screen.findByText('Sesi baru sedang diblokir')).toBeTruthy();
    expect(screen.getByText('Ditangguhkan', { selector: '.kk-badge' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Sinkronkan Lisensi' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Buka Sesi' })).toBeTruthy();
  });

  it('handles zero rooms and zero occupancy without dividing by zero', async () => {
    const base = dashboardFixture();
    vi.mocked(api.getDashboard).mockResolvedValue({
      ...base,
      rooms: [],
      stats: {
        active_sessions: 0,
        available_rooms: 0,
        occupied_rooms: 0,
        maintenance_rooms: 0,
        today_revenue: 0,
        today_sessions: 0,
        today_transactions: 0,
      },
    });
    renderPage('cashier');

    await screen.findByRole('heading', { name: 'Dashboard' });
    const progress = screen.getByRole('progressbar', { name: 'Okupansi Ruangan' });
    expect(progress.getAttribute('aria-valuenow')).toBe('0');
    expect(screen.getByText('0 dari 0 ruangan terisi')).toBeTruthy();
    expect(screen.queryByRole('list', { name: 'Status ruangan' })).toBeNull();
    expect(screen.getAllByText('Belum ada ruangan terdaftar di site ini.').length).toBe(2);
  });

  it('shows an error alert with retry when the dashboard fails to load', async () => {
    vi.mocked(api.getDashboard).mockRejectedValue(new Error('Local server tidak dapat dihubungi'));
    renderPage('owner');

    expect(await screen.findByText('Gagal memuat dashboard')).toBeTruthy();
    expect(screen.getByText('Local server tidak dapat dihubungi')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Coba lagi' })).toBeTruthy();
  });

  it('displays Total Jam Terjual alongside sessions and reloads when changing period filter', async () => {
    const base = dashboardFixture();
    vi.mocked(api.getDashboard).mockResolvedValue({
      ...base,
      stats: {
        ...base.stats,
        total_sold_minutes: 150,
        total_sold_hours: 2.5,
      },
    });
    const { container } = renderPage('owner');

    await screen.findByRole('heading', { name: 'Dashboard' });
    const metrics = metricCards(container);
    expect(metrics.get('Total Jam Terjual')?.textContent).toContain('2,5 jam');
    expect(metrics.get('Total Jam Terjual')?.textContent).toContain('150 menit berbayar');

    fireEvent.click(screen.getByRole('button', { name: '7 Hari Terakhir' }));
    await waitFor(() =>
      expect(api.getDashboard).toHaveBeenCalledWith({ period: '7d', from: undefined, to: undefined }),
    );
  });
});
