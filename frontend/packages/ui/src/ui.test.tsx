// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Alert } from './Alert';
import { AuthLayout } from './AuthLayout';
import { Badge } from './Badge';
import { Button } from './Button';
import { LicenseIcon, SiteIcon } from './KaraokeIcons';
import { DataTable } from './Table';
import { TextInput } from './Field';
import { ConfirmDialog, Modal } from './Modal';
import { RouterProvider, joinAppPath, stripBasePath, useRouter } from './router';
import { ToastProvider, useToast } from './Toast';

afterEach(cleanup);

describe('UI primitives', () => {
  it('renders buttons with variant classes and loading state', () => {
    const onClick = vi.fn();
    const { rerender } = render(
      <Button variant="danger" size="sm" onClick={onClick}>
        Hapus
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'Hapus' });
    expect(button.className).toContain('kk-btn-danger');
    expect(button.className).toContain('kk-btn-sm');
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();

    rerender(
      <Button variant="danger" loading>
        Hapus
      </Button>,
    );
    expect((screen.getByRole('button') as HTMLButtonElement).disabled).toBe(true);
  });

  it('renders text input errors and alerts/badges', () => {
    render(
      <div>
        <TextInput label="Nama Ruangan" error="Nama wajib diisi." defaultValue="" />
        <Alert tone="warning" title="Perhatian">
          Sisa waktu 5 menit.
        </Alert>
        <Badge tone="success">Aktif</Badge>
      </div>,
    );
    const input = screen.getByLabelText(/Nama Ruangan/) as HTMLInputElement;
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText('Nama wajib diisi.').getAttribute('role')).toBe('alert');
    expect(screen.getByText('Perhatian')).toBeTruthy();
    expect(screen.getByText('Aktif')).toBeTruthy();
  });

  it('renders table rows, empty state and loading state', () => {
    const { rerender } = render(
      <DataTable<{ name: string; rate: string }>
        columns={[
          { key: 'name', header: 'Nama' },
          { key: 'rate', header: 'Tarif', align: 'right' },
        ]}
        rows={[{ name: 'Ruang 1', rate: 'Rp75.000' }]}
        rowKey={(row) => row.name}
      />,
    );
    expect(screen.getByText('Ruang 1')).toBeTruthy();
    expect(screen.getByText('Rp75.000')).toBeTruthy();

    rerender(
      <DataTable<{ name: string; rate: string }>
        columns={[{ key: 'name', header: 'Nama' }]}
        rows={[]}
        rowKey={(row) => row.name}
        empty="Kosong"
      />,
    );
    expect(screen.getByText('Kosong')).toBeTruthy();

    rerender(
      <DataTable<{ name: string; rate: string }>
        columns={[{ key: 'name', header: 'Nama' }]}
        rows={[]}
        rowKey={(row) => row.name}
        loading
      />,
    );
    expect(screen.getByRole('status').textContent).toContain('Memuat data');
  });

  it('opens modal and confirm dialog and handles clicks', () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <Modal open title="Detail" onClose={onClose}>
        Konten modal
      </Modal>,
    );
    expect(screen.getByRole('dialog').textContent).toContain('Detail');
    expect(screen.getByText('Konten modal')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Tutup' }));
    expect(onClose).toHaveBeenCalledOnce();

    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    rerender(
      <ConfirmDialog
        open
        title="Hapus site?"
        message="Tindakan ini tidak dapat dibatalkan."
        confirmLabel="Hapus"
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Hapus' }));
    expect(onConfirm).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: 'Batal' }));
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it('renders the auth layout with karaoke vignette and icon facts', () => {
    const { container } = render(
      <AuthLayout
        wordmark="Void"
        summary="Ringkasan portal."
        facts={[
          { label: 'Site', icon: <SiteIcon /> },
          { label: 'Lisensi', icon: <LicenseIcon /> },
        ]}
      >
        <h1>Masuk</h1>
      </AuthLayout>,
    );
    expect(screen.getByRole('main')).toBeTruthy();
    const wordmark = screen.getByRole('img', { name: 'Void' });
    expect(wordmark.className).toBe('kk-auth-wordmark');
    expect(wordmark.getAttribute('src')).toBeTruthy();
    expect(screen.getByText('Ringkasan portal.')).toBeTruthy();
    expect(screen.getByText('Site')).toBeTruthy();
    expect(screen.getByText('Lisensi')).toBeTruthy();
    expect(container.querySelector('.kk-auth-vignette')?.getAttribute('aria-hidden')).toBe('true');
    const icons = container.querySelectorAll('.kk-auth-fact svg');
    expect(icons.length).toBe(2);
    icons.forEach((icon) => {
      expect(icon.getAttribute('aria-hidden')).toBe('true');
      expect(icon.getAttribute('focusable')).toBe('false');
    });
  });

  it('keeps the Void wordmark image when the logo url is blank', () => {
    const { container } = render(
      <AuthLayout
        wordmark="Void"
        logo={{ url: '   ', alt: 'Karaoke Harmoni' }}
        summary="Ringkasan portal."
        facts={[]}
      >
        <h1>Masuk</h1>
      </AuthLayout>,
    );
    const wordmark = container.querySelector('img.kk-auth-wordmark');
    expect(wordmark?.getAttribute('alt')).toBe('Void');
    expect(wordmark?.getAttribute('src')).toBeTruthy();
    expect(container.querySelector('.kk-auth-logo')).toBeNull();
  });

  it('renders the site logo in place of the wordmark and falls back on load error', () => {
    const facts = [{ label: 'Site', icon: <SiteIcon /> }];
    const { container, rerender } = render(
      <AuthLayout
        wordmark="Void"
        logo={{ url: 'https://cdn.example/logo.png', alt: 'Karaoke Harmoni' }}
        summary="Ringkasan portal."
        facts={facts}
      >
        <h1>Masuk</h1>
      </AuthLayout>,
    );

    const image = screen.getByRole('img', { name: 'Karaoke Harmoni' });
    expect(image.getAttribute('src')).toBe('https://cdn.example/logo.png');
    expect(image.className).toBe('kk-auth-logo');
    expect(screen.queryByRole('img', { name: 'Void' })).toBeNull();

    fireEvent.error(image);
    expect(container.querySelector('.kk-auth-logo')).toBeNull();
    const fallback = screen.getByRole('img', { name: 'Void' });
    expect(fallback.className).toBe('kk-auth-wordmark');
    expect(fallback.getAttribute('src')).toBeTruthy();

    rerender(
      <AuthLayout
        wordmark="Void"
        logo={{ url: 'https://cdn.example/logo-baru.png', alt: 'Karaoke Harmoni' }}
        summary="Ringkasan portal."
        facts={facts}
      >
        <h1>Masuk</h1>
      </AuthLayout>,
    );
    const nextImage = screen.getByRole('img', { name: 'Karaoke Harmoni' });
    expect(nextImage.getAttribute('src')).toBe('https://cdn.example/logo-baru.png');
  });

  it('provides toast notifications through context', async () => {
    function Trigger() {
      const { notify } = useToast();
      return (
        <button type="button" onClick={() => notify('Tersimpan', 'success')}>
          Simpan
        </button>
      );
    }
    render(
      <ToastProvider>
        <Trigger />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Simpan' }));
    await waitFor(() => expect(screen.getByText('Tersimpan')).toBeTruthy());
  });
});

