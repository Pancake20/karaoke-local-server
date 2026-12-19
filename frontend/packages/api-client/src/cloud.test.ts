import { describe, expect, it } from 'vitest';
import { CloudClient } from './cloud';
import { ApiError } from './errors';
import type { FetchLike } from './http';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

interface Captured {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

function captureFetch(responses: Array<{ status?: number; body: unknown }> = []): {
  fetchImpl: FetchLike;
  calls: Captured[];
} {
  const calls: Captured[] = [];
  const fetchImpl: FetchLike = async (url, init) => {
    const headers = (init?.headers ?? {}) as Record<string, string>;
    calls.push({
      url,
      method: init?.method ?? 'GET',
      headers,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    });
    const next = responses.shift() ?? { body: { ok: true } };
    return jsonResponse(next.body, next.status ?? 200);
  };
  return { fetchImpl, calls };
}

describe('CloudClient', () => {
  it('logs in against /api/cloud/login without a bearer token and stores the token', async () => {
    const { fetchImpl, calls } = captureFetch([
      {
        body: {
          token: '1|abc',
          user: { id: 'u1', name: 'Super', email: 'superadmin@karaoke.local', role: 'superadmin' },
        },
      },
    ]);
    const client = new CloudClient({ baseUrl: 'http://localhost:8081', fetchImpl });
    const result = await client.login('superadmin@karaoke.local', 'secret');
    expect(result.token).toBe('1|abc');
    expect(calls[0].url).toBe('http://localhost:8081/api/cloud/login');
    expect(calls[0].method).toBe('POST');
    expect(calls[0].headers.Authorization).toBeUndefined();
    expect(calls[0].body).toEqual({ email: 'superadmin@karaoke.local', password: 'secret' });

    client.setToken(result.token);
    const { fetchImpl: meFetch, calls: meCalls } = captureFetch([{ body: result.user }]);
    const authed = new CloudClient({ baseUrl: 'http://localhost:8081', fetchImpl: meFetch, token: '1|abc' });
    const user = await authed.me();
    expect(user.role).toBe('superadmin');
    expect(meCalls[0].url).toBe('http://localhost:8081/api/cloud/me');
    expect(meCalls[0].headers.Authorization).toBe('Bearer 1|abc');
  });

  it('covers tenant, plan, site and subscription CRUD paths and payloads', async () => {
    const { fetchImpl, calls } = captureFetch();
    const client = new CloudClient({ fetchImpl, token: 'tok' });

    await client.listTenants();
    await client.createTenant({ name: 'Harmoni', contact_email: 'a@b.id', status: 'active' });
    await client.updateTenant('t1', { name: 'Baru' });
    await client.deleteTenant('t1');

    await client.listPlans();
    await client.createPlan({ name: 'Pro', max_rooms: 6, price_monthly: 1500000, features: ['6 rooms'] });
    await client.updatePlan('p1', { price_monthly: 1700000 });
    await client.deletePlan('p1');

    await client.listSites();
    await client.createSite({
      tenant_id: 't1',
      plan_id: 'p1',
      name: 'Cabang Utama',
      site_code: 'karaoke-harmoni',
      max_rooms: 6,
      status: 'active',
    });
    await client.updateSite('s1', { name: 'Cabang 2' });
    await client.suspendSite('s1');
    await client.reactivateSite('s1');
    await client.rotateSiteToken('s1');
    await client.deleteSite('s1');

    await client.listSubscriptions();
    await client.createSubscription({
      site_id: 's1',
      plan_id: 'p1',
      starts_at: '2026-12-11T00:00:00+07:00',
      ends_at: '2027-01-11T00:00:00+07:00',
      grace_days: 7,
      status: 'active',
    });
    await client.updateSubscription('sub1', { status: 'past_due' });
    await client.deleteSubscription('sub1');

    expect(calls.map((call) => `${call.method} ${call.url}`)).toEqual([
      'GET /api/cloud/tenants',
      'POST /api/cloud/tenants',
      'PUT /api/cloud/tenants/t1',
      'DELETE /api/cloud/tenants/t1',
      'GET /api/cloud/plans',
      'POST /api/cloud/plans',
      'PUT /api/cloud/plans/p1',
      'DELETE /api/cloud/plans/p1',
      'GET /api/cloud/sites',
      'POST /api/cloud/sites',
      'PUT /api/cloud/sites/s1',
      'POST /api/cloud/sites/s1/suspend',
      'POST /api/cloud/sites/s1/reactivate',
      'POST /api/cloud/sites/s1/token',
      'DELETE /api/cloud/sites/s1',
      'GET /api/cloud/subscriptions',
      'POST /api/cloud/subscriptions',
      'PUT /api/cloud/subscriptions/sub1',
      'DELETE /api/cloud/subscriptions/sub1',
    ]);
    expect(calls[1].body).toEqual({ name: 'Harmoni', contact_email: 'a@b.id', status: 'active' });
    expect(calls[9].body).toMatchObject({ site_code: 'karaoke-harmoni', max_rooms: 6 });
    expect(calls[17].body).toEqual({ status: 'past_due' });
    for (const call of calls) {
      expect(call.headers.Authorization).toBe('Bearer tok');
    }
  });

  it('covers invoice, license, telemetry and audit log endpoints', async () => {
    const { fetchImpl, calls } = captureFetch([
      { body: { id: 'inv1', status: 'paid' } },
      { body: { id: 'lic1', status: 'active' } },
      { body: [] },
    ]);
    const client = new CloudClient({ fetchImpl, token: 'tok' });

    await client.listInvoices();
    await client.getInvoice('inv1');
    await client.createInvoice({ site_id: 's1', amount: 1500000, due_at: '2026-12-18T00:00:00+07:00', note: 'Des' });
    await client.markInvoicePaid('inv1');
    await client.voidInvoice('inv1');

    await client.listLicenses();
    await client.issueLicense('s1', { status: 'active', expires_at: '2027-01-11T00:00:00+07:00' });
    await client.ensureLicense('s1');
    await client.revokeLicense('lic1');

    await client.telemetry({ site_id: 's1', limit: 10 });
    await client.auditLogs({ site_id: 's1', action: 'site.suspended', limit: 25 });
    await client.overview();

    expect(calls.map((call) => `${call.method} ${call.url}`)).toEqual([
      'GET /api/cloud/invoices',
      'GET /api/cloud/invoices/inv1',
      'POST /api/cloud/invoices',
      'POST /api/cloud/invoices/inv1/mark-paid',
      'POST /api/cloud/invoices/inv1/void',
      'GET /api/cloud/licenses',
      'POST /api/cloud/sites/s1/license',
      'POST /api/cloud/sites/s1/license/ensure',
      'POST /api/cloud/licenses/lic1/revoke',
      'GET /api/cloud/telemetry?site_id=s1&limit=10',
      'GET /api/cloud/audit-logs?site_id=s1&action=site.suspended&limit=25',
      'GET /api/cloud/overview',
    ]);
    expect(calls[6].body).toEqual({ status: 'active', expires_at: '2027-01-11T00:00:00+07:00' });
  });

  it('surfaces the error envelope from cloud endpoints', async () => {
    const fetchImpl: FetchLike = async () =>
      jsonResponse(
        {
          success: false,
          code: 'license_suspended',
          message: 'Lisensi tidak mengizinkan operasi ini.',
          errors: {},
        },
        403,
      );
    const client = new CloudClient({ fetchImpl, token: 'tok' });
    const error = (await client.suspendSite('s1').catch((caught: unknown) => caught)) as ApiError;
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(403);
    expect(error.code).toBe('license_suspended');
    expect(error.message).toBe('Lisensi tidak mengizinkan operasi ini.');
  });
});
