import { TIMEZONE } from './constants';

const MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
] as const;

interface JakartaParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

const partsFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

export function parseDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function jakartaParts(date: Date): JakartaParts {
  const parts = partsFormatter.formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes): number => {
    const part = parts.find((item) => item.type === type);
    return part ? Number.parseInt(part.value, 10) : 0;
  };
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour: get('hour'),
    minute: get('minute'),
    second: get('second'),
  };
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

export function formatDate(value: string | null | undefined): string {
  const date = parseDate(value);
  if (!date) return '—';
  const parts = jakartaParts(date);
  return `${parts.day} ${MONTHS_SHORT[parts.month - 1] ?? '—'} ${parts.year}`;
}

export function formatTime(value: string | null | undefined, withSeconds = false): string {
  const date = parseDate(value);
  if (!date) return '—';
  const parts = jakartaParts(date);
  const base = `${pad(parts.hour)}:${pad(parts.minute)}`;
  return withSeconds ? `${base}:${pad(parts.second)}` : base;
}

export function formatDateTime(value: string | null | undefined): string {
  const date = parseDate(value);
  if (!date) return '—';
  return `${formatDate(value)} ${formatTime(value)}`;
}

/** YYYY-MM-DD in Asia/Jakarta, suitable for <input type="date"> and report queries. */
export function toDateInputValue(value: string | Date | null | undefined): string {
  const date = value instanceof Date ? value : parseDate(value ?? null);
  if (!date) return '';
  const parts = jakartaParts(date);
  return `${parts.year}-${pad(parts.month)}-${pad(parts.day)}`;
}

export function todayDateInputValue(now: Date = new Date()): string {
  return toDateInputValue(now);
}

export function dateInputToIsoStart(dateValue: string): string {
  return `${dateValue}T00:00:00+07:00`;
}

export function dateInputToIsoEnd(dateValue: string): string {
  return `${dateValue}T23:59:59+07:00`;
}

export function addDaysToDateInput(dateValue: string, days: number): string {
  const base = new Date(`${dateValue}T00:00:00+07:00`);
  if (Number.isNaN(base.getTime())) return dateValue;
  base.setUTCDate(base.getUTCDate() + days);
  return toDateInputValue(base);
}

export function isPast(value: string | null | undefined, now: Date = new Date()): boolean {
  const date = parseDate(value);
  if (!date) return false;
  return date.getTime() < now.getTime();
}

export function formatRelative(value: string | null | undefined, now: Date = new Date()): string {
  const date = parseDate(value);
  if (!date) return '—';
  const diffSeconds = Math.round((now.getTime() - date.getTime()) / 1000);
  if (Math.abs(diffSeconds) < 45) return 'baru saja';
  const diffMinutes = Math.round(diffSeconds / 60);
  if (Math.abs(diffMinutes) < 60) {
    return diffMinutes > 0 ? `${diffMinutes} menit lalu` : `${Math.abs(diffMinutes)} menit lagi`;
  }
  const diffHours = Math.round(diffMinutes / 60);
  if (Math.abs(diffHours) < 24) {
    return diffHours > 0 ? `${diffHours} jam lalu` : `${Math.abs(diffHours)} jam lagi`;
  }
  const diffDays = Math.round(diffHours / 24);
  return diffDays > 0 ? `${diffDays} hari lalu` : `${Math.abs(diffDays)} hari lagi`;
}

export function minutesBetween(start: string | null | undefined, end: string | Date | null | undefined): number {
  const startDate = parseDate(start ?? null);
  const endDate = end instanceof Date ? end : parseDate(end ?? null);
  if (!startDate || !endDate) return 0;
  return Math.max(0, Math.floor((endDate.getTime() - startDate.getTime()) / 60000));
}
