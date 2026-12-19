// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { DeviceRow, Room } from '@karaoke/shared';
import { ToastProvider } from '@karaoke/ui';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { DevicesPage } from './DevicesPage';

vi.mock('../api', () => ({
  api: {
    listDevices: vi.fn(),
    listRooms: vi.fn(),
    revokeDevice: vi.fn(),
  },
}));

const room: Room = {
  id: 'room-1',
  name: 'Ruang 1',
  room_type_id: 'type-1',
  room_type_name: 'Reguler',
  hourly_rate: 100000,
  status: 'available',
  is_tablet_locked: false,
  device_online: true,
  tablet_online: true,
  current_session_id: null,
};

const device: DeviceRow = {
  room_id: 'room-1',
  room_name: 'Ruang 1',
  room_client_online: true,
  tablet_online: true,
  room_client_last_seen_at: new Date().toISOString(),
  tablet_last_seen_at: new Date().toISOString(),
};

function renderPage(role: 'owner' | 'cashier') {
  return render(
    <ToastProvider>
      <DevicesPage role={role} />
    </ToastProvider>,
  );
}

beforeEach(() => {
  vi.mocked(api.listDevices).mockResolvedValue([device]);
  vi.mocked(api.listRooms).mockResolvedValue([room]);
  vi.mocked(api.revokeDevice).mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('cashier DevicesPage revoke', () => {
  it('lets an owner revoke the tablet after confirming', async () => {
    renderPage('owner');

    const revokeTablet = await screen.findByRole('button', { name: 'Cabut Tablet' });
    expect(screen.getByRole('button', { name: 'Cabut Room Client' })).toBeTruthy();

    fireEvent.click(revokeTablet);
    expect(screen.getByText('Cabut perangkat?')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Cabut Perangkat' }));

    await waitFor(() => expect(api.revokeDevice).toHaveBeenCalledWith('room-1', 'tablet'));
  });

  it('does not show revoke actions to a cashier without devices.manage', async () => {
    renderPage('cashier');

    expect(await screen.findByRole('button', { name: 'Kode Pairing' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Cabut Tablet' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cabut Room Client' })).toBeNull();
  });
});
