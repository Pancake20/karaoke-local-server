// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { LocalRole } from '@karaoke/shared';
import { ToastProvider } from '@karaoke/ui';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { availableRoom, busyRoom, dashboardFixture } from '../test-fixtures';
import { OpenSessionPage } from './OpenSessionPage';

vi.mock('../api', () => ({
  api: {
    getDashboard: vi.fn(),
    getToken: vi.fn(() => null),
    refreshLicense: vi.fn(),
    toggleRoomLock: vi.fn(),
  },
  env: { localWsUrl: 'ws://localhost:8080', reverbAppKey: 'app-key', localApiUrl: 'http://localhost:8000' },
}));

function renderPage(role: LocalRole, onNavigate = vi.fn()) {
  const result = render(
    <ToastProvider>
      <OpenSessionPage role={role} onNavigate={onNavigate} />
    </ToastProvider>,
  );
  return { ...result, onNavigate };
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('cashier OpenSessionPage', () => {
  it('renders room cards with live session controls and modals', async () => {
    vi.mocked(api.getDashboard).mockResolvedValue(dashboardFixture());
    const { container } = renderPage('owner');

    expect(await screen.findByRole('heading', { name: 'Buka Sesi' })).toBeTruthy();
    expect(screen.getByText('Karaoke Harmoni · JKT-01')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Muat ulang' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Ruangan' })).toBeTruthy();
    expect(container.querySelectorAll('.kk-room-card').length).toBe(2);

    expect(screen.getByRole('button', { name: 'Mulai Sesi' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Perpanjang' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Akhiri & Bayar' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Kunci Tablet' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Buka Kunci Tablet' })).toBeTruthy();
    expect(screen.getByText('Tablet terkunci')).toBeTruthy();
    expect(screen.getByText('Antrean 2')).toBeTruthy();
    expect(screen.getAllByText('Room Client online').length).toBe(2);
    expect(screen.getByText('Ruangan siap dipakai.')).toBeTruthy();
    expect(screen.getByText(/menit · mulai/)).toBeTruthy();
    expect(screen.getByText(/s\.d\./)).toBeTruthy();
    expect(container.querySelector('.kk-timer')?.textContent).toMatch(/^\d{2}:\d{2}$/);

    fireEvent.click(screen.getByRole('button', { name: 'Mulai Sesi' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Tutup' }));
    expect(screen.queryByRole('dialog')).toBeNull();

    vi.mocked(api.toggleRoomLock).mockResolvedValue({ ...availableRoom, is_tablet_locked: true });
    fireEvent.click(screen.getByRole('button', { name: 'Kunci Tablet' }));
    await waitFor(() => expect(api.toggleRoomLock).toHaveBeenCalledWith('room-1'));
    expect(await screen.findByText('Tablet Ruang 1 dikunci.')).toBeTruthy();
    await waitFor(() => expect(api.getDashboard).toHaveBeenCalledTimes(2));
  });

  it('respects license restrictions on starting and extending sessions', async () => {
    const base = dashboardFixture();
    vi.mocked(api.getDashboard).mockResolvedValue({
      ...base,
      rooms: [availableRoom, busyRoom],
      license: { ...base.license, can_start_session: false, can_extend_session: false },
    });
    renderPage('cashier');

    expect(await screen.findByText('Sesi baru sedang diblokir')).toBeTruthy();
    const start = screen.getByRole('button', { name: 'Mulai Sesi' }) as HTMLButtonElement;
    expect(start.disabled).toBe(true);
    expect(start.getAttribute('title')).toBe('Sesi baru diblokir oleh status lisensi');

    const extend = screen.getByRole('button', { name: 'Perpanjang' }) as HTMLButtonElement;
    expect(extend.disabled).toBe(true);
    expect(extend.getAttribute('title')).toBe('Perpanjangan dibatasi oleh status lisensi');
  });

  it('shows the empty state when no rooms are registered', async () => {
    vi.mocked(api.getDashboard).mockResolvedValue({ ...dashboardFixture(), rooms: [] });
    const { container } = renderPage('cashier');

    expect(await screen.findByRole('heading', { name: 'Ruangan' })).toBeTruthy();
    expect(screen.getByText('Belum ada ruangan terdaftar di site ini.')).toBeTruthy();
    expect(container.querySelectorAll('.kk-room-card').length).toBe(0);
  });

  it('shows an error alert with retry when the dashboard fails to load', async () => {
    vi.mocked(api.getDashboard).mockRejectedValue(new Error('Koneksi ke server lokal ditolak'));
    renderPage('owner');

    expect(await screen.findByText('Gagal memuat dashboard')).toBeTruthy();
    expect(screen.getByText('Koneksi ke server lokal ditolak')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Coba lagi' })).toBeTruthy();
  });

  it('denies roles without sessions.operate without loading data', () => {
    const onNavigate = vi.fn();
    renderPage('staff' as LocalRole, onNavigate);

    expect(screen.getByText('Akses ditolak')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Buka Sesi' })).toBeNull();
    expect(api.getDashboard).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Ke Dashboard' }));
    expect(onNavigate).toHaveBeenCalledWith('/');
  });

  it('shows 30-min presets only for cashier extend modal and free/paid modes for owner', async () => {
    vi.mocked(api.getDashboard).mockResolvedValue(dashboardFixture());
    const cashierView = renderPage('cashier');

    fireEvent.click(await screen.findByRole('button', { name: 'Perpanjang' }));
    expect(screen.getByRole('button', { name: '+30 menit' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '+60 menit' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '+90 menit' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '+120 menit' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Gratis / Kompensasi (Rp 0)' })).toBeNull();
    cashierView.unmount();

    renderPage('owner');
    fireEvent.click(await screen.findByRole('button', { name: 'Perpanjang' }));
    expect(screen.getByRole('button', { name: 'Berbayar (Prorata)' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Gratis / Kompensasi (Rp 0)' }));
    expect(screen.getByText('Kompensasi Gratis Owner')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Tambah Durasi Gratis' })).toBeTruthy();
  });
});
