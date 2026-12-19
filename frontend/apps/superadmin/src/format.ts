import type { LicenseDocument } from '@karaoke/shared';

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

export function isLicenseActiveNow(document: LicenseDocument, nowMs: number = Date.now()): boolean {
  if (document.status !== 'active') return false;
  const expires = new Date(document.expires_at).getTime();
  return Number.isNaN(expires) || expires > nowMs;
}

export function summarizeMetadata(metadata: Record<string, unknown>): string {
  const entries = Object.entries(metadata);
  if (entries.length === 0) return '—';
  const text = entries
    .map(([key, value]) => `${key}: ${typeof value === 'string' ? value : JSON.stringify(value)}`)
    .join(', ');
  return text.length > 80 ? `${text.slice(0, 77)}…` : text;
}
