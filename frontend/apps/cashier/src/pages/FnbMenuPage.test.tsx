// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ToastProvider, swal } from '@karaoke/ui';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { FnbMenuPage } from './FnbMenuPage';

vi.mock('../api', () => ({
  api: {
    listFnbItems: vi.fn(),
    createFnbItem: vi.fn(),
    updateFnbItem: vi.fn(),
    deleteFnbItem: vi.fn(),
  },
}));

afterEach(() => {
  swal.close();
  cleanup();
  vi.clearAllMocks();
});

describe('FnbMenuPage', () => {
  it('denies access to cashiers without calling F&B APIs', () => {
    const onNavigate = vi.fn();
    render(
      <ToastProvider>
        <FnbMenuPage role="cashier" onNavigate={onNavigate} />
      </ToastProvider>,
    );

    expect(screen.getByText('Akses ditolak')).toBeTruthy();
    expect(api.listFnbItems).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Ke Dashboard' }));
    expect(onNavigate).toHaveBeenCalledWith('/');
  });

  it('shows fixed Makanan & Minuman filters without custom categories, adjusts stock, and confirms delete via SweetAlert2', async () => {
    vi.mocked(api.listFnbItems).mockResolvedValue([
      {
        id: 'item-1',
        category: 'drink',
        category_label: 'Minuman',
        group_type: 'drink',
        name: 'Red Label',
        description: '',
        price: 650000,
        stock_mode: 'tracked',
        stock_quantity: 4,
        is_available: true,
        is_active: true,
        can_order: true,
        is_out_of_stock: false,
        image_url: '',
        sort_order: 1,
      },
      {
        id: 'item-2',
        category: 'food',
        category_label: 'Makanan',
        group_type: 'food',
        name: 'Kentang Goreng',
        description: '',
        price: 35000,
        stock_mode: 'untracked',
        stock_quantity: 0,
        is_available: true,
        is_active: true,
        can_order: true,
        is_out_of_stock: false,
        image_url: '',
        sort_order: 2,
      },
    ]);
    vi.mocked(api.updateFnbItem).mockResolvedValue({} as never);
    vi.mocked(api.deleteFnbItem).mockResolvedValue(undefined);

    render(
      <ToastProvider>
        <FnbMenuPage role="owner" onNavigate={vi.fn()} />
      </ToastProvider>,
    );

    expect(await screen.findByText('Red Label')).toBeTruthy();
    expect(screen.getByText('Stok: 4')).toBeTruthy();
    expect(screen.getByText('Kentang Goreng')).toBeTruthy();

    // No custom category management UI
    expect(screen.queryByRole('button', { name: 'Tambah Kategori' })).toBeNull();
    expect(screen.queryByText(/Daftar Kategori F&B/i)).toBeNull();

    // Filter tabs: Semua / Makanan / Minuman
    fireEvent.click(screen.getByRole('tab', { name: 'Makanan' }));
    expect(screen.getByText('Kentang Goreng')).toBeTruthy();
    expect(screen.queryByText('Red Label')).toBeNull();

    fireEvent.click(screen.getByRole('tab', { name: 'Minuman' }));
    expect(screen.getByText('Red Label')).toBeTruthy();
    expect(screen.queryByText('Kentang Goreng')).toBeNull();

    fireEvent.click(screen.getByRole('tab', { name: 'Semua' }));

    fireEvent.click(screen.getByRole('button', { name: 'Tambah stok Red Label' }));
    await waitFor(() => expect(api.updateFnbItem).toHaveBeenCalledWith('item-1', { stock_quantity: 5 }));

    fireEvent.click(screen.getByRole('button', { name: 'Tandai Habis' }));
    await waitFor(() => expect(api.updateFnbItem).toHaveBeenCalledWith('item-2', { is_available: false }));
    swal.close();

    // Delete triggers SweetAlert2 confirmation
    const deleteButtons = screen.getAllByRole('button', { name: 'Hapus' });
    fireEvent.click(deleteButtons[0]!);
    expect(document.querySelector('.kk-swal-popup')).not.toBeNull();
    swal.clickConfirm();
    await waitFor(() => expect(api.deleteFnbItem).toHaveBeenCalledWith('item-1'));
  });
});
