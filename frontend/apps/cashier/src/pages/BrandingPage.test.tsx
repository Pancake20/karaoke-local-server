// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ApiError } from '@karaoke/api-client';
import type { Branding } from '@karaoke/shared';
import { ToastProvider } from '@karaoke/ui';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { BrandingPage } from './BrandingPage';

vi.mock('../api', () => ({
  api: {
    getBranding: vi.fn(),
    updateBranding: vi.fn(),
    uploadBrandingLogo: vi.fn(),
    deleteBrandingLogo: vi.fn(),
  },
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

function renderPage() {
  return render(
    <ToastProvider>
      <BrandingPage />
    </ToastProvider>,
  );
}

function logoFile(name = 'logo.png', type = 'image/png'): File {
  return new File([new Uint8Array([137, 80, 78, 71])], name, { type });
}

beforeEach(() => {
  vi.mocked(api.getBranding).mockResolvedValue(makeBranding());
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('cashier BrandingPage logo upload', () => {
  it('shows the empty logo state instead of a URL field', async () => {
    renderPage();

    expect(await screen.findByText('Belum ada logo. Portal login memakai wordmark default.')).toBeTruthy();
    expect(screen.queryByLabelText(/URL Logo/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Hapus logo' })).toBeNull();

    const input = screen.getByLabelText(/Unggah Logo/) as HTMLInputElement;
    expect(input.type).toBe('file');
    expect(input.accept).toBe('image/png,image/jpeg,image/webp');
    expect(screen.getByText(/maksimal 1 MB/)).toBeTruthy();
  });

  it('uploads the selected file immediately and shows the preview', async () => {
    vi.mocked(api.uploadBrandingLogo).mockResolvedValue(
      makeBranding({ logo_url: 'https://local.test/api/local/branding/logo?v=abc123' }),
    );
    renderPage();
    await screen.findByText('Belum ada logo. Portal login memakai wordmark default.');

    const input = screen.getByLabelText(/Unggah Logo/) as HTMLInputElement;
    const file = logoFile();
    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() => expect(api.uploadBrandingLogo).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.uploadBrandingLogo).mock.calls[0][0].name).toBe('logo.png');

    const image = await screen.findByRole('img', { name: 'Logo Karaoke Harmoni' });
    expect(image.getAttribute('src')).toBe('https://local.test/api/local/branding/logo?v=abc123');
    expect(await screen.findByText('Logo diperbarui.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Hapus logo' })).toBeTruthy();
    expect(input.value).toBe('');
  });

  it('shows the server error when the upload is rejected', async () => {
    vi.mocked(api.uploadBrandingLogo).mockRejectedValue(
      new ApiError({
        status: 422,
        code: 'validation_error',
        message: 'Data yang dikirim tidak valid.',
        errors: { logo: ['Logo maksimal 1 MB.'] },
      }),
    );
    renderPage();
    await screen.findByText('Belum ada logo. Portal login memakai wordmark default.');

    const input = screen.getByLabelText(/Unggah Logo/) as HTMLInputElement;
    fireEvent.change(input, { target: { files: [logoFile('besar.png')] } });

    expect(await screen.findByText('Gagal memperbarui logo')).toBeTruthy();
    expect(screen.getByText('Data yang dikirim tidak valid. (Logo maksimal 1 MB.)')).toBeTruthy();
    expect(screen.getByText('Belum ada logo. Portal login memakai wordmark default.')).toBeTruthy();
    expect(screen.queryByRole('img')).toBeNull();
    expect(input.value).toBe('');
  });

  it('deletes the logo and returns to the empty state', async () => {
    vi.mocked(api.getBranding).mockResolvedValue(
      makeBranding({ logo_url: 'https://local.test/api/local/branding/logo?v=abc123' }),
    );
    vi.mocked(api.deleteBrandingLogo).mockResolvedValue(makeBranding());
    renderPage();

    await screen.findByRole('img', { name: 'Logo Karaoke Harmoni' });
    fireEvent.click(screen.getByRole('button', { name: 'Hapus logo' }));

    await waitFor(() => expect(api.deleteBrandingLogo).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('Logo dihapus.')).toBeTruthy();
    expect(screen.getByText('Belum ada logo. Portal login memakai wordmark default.')).toBeTruthy();
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Hapus logo' })).toBeNull();
  });

  it('saves the text fields without sending logo_url and keeps the preview', async () => {
    const logoUrl = 'https://local.test/api/local/branding/logo?v=abc123';
    vi.mocked(api.getBranding).mockResolvedValue(makeBranding({ logo_url: logoUrl }));
    vi.mocked(api.updateBranding).mockResolvedValue(
      makeBranding({ site_name: 'Karaoke Baru', tagline: 'Karaoke seru', logo_url: logoUrl }),
    );
    renderPage();

    await screen.findByRole('img', { name: 'Logo Karaoke Harmoni' });
    fireEvent.change(screen.getByLabelText(/Nama Site/), { target: { value: 'Karaoke Baru' } });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Branding' }));

    await waitFor(() => expect(api.updateBranding).toHaveBeenCalledTimes(1));
    const payload = vi.mocked(api.updateBranding).mock.calls[0][0];
    expect(payload).toEqual({
      site_name: 'Karaoke Baru',
      tagline: '',
      primary_color: '#7A1F2B',
      secondary_color: '#D9A441',
      receipt_footer: '',
    });
    expect(await screen.findByText('Branding site disimpan.')).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Logo Karaoke Baru' }).getAttribute('src')).toBe(logoUrl);
  });
});
