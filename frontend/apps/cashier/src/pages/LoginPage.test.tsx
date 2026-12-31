// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ApiError } from '@karaoke/api-client';
import { APP_NAME } from '@karaoke/shared';
import type { Branding } from '@karaoke/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { LoginPage } from './LoginPage';

vi.mock('../api', () => ({
  api: { login: vi.fn(), getBranding: vi.fn() },
}));

function makeBranding(overrides: Partial<Branding> = {}): Branding {
  return {
    site_name: 'Karaoke Harmoni',
    tagline: '',
    logo_url: '',
    primary_color: '#7A1F2B',
    secondary_color: '#D9A441',
    receipt_footer: '',
    ...overrides,
  };
}

beforeEach(() => {
  vi.mocked(api.getBranding).mockResolvedValue(makeBranding());
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('cashier LoginPage', () => {
  it('renders the portal identity and validates an empty submit', async () => {
    const onLoggedIn = vi.fn();
    const { container } = render(<LoginPage onLoggedIn={onLoggedIn} />);

    expect(screen.getByRole('heading', { level: 1, name: 'Masuk ke portal kasir' })).toBeTruthy();
    expect(screen.getByText('Operasikan ruangan, sesi, transaksi, dan laporan site ini.')).toBeTruthy();
    expect(screen.getByText('Perangkat')).toBeTruthy();
    expect(screen.getByRole('img', { name: APP_NAME })).toBeTruthy();
    expect(container.querySelector('.kk-auth-logo')).toBeNull();
    expect(container.querySelector('.kk-auth-vignette')).toBeTruthy();
    expect(container.querySelectorAll('.kk-auth-fact svg[aria-hidden="true"]').length).toBe(5);
    await waitFor(() => expect(api.getBranding).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole('button', { name: 'Masuk' }));

    expect(screen.getByText('Email wajib diisi.')).toBeTruthy();
    expect(screen.getByText('Kata sandi wajib diisi.')).toBeTruthy();
    expect(onLoggedIn).not.toHaveBeenCalled();
  });

  it('shows the branding logo in place of the wordmark when logo_url is set', async () => {
    vi.mocked(api.getBranding).mockResolvedValue(
      makeBranding({ site_name: 'Karaoke Harmoni', logo_url: '  https://cdn.example/harmoni.png  ' }),
    );
    const { container } = render(<LoginPage onLoggedIn={vi.fn()} />);

    const image = await screen.findByRole('img', { name: 'Karaoke Harmoni' });
    expect(image.getAttribute('src')).toBe('https://cdn.example/harmoni.png');
    expect(image.className).toBe('kk-auth-logo');
    expect(container.querySelector('.kk-auth-wordmark')).toBeNull();
  });

  it('falls back to the app name for the logo alt when site_name is empty', async () => {
    vi.mocked(api.getBranding).mockResolvedValue(
      makeBranding({ site_name: '', logo_url: 'https://cdn.example/harmoni.png' }),
    );
    render(<LoginPage onLoggedIn={vi.fn()} />);

    const image = await screen.findByRole('img', { name: APP_NAME });
    expect(image.getAttribute('src')).toBe('https://cdn.example/harmoni.png');
  });

  it('keeps the default wordmark and hides errors when branding fails', async () => {
    vi.mocked(api.getBranding).mockRejectedValue(new Error('offline'));
    const { container } = render(<LoginPage onLoggedIn={vi.fn()} />);

    await waitFor(() => expect(api.getBranding).toHaveBeenCalledTimes(1));
    const wordmark = container.querySelector('.kk-auth-wordmark');
    expect(wordmark?.tagName).toBe('IMG');
    expect(wordmark?.getAttribute('alt')).toBe(APP_NAME);
    expect(container.querySelector('.kk-auth-logo')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows a clear alert when cashier login is rejected because no shift is open', async () => {
    vi.mocked(api.login).mockRejectedValue(
      new ApiError({
        message: 'Shift Anda belum dibuka oleh Owner. Hubungi Owner untuk membuka shift.',
        status: 403,
        code: 'shift_not_open',
      }),
    );

    render(<LoginPage onLoggedIn={vi.fn()} />);
    fireEvent.change(screen.getByLabelText(/Email/i), { target: { value: 'kasir@example.test' } });
    fireEvent.change(screen.getByLabelText(/Kata sandi/i), { target: { value: 'password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Masuk' }));

    expect(await screen.findByText('Shift belum dibuka')).toBeTruthy();
    expect(
      screen.getByText('Shift Anda belum dibuka oleh Owner. Hubungi Owner untuk membuka shift.'),
    ).toBeTruthy();
  });
});
