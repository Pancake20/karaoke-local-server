// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { RealtimeClient, RealtimeOptions } from '@karaoke/api-client';
import type { FnbOrder, SessionExtensionRequest } from '@karaoke/shared';
import { ToastProvider, swal } from '@karaoke/ui';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { CashierNotificationCenter } from './CashierNotificationCenter';

vi.mock('../api', () => ({
  api: {
    getToken: vi.fn(() => 'portal-token'),
    getNotificationsSummary: vi.fn(),
    processFnbOrder: vi.fn(),
    deliverFnbOrder: vi.fn(),
    rejectFnbOrder: vi.fn(),
    approveExtensionRequest: vi.fn(),
    rejectExtensionRequest: vi.fn(),
  },
  env: {
    localWsUrl: 'ws://localhost:8083',
    reverbAppKey: 'app-key',
    localApiUrl: 'http://localhost:8080',
  },
}));

const realtimeMock = vi.hoisted(() => ({
  options: null as RealtimeOptions | null,
}));

vi.mock('@karaoke/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@karaoke/api-client')>();
  return {
    ...actual,
    createRealtime: vi.fn((options: RealtimeOptions): RealtimeClient => {
      realtimeMock.options = options;
      return {
        start: () => options.onStatus?.('connected'),
        stop: vi.fn(),
        getStatus: () => 'connected',
      };
    }),
  };
});

function sampleOrder(overrides: Partial<FnbOrder> = {}): FnbOrder {
  return {
    id: 'ord-1',
    room_id: 'room-1',
    room_name: 'VIP 1',
    session_id: 'sess-1',
    device_id: 'dev-1',
    status: 'pending',
    subtotal_amount: 120000,
    is_settled: false,
    note: 'Es batu dipisah',
    rejection_reason: null,
    ordered_at: '2026-12-30T12:00:00+07:00',
    processed_at: null,
    processed_by_name: null,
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
    ...overrides,
  };
}

function sampleExtReq(overrides: Partial<SessionExtensionRequest> = {}): SessionExtensionRequest {
  return {
    id: 'ext-1',
    room_id: 'room-2',
    room_name: 'VIP 2',
    session_id: 'sess-2',
    device_id: 'dev-2',
    duration_minutes: 60,
    estimated_amount: 150000,
    status: 'pending',
    note: 'Lanjut 1 jam',
    rejection_reason: null,
    requested_at: '2026-12-30T12:05:00+07:00',
    resolved_at: null,
    resolved_by_name: null,
    ...overrides,
  };
}

beforeEach(() => {
  window.localStorage.clear();
  realtimeMock.options = null;
  vi.mocked(api.getNotificationsSummary).mockResolvedValue({
    fnb_orders: [sampleOrder()],
    extension_requests: [sampleExtReq()],
    server_time: '2026-12-30T12:06:00+07:00',
  });
});

afterEach(() => {
  swal.close();
  cleanup();
  vi.clearAllMocks();
  window.localStorage.clear();
});

