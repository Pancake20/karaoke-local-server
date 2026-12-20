// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import type { Plan, Site, Subscription } from '@karaoke/shared';
import { ToastProvider } from '@karaoke/ui';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { SubscriptionsPage } from './SubscriptionsPage';

vi.mock('../api', () => ({
  api: {
    listSubscriptions: vi.fn(),
    listSites: vi.fn(),
    listPlans: vi.fn(),
    deleteSubscription: vi.fn(),
  },
}));

const TENANT_ID = '00000000-0000-4000-8000-000000000001';
const SITE_ID = '00000000-0000-4000-8000-000000000010';
const PLAN_ID = '00000000-0000-4000-8000-000000000020';
const FALLBACK_SITE_ID = '00000000-0000-4000-8000-000000000011';
const FALLBACK_PLAN_ID = '00000000-0000-4000-8000-000000000021';

const sites: Site[] = [
  {
    id: SITE_ID,
    tenant_id: TENANT_ID,
    tenant_name: 'Karaoke Harmoni',
    name: 'Karaoke Harmoni — Cabang Utama',
    site_code: 'harmoni-utama',
    max_rooms: 6,
    status: 'active',
    plan_id: PLAN_ID,
    plan_name: 'Pro',
    last_heartbeat_at: null,
    devices_online: 0,
    active_rooms: 0,
    created_at: '2026-12-01T00:00:00.000Z',
  },
];

const plans: Plan[] = [
  {
    id: PLAN_ID,
    name: 'Pro',
    max_rooms: 6,
    price_monthly: 1500000,
    features: ['6 rooms'],
  },
];

const subscriptions: Subscription[] = [
  {
    id: '00000000-0000-4000-8000-000000000030',
    site_id: SITE_ID,
    site_name: 'Karaoke Harmoni — Cabang Utama',
    plan_id: PLAN_ID,
    plan_name: 'Pro',
    starts_at: '2026-12-01T00:00:00+07:00',
    ends_at: '2027-01-01T00:00:00+07:00',
    grace_days: 7,
    status: 'active',
  },
  {
    id: '00000000-0000-4000-8000-000000000031',
    site_id: FALLBACK_SITE_ID,
    plan_id: FALLBACK_PLAN_ID,
    starts_at: '2026-12-02T00:00:00+07:00',
    ends_at: '2027-01-02T00:00:00+07:00',
    grace_days: 3,
    status: 'past_due',
  },
];

beforeEach(() => {
  vi.mocked(api.listSubscriptions).mockResolvedValue(subscriptions);
  vi.mocked(api.listSites).mockResolvedValue(sites);
  vi.mocked(api.listPlans).mockResolvedValue(plans);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('superadmin SubscriptionsPage', () => {
  it('shows site_name and plan_name when present and falls back to ids when missing', async () => {
    render(
      <ToastProvider>
        <SubscriptionsPage />
      </ToastProvider>,
    );

    expect(await screen.findByText('Karaoke Harmoni — Cabang Utama')).toBeTruthy();
    expect(screen.getByText('Pro')).toBeTruthy();
    expect(screen.queryByText(SITE_ID)).toBeNull();
    expect(screen.queryByText(PLAN_ID)).toBeNull();

    expect(screen.getByText(FALLBACK_SITE_ID)).toBeTruthy();
    expect(screen.getByText(FALLBACK_PLAN_ID)).toBeTruthy();
  });
});
