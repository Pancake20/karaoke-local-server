// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { LocalRole } from '@karaoke/shared';
import { ToastProvider } from '@karaoke/ui';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from './api';
import { cashierUser, dashboardFixture, ownerUser } from './test-fixtures';
import { buildNav, RouteContent } from './App';

vi.mock('./api', () => ({
  api: {
    getDashboard: vi.fn(),
    getToken: vi.fn(() => null),
    refreshLicense: vi.fn(),
    toggleRoomLock: vi.fn(),
  },
  env: { localWsUrl: 'ws://localhost:8080', reverbAppKey: 'app-key', localApiUrl: 'http://localhost:8000' },
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('cashier navigation and routes', () => {
  it('builds icon nav with Buka Sesi after Dashboard and before Ruangan for every local role', () => {
    for (const user of [ownerUser, cashierUser]) {
      const nav = buildNav(user);
      expect(nav.slice(0, 3).map((item) => item.label)).toEqual(['Dashboard', 'Buka Sesi', 'Ruangan']);
      expect(nav.find((item) => item.label === 'Buka Sesi')?.href).toBe('/open-session');
      nav.forEach((item) => expect(item.icon).toBeTruthy());
    }
  });

  it('denies /open-session for a role without sessions.operate', () => {
    const onNavigate = vi.fn();
    const denied = { ...cashierUser, role: 'staff' as LocalRole };
    render(
      <ToastProvider>
        <RouteContent path="/open-session" user={denied} onNavigate={onNavigate} />
      </ToastProvider>,
    );

    expect(screen.getByText('Akses ditolak')).toBeTruthy();
    expect(api.getDashboard).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Ke Dashboard' }));
    expect(onNavigate).toHaveBeenCalledWith('/');
  });

  it('routes /open-session to the Buka Sesi page for cashiers', async () => {
    vi.mocked(api.getDashboard).mockResolvedValue(dashboardFixture());
    render(
      <ToastProvider>
        <RouteContent path="/open-session" user={cashierUser} onNavigate={vi.fn()} />
      </ToastProvider>,
    );

    expect(await screen.findByRole('heading', { name: 'Buka Sesi' })).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Mulai Sesi' })).toBeTruthy();
  });

  it('routes / to the summary dashboard without session controls', async () => {
    vi.mocked(api.getDashboard).mockResolvedValue(dashboardFixture());
    render(
      <ToastProvider>
        <RouteContent path="/" user={ownerUser} onNavigate={vi.fn()} />
      </ToastProvider>,
    );

    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Mulai Sesi' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Kunci Tablet' })).toBeNull();
  });

  it('shows Menu F&B nav only for owner and denies /fnb for cashier', () => {
    const ownerNav = buildNav(ownerUser);
    const cashierNav = buildNav(cashierUser);
    expect(ownerNav.some((item) => item.href === '/fnb')).toBe(true);
    expect(cashierNav.some((item) => item.href === '/fnb')).toBe(false);

    render(
      <ToastProvider>
        <RouteContent path="/fnb" user={cashierUser} onNavigate={vi.fn()} />
      </ToastProvider>,
    );
    expect(screen.getByText('Akses ditolak')).toBeTruthy();
  });

  it('shows Shift Kasir nav only for owner and denies /shifts for cashier', () => {
    const ownerNav = buildNav(ownerUser);
    const cashierNav = buildNav(cashierUser);
    expect(ownerNav.some((item) => item.href === '/shifts')).toBe(true);
    expect(cashierNav.some((item) => item.href === '/shifts')).toBe(false);

    render(
      <ToastProvider>
        <RouteContent path="/shifts" user={cashierUser} onNavigate={vi.fn()} />
      </ToastProvider>,
    );
    expect(screen.getByText('Akses ditolak')).toBeTruthy();
  });
});
