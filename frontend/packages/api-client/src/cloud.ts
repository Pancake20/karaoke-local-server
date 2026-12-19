import { API_PREFIXES } from '@karaoke/shared';
import type {
  AuditLog,
  CloudUser,
  HealthResponse,
  Invoice,
  InvoiceInput,
  LicenseDocument,
  LicenseIssueInput,
  LoginResponse,
  Overview,
  Plan,
  PlanInput,
  Site,
  SiteInput,
  Subscription,
  SubscriptionInput,
  TelemetryLog,
  Tenant,
  TenantInput,
} from '@karaoke/shared';
import { HttpClient } from './http';
import type { FetchLike, HttpMethod, QueryValue } from './http';

export interface CloudClientOptions {
  baseUrl?: string;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
  token?: string | null;
}

interface RequestParams {
  method?: HttpMethod;
  body?: unknown;
  query?: Record<string, QueryValue>;
  token?: string | null;
}

export class CloudClient {
  private readonly http: HttpClient;
  private token: string | null;

  constructor(options: CloudClientOptions = {}) {
    this.http = new HttpClient({
      baseUrl: options.baseUrl ?? '',
      fetchImpl: options.fetchImpl,
      timeoutMs: options.timeoutMs,
    });
    this.token = options.token ?? null;
  }

  setToken(token: string | null): void {
    this.token = token;
  }

  getToken(): string | null {
    return this.token;
  }

  private request<T>(path: string, params: RequestParams = {}): Promise<T> {
    const token = params.token !== undefined ? params.token : this.token;
    return this.http.request<T>({
      method: params.method ?? 'GET',
      path: `${API_PREFIXES.cloud}${path}`,
      body: params.body,
      query: params.query,
      token,
    });
  }

  getHealth(): Promise<HealthResponse> {
    return this.request<HealthResponse>('/health', { token: null });
  }

  login(email: string, password: string): Promise<LoginResponse<CloudUser>> {
    return this.request<LoginResponse<CloudUser>>('/login', {
      method: 'POST',
      body: { email, password },
      token: null,
    });
  }

  logout(): Promise<{ message: string }> {
    return this.request<{ message: string }>('/logout', { method: 'POST' });
  }

  me(): Promise<CloudUser> {
    return this.request<CloudUser>('/me');
  }

  overview(): Promise<Overview> {
    return this.request<Overview>('/overview');
  }

  listTenants(): Promise<Tenant[]> {
    return this.request<Tenant[]>('/tenants');
  }

  getTenant(id: string): Promise<Tenant> {
    return this.request<Tenant>(`/tenants/${encodeURIComponent(id)}`);
  }

  createTenant(input: TenantInput): Promise<Tenant> {
    return this.request<Tenant>('/tenants', { method: 'POST', body: input });
  }

  updateTenant(id: string, input: Partial<TenantInput>): Promise<Tenant> {
    return this.request<Tenant>(`/tenants/${encodeURIComponent(id)}`, { method: 'PUT', body: input });
  }

