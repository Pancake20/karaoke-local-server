// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { CashierShiftSummary, LocalUser } from '@karaoke/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { ShiftsPage } from './ShiftsPage';

const confirmActionMock = vi.fn().mockResolvedValue(true);
const alertSuccessMock = vi.fn().mockResolvedValue(undefined);
const alertErrorMock = vi.fn().mockResolvedValue(undefined);

vi.mock('../api', () => ({
  api: {
    listShifts: vi.fn(),
    listUsers: vi.fn(),
    getShift: vi.fn(),
    openShift: vi.fn(),
    closeShift: vi.fn(),
  },
}));

vi.mock('@karaoke/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@karaoke/ui')>();
  return {
    ...actual,
    confirmAction: (...args: unknown[]) => confirmActionMock(...args),
    alertSuccess: (...args: unknown[]) => alertSuccessMock(...args),
    alertError: (...args: unknown[]) => alertErrorMock(...args),
  };
});

function makeShift(overrides: Partial<CashierShiftSummary> = {}): CashierShiftSummary {
  return {
    id: 'shift-1',
    user_id: 'cashier-1',
    label: 'Shift Pagi',
    status: 'open',
    opening_note: null,
    closing_note: null,
    opened_at: '2026-12-30T09:00:00+07:00',
    closed_at: null,
    cashier: { id: 'cashier-1', name: 'Kasir A', email: 'kasir-a@example.test', role: 'cashier' },
    opened_by: { id: 'owner-1', name: 'Owner', email: 'owner@example.test', role: 'owner' },
    closed_by: null,
    cash_drawer: {
      opening_cash: 100000,
      cash_sales_total: 150000,
      expected_cash: 250000,
      actual_cash: null,
      cash_difference: null,
      has_discrepancy: false,
    },
    non_cash: {
      qris_static: 50000,
      transfer: 25000,
      edc: 0,
      total: 75000,
    },
    transaction_count: 3,
    total_sales: 225000,
    ...overrides,
  };
}

const cashierUsers: LocalUser[] = [
  {
    id: 'cashier-1',
    name: 'Kasir A',
    email: 'kasir-a@example.test',
    role: 'cashier',
    is_active: true,
    created_at: '2026-12-01T10:00:00+07:00',
  },
  {
    id: 'cashier-2',
    name: 'Kasir B',
    email: 'kasir-b@example.test',
    role: 'cashier',
    is_active: true,
    created_at: '2026-12-01T10:00:00+07:00',
  },
];

beforeEach(() => {
  confirmActionMock.mockResolvedValue(true);
  vi.mocked(api.listUsers).mockResolvedValue(cashierUsers);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('ShiftsPage', () => {
  it('denies access for cashier role', () => {
    const onNavigate = vi.fn();
    render(<ShiftsPage role="cashier" onNavigate={onNavigate} />);
    expect(screen.getByText('Akses ditolak')).toBeTruthy();
    expect(api.listShifts).not.toHaveBeenCalled();
  });

  it('displays concurrent open shifts and closed shift reconciliation history', async () => {
    const openA = makeShift({
      id: 's-1',
      label: 'Shift Pagi',
      user_id: 'cashier-1',
      cashier: { id: 'cashier-1', name: 'Kasir A', email: 'kasir-a@example.test', role: 'cashier' },
    });
    const openB = makeShift({
      id: 's-2',
      label: 'Shift Paralel',
      user_id: 'cashier-2',
      cashier: { id: 'cashier-2', name: 'Kasir B', email: 'kasir-b@example.test', role: 'cashier' },
    });
    const closedDiff = makeShift({
      id: 's-3',
      label: 'Shift Kemarin',
      status: 'closed',
      closed_at: '2026-12-29T22:00:00+07:00',
      cashier: { id: 'cashier-3', name: 'Kasir C', email: 'kasir-c@example.test', role: 'cashier' },
      cash_drawer: {
        opening_cash: 100000,
        cash_sales_total: 100000,
        expected_cash: 200000,
        actual_cash: 195000,
        cash_difference: -5000,
        has_discrepancy: true,
      },
      closing_note: 'Kurang 5rb',
    });

    vi.mocked(api.listShifts).mockResolvedValue([openA, openB, closedDiff]);

    render(<ShiftsPage role="owner" onNavigate={vi.fn()} />);

    expect(await screen.findByText('Shift Aktif (2)')).toBeTruthy();
    expect(screen.getByText('Kasir A')).toBeTruthy();
    expect(screen.getByText('Kasir B')).toBeTruthy();
    expect(screen.queryByText('Shift Pagi')).toBeNull();
    expect(screen.queryByText('Shift Paralel')).toBeNull();
    expect(screen.getByText('Riwayat Shift Selesai (1)')).toBeTruthy();
    expect(screen.getByText('Kasir C')).toBeTruthy();
    expect(screen.queryByText('Shift Kemarin')).toBeNull();
    expect(screen.getAllByText('Selisih').some((el) => el.classList.contains('kk-badge-danger'))).toBe(true);
  });

  it('opens a new shift for an available cashier', async () => {
    vi.mocked(api.listShifts).mockResolvedValue([]);
    vi.mocked(api.openShift).mockResolvedValue(makeShift());

    render(<ShiftsPage role="owner" onNavigate={vi.fn()} />);
    const openButtons = await screen.findAllByRole('button', { name: 'Buka Shift' });
    fireEvent.click(openButtons[0]!);

    expect(screen.queryByLabelText(/Label Shift/i)).toBeNull();
    fireEvent.change(await screen.findByLabelText(/Modal Awal Laci/i), { target: { value: '200000' } });
    const submitButtons = screen.getAllByRole('button', { name: 'Buka Shift' });
    fireEvent.click(submitButtons[submitButtons.length - 1]!);

    await waitFor(() =>
      expect(api.openShift).toHaveBeenCalledWith({
        user_id: 'cashier-1',
        opening_cash: 200000,
        opening_note: undefined,
      }),
    );
    expect(alertSuccessMock).toHaveBeenCalled();
  });

  it('enforces closing note on discrepancy and confirms via SweetAlert2', async () => {
    const active = makeShift({ id: 's-1', label: 'Shift Pagi' });
    vi.mocked(api.listShifts).mockResolvedValue([active]);
    vi.mocked(api.getShift).mockResolvedValue(active);
    vi.mocked(api.closeShift).mockResolvedValue({
      ...active,
      status: 'closed',
      cash_drawer: { ...active.cash_drawer, actual_cash: 240000, cash_difference: -10000, has_discrepancy: true },
      closing_note: 'Salah kembalian',
    });

    render(<ShiftsPage role="owner" onNavigate={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Closing / Tutup Shift' }));

    const actualInput = await screen.findByLabelText(/Uang Fisik Aktual di Laci/i);
    fireEvent.change(actualInput, { target: { value: '240000' } });

    expect(await screen.findByText('Terdapat selisih uang fisik')).toBeTruthy();

    fireEvent.change(screen.getByLabelText(/Catatan Closing/i), { target: { value: 'Salah kembalian' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sahkan Closing' }));

    await waitFor(() => expect(confirmActionMock).toHaveBeenCalled());
    await waitFor(() =>
      expect(api.closeShift).toHaveBeenCalledWith('s-1', {
        actual_cash: 240000,
        closing_note: 'Salah kembalian',
      }),
    );
    expect(alertSuccessMock).toHaveBeenCalled();
  });
});
