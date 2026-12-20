// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DashboardIcon, PlayCircleIcon } from './KaraokeIcons';
import { AppShell } from './Layout';

const nav = [
  { href: '/', label: 'Dashboard', icon: <DashboardIcon /> },
  { href: '/open-session', label: 'Buka Sesi', icon: <PlayCircleIcon />, badge: 2 },
];

function renderShell() {
  const onNavigate = vi.fn();
  const onLogout = vi.fn();
  const result = render(
    <AppShell
      brand="Void"
      brandSubtitle="Kasir & Site Admin"
      nav={nav}
      activePath="/"
      onNavigate={onNavigate}
      basePath="/cashier/"
      user={{ name: 'Ani', roleLabel: 'Kasir' }}
      onLogout={onLogout}
      footer={<div>API Contract v1.0.0</div>}
    >
      <p>Konten halaman</p>
    </AppShell>,
  );
  return { ...result, onNavigate, onLogout };
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('AppShell sidebar', () => {
  it('renders expanded by default with icons, accessible nav, and toggle state', () => {
    const { container } = renderShell();

    const toggle = screen.getByRole('button', { name: 'Ciutkan sidebar' });
    expect(toggle.getAttribute('type')).toBe('button');
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(toggle.getAttribute('aria-controls')).toBe('kk-primary-nav');
    expect(toggle.getAttribute('title')).toBe('Ciutkan sidebar');

    const shell = container.querySelector('.kk-shell');
    expect(shell?.className).not.toContain('kk-shell-collapsed');

    const navEl = screen.getByRole('navigation', { name: 'Navigasi utama' });
    expect(navEl.id).toBe('kk-primary-nav');

    const dashboard = screen.getByRole('link', { name: 'Dashboard' });
    expect(dashboard.getAttribute('aria-current')).toBe('page');
    expect(dashboard.getAttribute('href')).toBe('/cashier/');
    expect(dashboard.getAttribute('title')).toBeNull();

    const openSession = screen.getByRole('link', { name: /Buka Sesi/ });
    expect(openSession.getAttribute('aria-current')).toBeNull();
    expect(openSession.querySelector('.kk-nav-label')?.textContent).toBe('Buka Sesi');
    expect(openSession.querySelector('.kk-nav-badge')?.textContent).toBe('2');

    const icons = container.querySelectorAll('.kk-nav-icon svg');
    expect(icons.length).toBe(2);
    icons.forEach((icon) => {
      expect(icon.getAttribute('aria-hidden')).toBe('true');
      expect(icon.getAttribute('focusable')).toBe('false');
    });
    container.querySelectorAll('.kk-nav-icon').forEach((wrapper) => {
      expect(wrapper.getAttribute('aria-hidden')).toBe('true');
    });

    const wordmark = screen.getByRole('img', { name: 'Void' });
    expect(wordmark.className).toBe('kk-brand-wordmark');
    expect(wordmark.getAttribute('src')).toBeTruthy();
    const brandMark = container.querySelector('.kk-brand-mark');
    expect(brandMark?.getAttribute('aria-hidden')).toBe('true');
    const brandIcon = brandMark?.querySelector('img.kk-brand-icon');
    expect(brandIcon?.getAttribute('src')).toBeTruthy();
    expect(brandIcon?.getAttribute('alt')).toBe('');
    expect(container.querySelector('.kk-user-avatar')?.getAttribute('aria-hidden')).toBe('true');
    expect(screen.getByRole('button', { name: 'Keluar' }).getAttribute('title')).toBe('Keluar');
    expect(screen.getByText('API Contract v1.0.0')).toBeTruthy();
  });

  it('collapses, persists the preference, and restores it on mount', () => {
    const first = renderShell();
    fireEvent.click(screen.getByRole('button', { name: 'Ciutkan sidebar' }));

    expect(first.container.querySelector('.kk-shell')?.className).toContain('kk-shell-collapsed');
    expect(first.container.querySelector('.kk-brand-mark')?.getAttribute('aria-hidden')).toBe('true');
    expect(first.container.querySelector('.kk-brand-mark img.kk-brand-icon')).toBeTruthy();
    const expandToggle = screen.getByRole('button', { name: 'Buka sidebar' });
    expect(expandToggle.getAttribute('aria-expanded')).toBe('false');
    expect(expandToggle.getAttribute('title')).toBe('Buka sidebar');
    expect(window.localStorage.getItem('kk.sidebar.collapsed')).toBe('1');

    const openSession = screen.getByRole('link', { name: /Buka Sesi/ });
    expect(openSession.getAttribute('title')).toBe('Buka Sesi');
    expect(openSession.querySelector('.kk-nav-label')?.textContent).toBe('Buka Sesi');
    expect(openSession.querySelector('.kk-nav-badge')?.textContent).toBe('2');
    expect(screen.getByRole('link', { name: 'Dashboard' }).getAttribute('aria-current')).toBe('page');
    first.unmount();

    const second = renderShell();
    expect(second.container.querySelector('.kk-shell')?.className).toContain('kk-shell-collapsed');
    expect(screen.getByRole('button', { name: 'Buka sidebar' }).getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(screen.getByRole('button', { name: 'Buka sidebar' }));
    expect(window.localStorage.getItem('kk.sidebar.collapsed')).toBe('0');
    expect(second.container.querySelector('.kk-shell')?.className).not.toContain('kk-shell-collapsed');
  });

  it('keeps the toggle working when localStorage is blocked', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('storage blocked');
    });

    const { container } = renderShell();
    fireEvent.click(screen.getByRole('button', { name: 'Ciutkan sidebar' }));

    expect(container.querySelector('.kk-shell')?.className).toContain('kk-shell-collapsed');
    expect(screen.getByRole('button', { name: 'Buka sidebar' }).getAttribute('aria-expanded')).toBe('false');
  });

  it('navigates and logs out from the shell controls', () => {
    const { onNavigate, onLogout } = renderShell();

    fireEvent.click(screen.getByRole('button', { name: 'Keluar' }));
    expect(onLogout).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByRole('link', { name: 'Dashboard' }));
    expect(onNavigate).toHaveBeenCalledWith('/');
  });
});