  deleteTenant(id: string): Promise<void> {
    return this.request<void>(`/tenants/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  listPlans(): Promise<Plan[]> {
    return this.request<Plan[]>('/plans');
  }

  getPlan(id: string): Promise<Plan> {
    return this.request<Plan>(`/plans/${encodeURIComponent(id)}`);
  }

  createPlan(input: PlanInput): Promise<Plan> {
    return this.request<Plan>('/plans', { method: 'POST', body: input });
  }

  updatePlan(id: string, input: Partial<PlanInput>): Promise<Plan> {
    return this.request<Plan>(`/plans/${encodeURIComponent(id)}`, { method: 'PUT', body: input });
  }

  deletePlan(id: string): Promise<void> {
    return this.request<void>(`/plans/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  listSites(): Promise<Site[]> {
    return this.request<Site[]>('/sites');
  }

  getSite(id: string): Promise<Site> {
    return this.request<Site>(`/sites/${encodeURIComponent(id)}`);
  }

  createSite(input: SiteInput): Promise<Site> {
    return this.request<Site>('/sites', { method: 'POST', body: input });
  }

  updateSite(id: string, input: Partial<SiteInput>): Promise<Site> {
    return this.request<Site>(`/sites/${encodeURIComponent(id)}`, { method: 'PUT', body: input });
  }

  deleteSite(id: string): Promise<void> {
    return this.request<void>(`/sites/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  suspendSite(id: string): Promise<Site> {
    return this.request<Site>(`/sites/${encodeURIComponent(id)}/suspend`, { method: 'POST' });
  }

  reactivateSite(id: string): Promise<Site> {
    return this.request<Site>(`/sites/${encodeURIComponent(id)}/reactivate`, { method: 'POST' });
  }

  rotateSiteToken(id: string): Promise<Site> {
    return this.request<Site>(`/sites/${encodeURIComponent(id)}/token`, { method: 'POST' });
  }

  listSubscriptions(): Promise<Subscription[]> {
    return this.request<Subscription[]>('/subscriptions');
  }

  getSubscription(id: string): Promise<Subscription> {
    return this.request<Subscription>(`/subscriptions/${encodeURIComponent(id)}`);
  }

  createSubscription(input: SubscriptionInput): Promise<Subscription> {
    return this.request<Subscription>('/subscriptions', { method: 'POST', body: input });
  }

  updateSubscription(id: string, input: Partial<SubscriptionInput>): Promise<Subscription> {
    return this.request<Subscription>(`/subscriptions/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: input,
    });
  }

  deleteSubscription(id: string): Promise<void> {
    return this.request<void>(`/subscriptions/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  listInvoices(): Promise<Invoice[]> {
    return this.request<Invoice[]>('/invoices');
  }

  getInvoice(id: string): Promise<Invoice> {
    return this.request<Invoice>(`/invoices/${encodeURIComponent(id)}`);
  }

  createInvoice(input: InvoiceInput): Promise<Invoice> {
    return this.request<Invoice>('/invoices', { method: 'POST', body: input });
  }

  markInvoicePaid(id: string): Promise<Invoice> {
    return this.request<Invoice>(`/invoices/${encodeURIComponent(id)}/mark-paid`, { method: 'POST' });
  }

  voidInvoice(id: string): Promise<Invoice> {
    return this.request<Invoice>(`/invoices/${encodeURIComponent(id)}/void`, { method: 'POST' });
  }

  listLicenses(): Promise<LicenseDocument[]> {
    return this.request<LicenseDocument[]>('/licenses');
  }

  issueLicense(siteId: string, input: LicenseIssueInput = {}): Promise<LicenseDocument> {
    return this.request<LicenseDocument>(`/sites/${encodeURIComponent(siteId)}/license`, {
      method: 'POST',
      body: input,
    });
  }

  ensureLicense(siteId: string): Promise<LicenseDocument> {
    return this.request<LicenseDocument>(`/sites/${encodeURIComponent(siteId)}/license/ensure`, {
      method: 'POST',
    });
  }

  revokeLicense(licenseId: string): Promise<LicenseDocument> {
    return this.request<LicenseDocument>(`/licenses/${encodeURIComponent(licenseId)}/revoke`, {
      method: 'POST',
    });
  }

  telemetry(params: { site_id?: string; limit?: number } = {}): Promise<TelemetryLog[]> {
    return this.request<TelemetryLog[]>('/telemetry', {
      query: { site_id: params.site_id, limit: params.limit },
    });
  }

  auditLogs(params: { site_id?: string; action?: string; limit?: number } = {}): Promise<AuditLog[]> {
    return this.request<AuditLog[]>('/audit-logs', {
      query: { site_id: params.site_id, action: params.action, limit: params.limit },
    });
  }
}

export function createCloudClient(options: CloudClientOptions = {}): CloudClient {
  return new CloudClient(options);
}
