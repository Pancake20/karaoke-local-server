// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { RealtimeClient, RealtimeOptions } from '@karaoke/api-client';
import type { RoomState } from '@karaoke/shared';
import { ToastProvider, swal } from '@karaoke/ui';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { RoomPage } from './RoomPage';

vi.mock('../api', () => ({
  api: {
    getToken: vi.fn(() => 'device-token'),
    getRoomState: vi.fn(),
    getRoomCatalog: vi.fn(),
    sendPlaybackCommand: vi.fn(),
    enqueueSong: vi.fn(),
    removeQueueItem: vi.fn(),
    searchYouTube: vi.fn(),
    callWaitress: vi.fn(),
    getRoomFnbMenu: vi.fn(),
    createRoomFnbOrder: vi.fn(),
    getRoomBill: vi.fn(),
    createRoomExtensionRequest: vi.fn(),
  },
  env: {
    localApiUrl: 'http://localhost:8080',
    localWsUrl: 'ws://localhost:8083',
    reverbAppKey: 'key',
  },
}));

vi.mock('@karaoke/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@karaoke/api-client')>();
  return {
    ...actual,
    createRealtime: vi.fn((options: RealtimeOptions): RealtimeClient => ({
      start: () => options.onStatus?.('connected'),
      stop: vi.fn(),
      getStatus: () => 'connected',
    })),
  };
});

function makeActiveState(overrides: Partial<RoomState> = {}): RoomState {
  const now = Date.now();
  return {
    room: { id: 'room-2', name: 'VIP 2', room_type_name: 'VIP', hourly_rate: 150000 },
    session: {
      id: 'sess-1',
      room_id: 'room-2',
      room_name: 'VIP 2',
      cashier_id: 'cashier-1',
      cashier_name: 'Kasir',
      started_at: new Date(now - 2_700_000).toISOString(),
      scheduled_end_at: new Date(now + 600_000).toISOString(),
      actual_end_at: null,
      status: 'active',
      duration_minutes: 60,
      paid_duration_minutes: 60,
      rate_per_hour: 150000,
      total_amount: 150000,
      is_prepaid: true,
    },
    remaining_seconds: 600,
    queue: [],
    playback: {
      status: 'idle',
      current_item: null,
      position_seconds: 0,
      volume: 100,
      updated_at: new Date(now).toISOString(),
      confirmed_at: null,
    },
    tablet_locked: false,
    license: {
      site_code: 'void-01',
      site_name: 'Void Karaoke',
      status: 'active',
      max_rooms: 6,
      issued_at: new Date(now).toISOString(),
      expires_at: new Date(now + 86_400_000).toISOString(),
      offline_grace_days: 7,
      offline_days_count: 0,
      last_verified_online_at: new Date(now).toISOString(),
      can_start_session: true,
      can_extend_session: true,
    },
    active_fnb_orders_count: 1,
    pending_extension_request: null,
    latest_extension_request: null,
    session_bill: {
      session_id: 'sess-1',
      initial_duration_minutes: 60,
      initial_room_amount: 150000,
      paid_extension_minutes: 30,
      paid_extension_amount: 75000,
      extensions: [
        {
          id: 'ext-item-1',
          duration_minutes: 30,
          amount: 75000,
          is_paid: false,
          created_at: new Date(now - 600_000).toISOString(),
        },
      ],
      room_total_amount: 225000,
      room_paid_upfront_amount: 150000,
      fnb_total_amount: 120000,
      fnb_unpaid_amount: 120000,
      extension_unpaid_amount: 75000,
      unpaid_total_amount: 195000,
      grand_total_amount: 345000,
      active_orders_count: 1,
      orders: [
        {
          id: 'ord-1',
          room_id: 'room-2',
          room_name: 'VIP 2',
          session_id: 'sess-1',
          device_id: 'dev-1',
          status: 'processing',
          subtotal_amount: 120000,
          is_settled: false,
          note: 'Gelas dingin',
          rejection_reason: null,
          ordered_at: new Date(now - 300_000).toISOString(),
          processed_at: new Date(now - 120_000).toISOString(),
          processed_by_name: 'Kasir',
          delivered_at: null,
          delivered_by_name: null,
          rejected_at: null,
          rejected_by_name: null,
          items: [
            {
              id: 'oi-1',
              fnb_item_id: 'item-1',
              item_name: 'Bintang Pitcher',
              unit_price: 120000,
              quantity: 1,
              subtotal: 120000,
              stock_mode: 'tracked',
            },
          ],
        },
      ],
    },
    server_time: new Date(now).toISOString(),
    ...overrides,
  };
}

beforeEach(() => {
  window.localStorage.clear();
  vi.mocked(api.getRoomCatalog).mockResolvedValue({
    items: [],
    meta: { page: 1, per_page: 24, total: 0, has_more: false },
  });
});

afterEach(() => {
  swal.close();
  cleanup();
  vi.clearAllMocks();
  window.localStorage.clear();
});

