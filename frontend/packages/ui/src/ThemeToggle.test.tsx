// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthLayout } from './AuthLayout';
import { DashboardIcon } from './KaraokeIcons';
import { AppShell } from './Layout';
import { DEFAULT_THEME, THEME_STORAGE_KEY, initTheme } from './theme';
import { ThemeToggle } from './ThemeToggle';

beforeEach(() => {
  window.localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
  document.documentElement.style.colorScheme = '';
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('ThemeToggle and theme management', () => {
  it('defaults to dark mode and renders an icon-only button with dynamic aria-label', () => {
    render(<ThemeToggle />);

    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(document.documentElement.style.colorScheme).toBe('dark');

    const button = screen.getByRole('button', { name: 'Ganti ke mode terang' });
    expect(button.getAttribute('type')).toBe('button');
    expect(button.getAttribute('title')).toBe('Ganti ke mode terang');
    expect(button.textContent?.trim()).toBe('');

    const svg = button.querySelector('svg');
    expect(svg).toBeTruthy();
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.getAttribute('focusable')).toBe('false');
  });

  it('switches to light mode on click, persists to localStorage, and toggles back to dark', () => {
    render(<ThemeToggle />);

    const toLight = screen.getByRole('button', { name: 'Ganti ke mode terang' });
    fireEvent.click(toLight);

    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(document.documentElement.style.colorScheme).toBe('light');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');

    const toDark = screen.getByRole('button', { name: 'Ganti ke mode gelap' });
    expect(toDark.getAttribute('title')).toBe('Ganti ke mode gelap');
    expect(toDark.textContent?.trim()).toBe('');

    fireEvent.click(toDark);
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(document.documentElement.style.colorScheme).toBe('dark');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
  });

  it('restores saved light theme from localStorage on mount and via initTheme', () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, 'light');

    expect(initTheme()).toBe('light');
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');

    render(<ThemeToggle />);
    const button = screen.getByRole('button', { name: 'Ganti ke mode gelap' });
    expect(button.textContent?.trim()).toBe('');
  });

  it('falls back to dark mode for unknown stored values', () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, 'system');

    expect(initTheme()).toBe(DEFAULT_THEME);
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  });

  it('keeps working when localStorage is blocked', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('storage blocked');
    });

    render(<ThemeToggle />);
    const button = screen.getByRole('button', { name: 'Ganti ke mode terang' });
    fireEvent.click(button);

    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(screen.getByRole('button', { name: 'Ganti ke mode gelap' })).toBeTruthy();
  });

  it('switches AppShell sidebar wordmark between dark and light assets and renders toggle in AuthLayout', () => {
    const { unmount } = render(
      <AppShell
        brand="Void"
        brandSubtitle="Portal Kasir"
        nav={[{ href: '/', label: 'Dashboard', icon: <DashboardIcon /> }]}
        activePath="/"
        onNavigate={() => {}}
      >
        <p>Konten</p>
      </AppShell>,
    );

    const darkWordmark = screen.getByRole('img', { name: 'Void' }).getAttribute('src');
    expect(darkWordmark).toContain('void-wordmark-light');

    fireEvent.click(screen.getByRole('button', { name: 'Ganti ke mode terang' }));
    const lightWordmark = screen.getByRole('img', { name: 'Void' }).getAttribute('src');
    expect(lightWordmark).toContain('void-wordmark');
    expect(lightWordmark).not.toContain('void-wordmark-light');
    unmount();

    render(
      <AuthLayout wordmark="Void" summary="Masuk ke portal." facts={[]}>
        <h1>Masuk</h1>
      </AuthLayout>,
    );
    expect(screen.getByRole('button', { name: 'Ganti ke mode gelap' })).toBeTruthy();
  });
});
