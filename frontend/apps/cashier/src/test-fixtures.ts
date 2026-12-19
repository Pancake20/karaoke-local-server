import type { Dashboard, KaraokeSession, LocalUser, RoomSummary } from '@karaoke/shared';

const now = Date.now();

export const ownerUser: LocalUser = {
  id: 'u-owner',
  name: 'Owner Site',
  email: 'owner@example.com',
  role: 'owner',
  is_active: true,
  created_at: new Date(now).toISOString(),
};

export const cashierUser: LocalUser = {
  ...ownerUser,
  id: 'u-cashier',
  name: 'Kasir Ani',
  email: 'kasir@example.com',
  role: 'cashier',
};

export const activeSession: KaraokeSession = {
  id: 'sess-1',
  room_id: 'room-2',
  room_name: 'Ruang 2',
  cashier_id: 'u-cashier',
  cashier_name: 'Kasir Ani',
  started_at: new Date(now - 30 * 60000).toISOString(),
  scheduled_end_at: new Date(now + 30 * 60000).toISOString(),
  actual_end_at: null,
  status: 'active',
  duration_minutes: 60,
  rate_per_hour: 100000,
  total_amount: 100000,
  is_prepaid: false,
};

export const availableRoom: RoomSummary = {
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
  session: null,
  remaining_seconds: 0,
  queue_count: 0,
};

export const busyRoom: RoomSummary = {
  ...availableRoom,
  id: 'room-2',
  name: 'Ruang 2',
  status: 'occupied',
  is_tablet_locked: true,
  current_session_id: 'sess-1',
  session: activeSession,
  remaining_seconds: 1800,
  queue_count: 2,
};

export function dashboardFixture(overrides: Partial<Dashboard> = {}): Dashboard {
  return {
    site: { name: 'Karaoke Harmoni', site_code: 'JKT-01' },
    rooms: [availableRoom, busyRoom],
    license: {
      site_code: 'JKT-01',
      site_name: 'Karaoke Harmoni',
      status: 'active',
      max_rooms: 10,
      issued_at: new Date(now - 30 * 86400000).toISOString(),
      expires_at: new Date(now + 60 * 86400000).toISOString(),
      offline_grace_days: 7,
      offline_days_count: 2,
      last_verified_online_at: new Date(now - 600000).toISOString(),
      can_start_session: true,
      can_extend_session: true,
    },
    stats: {
      active_sessions: 1,
      available_rooms: 3,
      occupied_rooms: 1,
      maintenance_rooms: 1,
      today_revenue: 450000,
      today_sessions: 6,
      today_transactions: 4,
    },
    server_time: new Date(now).toISOString(),
    ...overrides,
  };
}