describe('Tablet F&B ordering, Tagihan & Pesanan sidebar, and Tambah Waktu', () => {
  it('shows subtle reminder <= 15m, collapsed sidebar badge, bill breakdown, F&B order with out-of-stock guard, and extension request', async () => {
    vi.mocked(api.getRoomState).mockResolvedValue(makeActiveState());
    vi.mocked(api.getRoomFnbMenu).mockResolvedValue({
      can_order: true,
      cooldown_seconds: 5,
      items: [
        {
          id: 'item-1',
          category: 'drink',
          category_label: 'Minuman',
          group_type: 'drink',
          name: 'Bintang Pitcher',
          description: 'Dingin',
          price: 120000,
          stock_mode: 'tracked',
          stock_quantity: 3,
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
          description: 'Renyah',
          price: 35000,
          stock_mode: 'tracked',
          stock_quantity: 0,
          is_available: true,
          is_active: true,
          can_order: false,
          is_out_of_stock: true,
          image_url: '',
          sort_order: 2,
        },
      ],
    });
    vi.mocked(api.createRoomFnbOrder).mockResolvedValue({} as never);
    vi.mocked(api.createRoomExtensionRequest).mockResolvedValue({} as never);

    render(
      <ToastProvider>
        <RoomPage
          deviceSession={{
            token: 'device-token',
            deviceType: 'tablet',
            roomId: 'room-2',
            roomName: 'VIP 2',
            siteName: 'Void Karaoke',
          }}
          onUnpair={vi.fn()}
          onReauthRequired={vi.fn()}
        />
      </ToastProvider>,
    );

    // Subtle reminder banner appears because remaining_seconds === 600 (10 minutes <= 15 minutes)
    expect(await screen.findByTestId('extend-reminder-banner')).toBeTruthy();

    // Active order badge shows in sidebar (and stays intact when collapsed!)
    expect(screen.getByTestId('tablet-orders-badge').textContent).toBe('1');
    fireEvent.click(screen.getByRole('button', { name: 'Ciutkan sidebar' }));
    expect(screen.getByTestId('tablet-orders-badge').textContent).toBe('1');
    fireEvent.click(screen.getByRole('button', { name: 'Buka sidebar' }));

    // Open Menu F&B -> only fixed Semua / Makanan / Minuman tabs; out-of-stock shows Habis & disabled
    fireEvent.click(screen.getByRole('button', { name: 'Menu F&B' }));
    expect(await screen.findByText('Bintang Pitcher')).toBeTruthy();
    expect(screen.getByText('Kentang Goreng')).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: 'Makanan' }));
    expect(screen.getByText('Kentang Goreng')).toBeTruthy();
    expect(screen.queryByText('Bintang Pitcher')).toBeNull();

    fireEvent.click(screen.getByRole('tab', { name: 'Minuman' }));
    expect(screen.getByText('Bintang Pitcher')).toBeTruthy();
    expect(screen.queryByText('Kentang Goreng')).toBeNull();

    fireEvent.click(screen.getByRole('tab', { name: 'Semua' }));
    const disabledHabisBtn = screen.getByRole('button', { name: 'Habis' }) as HTMLButtonElement;
    expect(disabledHabisBtn.disabled).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Tambah' }));
    fireEvent.click(screen.getByRole('button', { name: 'Pesan Sekarang' }));
    await waitFor(() =>
      expect(api.createRoomFnbOrder).toHaveBeenCalledWith({
        items: [{ fnb_item_id: 'item-1', quantity: 1 }],
      }),
    );
    swal.close();

    // Open Tagihan & Pesanan -> verifies room rental + paid extension + F&B order + grand total
    fireEvent.click(screen.getByRole('button', { name: /Tagihan dan Pesanan/ }));
    expect(await screen.findByText('Rincian Sewa Ruangan')).toBeTruthy();
    expect(screen.getByText(/Durasi awal \(60 menit\)/)).toBeTruthy();
    expect(screen.getByText(/Perpanjangan \+30 menit/)).toBeTruthy();
    expect(screen.getByText('Diproses')).toBeTruthy();
    expect(screen.getByTestId('bill-grand-total').textContent).toContain('345.000');

    // Open Tambah Waktu modal -> verifies +30/+60/+90/+120 presets with estimated cost and submit
    const sidebar = document.querySelector('.kk-tablet-sidebar') as HTMLElement;
    fireEvent.click(within(sidebar).getByRole('button', { name: 'Tambah Waktu' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('radio', { name: /\+30 menit/ })).toBeTruthy();
    expect(within(dialog).getByRole('radio', { name: /\+60 menit/ })).toBeTruthy();
    expect(within(dialog).getByRole('radio', { name: /\+90 menit/ })).toBeTruthy();
    expect(within(dialog).getByRole('radio', { name: /\+120 menit/ })).toBeTruthy();

    fireEvent.click(within(dialog).getByRole('radio', { name: /\+60 menit/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Kirim Permintaan' }));
    await waitFor(() =>
      expect(api.createRoomExtensionRequest).toHaveBeenCalledWith({ duration_minutes: 60 }),
    );
  });
});