describe('router helpers', () => {
  it('strips base paths and joins app paths', () => {
    expect(stripBasePath('/admin/', '/admin/')).toBe('/');
    expect(stripBasePath('/admin/tenants', '/admin/')).toBe('/tenants');
    expect(stripBasePath('/cashier', '/cashier/')).toBe('/');
    expect(stripBasePath('/cashier/rooms', '/cashier/')).toBe('/rooms');
    expect(joinAppPath('/admin/', '/tenants')).toBe('/admin/tenants');
    expect(joinAppPath('/cashier/', '/').replace(/\/$/, '')).toBe('/cashier');
    expect(joinAppPath('/tablet/', '/queue?x=1')).toBe('/tablet/queue?x=1');
  });

  it('navigates with history.pushState and updates the router context', () => {
    window.history.replaceState(null, '', '/admin/');
    function Probe() {
      const router = useRouter();
      return (
        <div>
          <span data-testid="path">{router.path}</span>
          <button type="button" onClick={() => router.navigate('/plans')}>
            Ke Paket
          </button>
        </div>
      );
    }
    render(
      <RouterProvider basePath="/admin/">
        <Probe />
      </RouterProvider>,
    );
    expect(screen.getByTestId('path').textContent).toBe('/');
    fireEvent.click(screen.getByRole('button', { name: 'Ke Paket' }));
    expect(screen.getByTestId('path').textContent).toBe('/plans');
    expect(window.location.pathname).toBe('/admin/plans');
  });
});
