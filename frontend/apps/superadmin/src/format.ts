import { formatDate } from '@karaoke/shared';
import type { LicenseDocument, LicenseStatus, Subscription } from '@karaoke/shared';

const jakartaDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Jakarta',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function toDateInput(date: Date): string {
  const parts = jakartaDate.formatToParts(date);
  const year = parts.find((part) => part.type === 'year')?.value ?? '';
  const month = parts.find((part) => part.type === 'month')?.value ?? '';
  const day = parts.find((part) => part.type === 'day')?.value ?? '';
  return year && month && day ? `${year}-${month}-${day}` : '';
}

/** Converts an ISO timestamp into a YYYY-MM-DD input value in Asia/Jakarta. */
export function isoToDateInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return toDateInput(date);
}

export function todayDateInput(daysFromNow = 0): string {
  return toDateInput(new Date(Date.now() + daysFromNow * 24 * 60 * 60 * 1000));
}

/** YYYY-MM-DD → start of day in WIB as ISO 8601. */
export function dateInputToStartIso(value: string): string {
  return `${value}T00:00:00+07:00`;
}

/** YYYY-MM-DD → end of day in WIB as ISO 8601. */
export function dateInputToEndIso(value: string): string {
  return `${value}T23:59:59+07:00`;
}

export function licenseSiteId(document: LicenseDocument): string {
  return document.site_id ?? document.payload.site_id;
}

export function licenseSiteLabel(document: LicenseDocument, sites: { id: string; name: string; site_code: string }[]): string {
  if (document.site_name) return document.site_name;
  const siteId = licenseSiteId(document);
  const site = sites.find((item) => item.id === siteId);
  if (site) return site.name;
  return document.site_code ?? document.payload.site_code ?? siteId;
}

export function downloadJson(filename: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

const USABLE_LICENSE_STATUSES: LicenseStatus[] = ['trial', 'active', 'grace_period'];

export function isLicenseActiveNow(document: LicenseDocument, nowMs: number = Date.now()): boolean {
  if (!USABLE_LICENSE_STATUSES.includes(document.status)) return false;
  const expires = new Date(document.expires_at).getTime();
  return Number.isNaN(expires) || expires > nowMs;
}

/** Subscription row that determines license validity: latest non-cancelled, else latest cancelled. */
export function referenceSubscription(siteId: string, subscriptions: Subscription[]): Subscription | null {
  const siteSubscriptions = subscriptions.filter((item) => item.site_id === siteId);
  if (siteSubscriptions.length === 0) return null;
  const eligible = siteSubscriptions.filter((item) => item.status !== 'cancelled');
  const candidates = eligible.length > 0 ? eligible : siteSubscriptions;
  return candidates.reduce((latest, item) =>
    new Date(item.ends_at).getTime() > new Date(latest.ends_at).getTime() ? item : latest,
  );
}

/** Subscription end date plus its grace days, as an ISO timestamp. */
export function subscriptionLicenseExpiry(subscription: Subscription): string | null {
  const ends = new Date(subscription.ends_at);
  if (Number.isNaN(ends.getTime())) return null;
  return new Date(ends.getTime() + subscription.grace_days * 86_400_000).toISOString();
}

export function licenseValiditySource(document: LicenseDocument, subscriptions: Subscription[]): string {
  const reference = referenceSubscription(licenseSiteId(document), subscriptions);
  if (!reference) return 'Tanpa langganan, TTL bergulir';
  if (reference.status === 'cancelled') {
    return `Langganan dibatalkan, berakhir ${formatDate(reference.ends_at)}`;
  }
  return `Langganan s.d. ${formatDate(reference.ends_at)} + ${reference.grace_days} hari`;
}

export function isLicenseExpiringSoon(
  document: LicenseDocument,
  nowMs: number = Date.now(),
  withinDays = 7,
): boolean {
  const expires = new Date(document.expires_at).getTime();
  if (Number.isNaN(expires) || expires <= nowMs) return false;
  if (document.status === 'grace_period') return true;
  if (!USABLE_LICENSE_STATUSES.includes(document.status)) return false;
  return expires - nowMs <= withinDays * 86_400_000;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const METADATA_SUMMARY_MAX_KEYS = 3;
const METADATA_SUMMARY_MAX_VALUE_LENGTH = 32;
const METADATA_UUID_PREFIX_LENGTH = 8;

function metadataValueToText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value === null) return 'null';
  if (value === undefined) return 'undefined';
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return String(value);
  }
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

export function formatMetadataDetailValue(value: unknown): string {
  const text = metadataValueToText(value);
  return text === '' ? '(kosong)' : text;
}

function summarizeMetadataValue(value: unknown): string {
  const text = metadataValueToText(value);
  if (text === '') return '—';
  if (UUID_PATTERN.test(text)) return `${text.slice(0, METADATA_UUID_PREFIX_LENGTH)}…`;
  if (text.length > METADATA_SUMMARY_MAX_VALUE_LENGTH) {
    return `${text.slice(0, METADATA_SUMMARY_MAX_VALUE_LENGTH - 1)}…`;
  }
  return text;
}

export function summarizeMetadata(metadata: Record<string, unknown> | null | undefined): string {
  if (!metadata || typeof metadata !== 'object') return '—';
  const entries = Object.entries(metadata).filter(
    ([, value]) => value !== null && value !== undefined,
  );
  if (entries.length === 0) return '—';
  const shown = entries
    .slice(0, METADATA_SUMMARY_MAX_KEYS)
    .map(([key, value]) => `${key}: ${summarizeMetadataValue(value)}`);
  const remaining = entries.length - shown.length;
  const summary = shown.join(', ');
  return remaining > 0 ? `${summary}, +${remaining} lainnya` : summary;
}

export function metadataDetailEntries(
  metadata: Record<string, unknown> | null | undefined,
): Array<{ key: string; value: string }> {
  if (!metadata || typeof metadata !== 'object') return [];
  return Object.entries(metadata).map(([key, value]) => ({
    key,
    value: formatMetadataDetailValue(value),
  }));
}
