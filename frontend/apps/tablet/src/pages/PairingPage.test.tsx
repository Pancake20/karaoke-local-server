// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { APP_NAME } from '@karaoke/shared';
import type { Branding } from '@karaoke/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { PairingPage } from './PairingPage';

vi.mock('../api', () => ({
  api: { pairDevice: vi.fn(), getBranding: vi.fn() },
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

describe('tablet PairingPage', () => {
  it('renders the default wordmark and keeps the pairing button disabled until the code has 6 digits', async () => {
    const { container } = render(<PairingPage onPaired={vi.fn()} />);

    expect(screen.getByRole('heading', { level: 1, name: 'Tablet Ruangan' })).toBeTruthy();
    expect(screen.getByRole('img', { name: APP_NAME })).toBeTruthy();
    expect(container.querySelector('.kk-auth-logo')).toBeNull();
    expect(container.querySelector('.kk-auth-vignette')).toBeTruthy();
    expect(container.querySelectorAll('.kk-auth-fact svg[aria-hidden="true"]').length).toBe(4);
    await waitFor(() => expect(api.getBranding).toHaveBeenCalledTimes(1));
    const button = screen.getByRole('button', { name: 'Pasangkan Tablet' }) as HTMLButtonElement;
    const input = screen.getByLabelText(/Kode pairing/) as HTMLInputElement;

    expect(button.disabled).toBe(true);

    fireEvent.change(input, { target: { value: '12345' } });
    expect(input.value).toBe('12345');
    expect(button.disabled).toBe(true);

    fireEvent.change(input, { target: { value: '123456' } });
    expect(input.value).toBe('123456');
    expect(button.disabled).toBe(false);

    fireEvent.change(input, { target: { value: '12ab34cd56' } });
    expect(input.value).toBe('123456');
  });

  it('shows the reconnect notice as a warning', async () => {
    render(<PairingPage notice="Sesi perangkat berakhir. Pasangkan ulang." onPaired={vi.fn()} />);

    expect(screen.getByRole('alert').textContent).toContain('Perangkat tidak terhubung');
    expect(screen.getByRole('alert').textContent).toContain('Sesi perangkat berakhir. Pasangkan ulang.');
    await waitFor(() => expect(api.getBranding).toHaveBeenCalledTimes(1));
  });

  it('shows the branding logo in place of the wordmark when logo_url is set', async () => {
    vi.mocked(api.getBranding).mockResolvedValue(
      makeBranding({ site_name: 'Karaoke Harmoni', logo_url: '  https://cdn.example/harmoni.png  ' }),
    );
    const { container } = render(<PairingPage onPaired={vi.fn()} />);

    const image = await screen.findByRole('img', { name: 'Karaoke Harmoni' });
    expect(image.getAttribute('src')).toBe('https://cdn.example/harmoni.png');
    expect(image.className).toBe('kk-auth-logo');
    expect(container.querySelector('.kk-auth-wordmark')).toBeNull();
  });

  it('keeps the default wordmark and hides errors when branding fails', async () => {
    vi.mocked(api.getBranding).mockRejectedValue(new Error('offline'));
    const { container } = render(<PairingPage onPaired={vi.fn()} />);

    await waitFor(() => expect(api.getBranding).toHaveBeenCalledTimes(1));
    const wordmark = container.querySelector('.kk-auth-wordmark');
    expect(wordmark?.tagName).toBe('IMG');
    expect(wordmark?.getAttribute('alt')).toBe(APP_NAME);
    expect(container.querySelector('.kk-auth-logo')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