describe('CashierNotificationCenter', () => {
  it('renders as an accessible dropdown that closes on Escape and outside click', async () => {
    render(
      <ToastProvider>
        <div>
          <button type="button">Outside Area</button>
          <CashierNotificationCenter role="cashier" />
        </div>
      </ToastProvider>,
    );

    expect(await screen.findByTestId('notif-badge')).toBeTruthy();

    const toggle = screen.getByRole('button', { name: /Pusat Notifikasi/ });
    expect(toggle.getAttribute('aria-haspopup')).toBe('true');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByTestId('notif-dropdown')).toBeNull();

    // Open dropdown anchored under bell button
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByTestId('notif-dropdown')).toBeTruthy();

    // Close on Escape
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('notif-dropdown')).toBeNull();
    expect(toggle.getAttribute('aria-expanded')).toBe('false');

    // Reopen and close on outside click
    fireEvent.click(toggle);
    expect(screen.getByTestId('notif-dropdown')).toBeTruthy();
    fireEvent.mouseDown(screen.getByRole('button', { name: 'Outside Area' }));
    expect(screen.queryByTestId('notif-dropdown')).toBeNull();
  });

  it('distinguishes F&B orders vs extension requests, toggles sound, resyncs on reconnect, and runs actions with SweetAlert2', async () => {
    render(
      <ToastProvider>
        <CashierNotificationCenter role="cashier" />
      </ToastProvider>,
    );

    expect(await screen.findByTestId('notif-badge')).toBeTruthy();
    expect(screen.getByTestId('notif-badge').textContent).toBe('2');

    // Verify topbar controls are icon-only (no visible text labels)
    expect(screen.queryByText('Suara Aktif')).toBeNull();
    expect(screen.queryByText('Suara Bisu')).toBeNull();
    expect(screen.queryByText(/Pengingat:/)).toBeNull();
    expect(screen.queryByText('Notifikasi')).toBeNull();

    // Toggle sound active <-> muted
    const soundBtn = screen.getByRole('button', { name: 'Suara Aktif' });
    expect(soundBtn.getAttribute('aria-pressed')).toBe('true');
    const reminderBtn = screen.getByRole('button', { name: /Pengingat:/ });
    expect(reminderBtn.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(soundBtn);
    expect(screen.getByRole('button', { name: 'Suara Bisu' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Pengingat: Mati' })).toBeTruthy();
    expect(window.localStorage.getItem('kk.cashier.sound.enabled')).toBe('0');

    // Open notification dropdown from banner CTA
    fireEvent.click(screen.getByRole('button', { name: 'Tindak Lanjuti' }));
    expect(screen.getByTestId('notif-dropdown')).toBeTruthy();
    expect(screen.getByText('Pesanan F&B')).toBeTruthy();
    expect(screen.getByText('Request Tambah Waktu')).toBeTruthy();
    expect(screen.getByText('VIP 1')).toBeTruthy();
    expect(screen.getByText('VIP 2')).toBeTruthy();
    expect(screen.getByText(/1x Bintang Pitcher/)).toBeTruthy();

    // Process F&B order
    vi.mocked(api.processFnbOrder).mockResolvedValue(sampleOrder({ status: 'processing' }));
    fireEvent.click(screen.getByRole('button', { name: 'Proses' }));
    await waitFor(() => expect(api.processFnbOrder).toHaveBeenCalledWith('ord-1'));
    swal.close();

    // Reject F&B order via SweetAlert2 promptInput
    vi.mocked(api.rejectFnbOrder).mockResolvedValue(sampleOrder({ status: 'rejected' }));
    const rejectButtons = screen.getAllByRole('button', { name: 'Tolak' });
    fireEvent.click(rejectButtons[1]!);
    const reasonInput = document.querySelector<HTMLInputElement>('.kk-swal-input');
    expect(reasonInput).not.toBeNull();
    reasonInput!.value = 'Stok pitcher habis';
    swal.clickConfirm();
    await waitFor(() => expect(api.rejectFnbOrder).toHaveBeenCalledWith('ord-1', 'Stok pitcher habis'));
    swal.close();

    // Approve extension request
    vi.mocked(api.approveExtensionRequest).mockResolvedValue({
      request: sampleExtReq({ status: 'approved' }),
      session: {} as never,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Setujui' }));
    await waitFor(() => expect(api.approveExtensionRequest).toHaveBeenCalledWith('ext-1'));
    swal.close();

    // WebSocket reconnect triggers resync fetch
    const callsBefore = vi.mocked(api.getNotificationsSummary).mock.calls.length;
    act(() => {
      realtimeMock.options?.onStatus?.('polling');
      realtimeMock.options?.onStatus?.('connected');
    });
    await waitFor(() =>
      expect(vi.mocked(api.getNotificationsSummary).mock.calls.length).toBeGreaterThan(callsBefore),
    );
  });
});
