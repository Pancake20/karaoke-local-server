import {
  PAIRING_CODE_LENGTH,
  PAYMENT_METHODS,
  SESSION_BILLING_STEP_MINUTES,
  SESSION_EXTEND_MAX_MINUTES,
  SESSION_EXTEND_MIN_MINUTES,
  SESSION_EXTEND_OWNER_MIN_MINUTES,
  SESSION_EXTEND_STEP_MINUTES,
  SESSION_MAX_DURATION_MINUTES,
  SESSION_MIN_DURATION_MINUTES,
  YOUTUBE_QUERY_MAX_LENGTH,
} from './constants';
import type { LocalRole, PaymentMethod, RoomStatus, SessionExtendMode, TenantStatus } from './types';
import { isValidYouTubeVideoId, parseYouTubeUrl } from './youtube';

export type FormErrors = Record<string, string>;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const SITE_CODE_PATTERN = /^[a-z0-9][a-z0-9_-]*$/;

export function isValidEmail(value: string): boolean {
  return EMAIL_PATTERN.test(value.trim());
}

export function isValidSiteCode(value: string): boolean {
  const code = value.trim();
  return code.length >= 3 && code.length <= 64 && SITE_CODE_PATTERN.test(code);
}

export function isValidPairingCode(value: string): boolean {
  return new RegExp(`^\\d{${PAIRING_CODE_LENGTH}}$`).test(value.trim());
}

function required(value: string | null | undefined, message = 'Wajib diisi.'): string | null {
  return value && value.trim().length > 0 ? null : message;
}

function isPositiveNumber(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}

function isIntegerInRange(value: number, min: number, max: number): boolean {
  return Number.isInteger(value) && value >= min && value <= max;
}

export function validateLogin(values: { email: string; password: string }): FormErrors {
  const errors: FormErrors = {};
  if (!values.email.trim()) errors.email = 'Email wajib diisi.';
  else if (!isValidEmail(values.email)) errors.email = 'Format email tidak valid.';
  if (!values.password) errors.password = 'Kata sandi wajib diisi.';
  return errors;
}

export function validateTenantForm(values: {
  name: string;
  contact_email: string;
  status: TenantStatus;
}): FormErrors {
  const errors: FormErrors = {};
  const nameError = required(values.name, 'Nama tenant wajib diisi.');
  if (nameError) errors.name = nameError;
  if (!values.contact_email.trim()) errors.contact_email = 'Email kontak wajib diisi.';
  else if (!isValidEmail(values.contact_email)) errors.contact_email = 'Format email tidak valid.';
  return errors;
}

export function validatePlanForm(values: {
  name: string;
  max_rooms: number;
  price_monthly: number;
  features: string[];
}): FormErrors {
  const errors: FormErrors = {};
  const nameError = required(values.name, 'Nama paket wajib diisi.');
  if (nameError) errors.name = nameError;
  if (!isIntegerInRange(values.max_rooms, 1, 500)) {
    errors.max_rooms = 'Batas ruangan harus bilangan bulat 1–500.';
  }
  if (!Number.isFinite(values.price_monthly) || values.price_monthly < 0) {
    errors.price_monthly = 'Harga bulanan tidak boleh negatif.';
  }
  return errors;
}

export function validateSiteForm(values: {
  tenant_id: string;
  plan_id: string;
  name: string;
  site_code: string;
  max_rooms: number;
}): FormErrors {
  const errors: FormErrors = {};
  if (!values.tenant_id) errors.tenant_id = 'Pilih tenant.';
  if (!values.plan_id) errors.plan_id = 'Pilih paket langganan.';
  const nameError = required(values.name, 'Nama site wajib diisi.');
  if (nameError) errors.name = nameError;
  if (!values.site_code.trim()) errors.site_code = 'Kode site wajib diisi.';
  else if (!isValidSiteCode(values.site_code)) {
    errors.site_code = 'Kode site 3–64 karakter, huruf kecil/angka/underscore/strip, diawali huruf/angka.';
  }
  if (!isIntegerInRange(values.max_rooms, 1, 500)) {
    errors.max_rooms = 'Batas ruangan harus bilangan bulat 1–500.';
  }
  return errors;
}

export function validateSubscriptionForm(values: {
  site_id: string;
  plan_id: string;
  starts_at: string;
  ends_at: string;
  grace_days: number;
}): FormErrors {
  const errors: FormErrors = {};
  if (!values.site_id) errors.site_id = 'Pilih site.';
  if (!values.plan_id) errors.plan_id = 'Pilih paket.';
  if (!values.starts_at) errors.starts_at = 'Tanggal mulai wajib diisi.';
  if (!values.ends_at) errors.ends_at = 'Tanggal akhir wajib diisi.';
  if (values.starts_at && values.ends_at && new Date(values.ends_at) <= new Date(values.starts_at)) {
    errors.ends_at = 'Tanggal akhir harus setelah tanggal mulai.';
  }
  if (!Number.isInteger(values.grace_days) || values.grace_days < 0 || values.grace_days > 60) {
    errors.grace_days = 'Masa tenggang 0–60 hari.';
  }
  return errors;
}

export function validateInvoiceForm(values: { site_id: string; amount: number; due_at: string }): FormErrors {
  const errors: FormErrors = {};
  if (!values.site_id) errors.site_id = 'Pilih site.';
  if (!isPositiveNumber(values.amount)) errors.amount = 'Nominal harus lebih dari 0.';
  if (!values.due_at) errors.due_at = 'Jatuh tempo wajib diisi.';
  return errors;
}

export function validateRoomForm(values: {
  name: string;
  room_type_id: string;
  hourly_rate: number;
  status: RoomStatus;
}): FormErrors {
  const errors: FormErrors = {};
  const nameError = required(values.name, 'Nama ruangan wajib diisi.');
  if (nameError) errors.name = nameError;
  if (!values.room_type_id) errors.room_type_id = 'Pilih tipe ruangan.';
  if (!isPositiveNumber(values.hourly_rate)) errors.hourly_rate = 'Tarif per jam harus lebih dari 0.';
  return errors;
}

export function validateRoomTypeForm(values: { name: string; hourly_rate: number }): FormErrors {
  const errors: FormErrors = {};
  const nameError = required(values.name, 'Nama tipe ruangan wajib diisi.');
  if (nameError) errors.name = nameError;
  if (!isPositiveNumber(values.hourly_rate)) errors.hourly_rate = 'Tarif per jam harus lebih dari 0.';
  return errors;
}

export function validateUserForm(
  values: { name: string; email: string; password: string; role: string },
  options: { requirePassword: boolean } = { requirePassword: true },
): FormErrors {
  const errors: FormErrors = {};
  const nameError = required(values.name, 'Nama wajib diisi.');
  if (nameError) errors.name = nameError;
  if (!values.email.trim()) errors.email = 'Email wajib diisi.';
  else if (!isValidEmail(values.email)) errors.email = 'Format email tidak valid.';
  if (values.role !== 'owner' && values.role !== 'cashier') {
    errors.role = 'Pilih role yang valid.';
  }
  if (options.requirePassword && values.password.length < 8) {
    errors.password = 'Kata sandi minimal 8 karakter.';
  } else if (!options.requirePassword && values.password && values.password.length < 8) {
    errors.password = 'Kata sandi minimal 8 karakter.';
  }
  return errors;
}

function isPrepaidDuration(value: number, min: number, max: number): boolean {
  return isIntegerInRange(value, min, max) && value % SESSION_BILLING_STEP_MINUTES === 0;
}

function validatePayment(values: {
  payment_method: PaymentMethod;
  cash_received?: number;
  amount?: number;
}): FormErrors {
  const errors: FormErrors = {};
  if (!PAYMENT_METHODS.includes(values.payment_method)) {
    errors.payment_method = 'Pilih metode pembayaran.';
  }
  if (values.payment_method === 'cash') {
    const cashReceived = values.cash_received;
    if (typeof cashReceived !== 'number' || !Number.isFinite(cashReceived) || cashReceived <= 0) {
      errors.cash_received = 'Uang diterima wajib diisi.';
    } else if (
      typeof values.amount === 'number' &&
      Number.isFinite(values.amount) &&
      cashReceived < values.amount
    ) {
      errors.cash_received = 'Uang diterima kurang dari nominal pembayaran.';
    }
  }
  return errors;
}

export function validateSessionStart(values: {
  room_id: string;
  duration_minutes: number;
  payment_method: PaymentMethod;
  cash_received?: number;
  amount?: number;
}): FormErrors {
  const errors: FormErrors = {};
  if (!values.room_id) errors.room_id = 'Pilih ruangan.';
  if (!isPrepaidDuration(values.duration_minutes, SESSION_MIN_DURATION_MINUTES, SESSION_MAX_DURATION_MINUTES)) {
    errors.duration_minutes = `Durasi ${SESSION_MIN_DURATION_MINUTES}–${SESSION_MAX_DURATION_MINUTES} menit, kelipatan ${SESSION_BILLING_STEP_MINUTES} menit.`;
  }
  Object.assign(errors, validatePayment(values));
  return errors;
}

export function validateSessionExtend(values: {
  duration_minutes: number;
  current_duration_minutes: number;
  role?: LocalRole;
  mode?: SessionExtendMode;
  payment_method?: PaymentMethod;
  cash_received?: number;
  amount?: number;
}): FormErrors {
  const errors: FormErrors = {};
  const role = values.role ?? 'cashier';
  const mode = values.mode ?? 'paid';

  if (role === 'owner') {
    if (!isIntegerInRange(values.duration_minutes, SESSION_EXTEND_OWNER_MIN_MINUTES, SESSION_EXTEND_MAX_MINUTES)) {
      errors.duration_minutes = `Tambahan ${SESSION_EXTEND_OWNER_MIN_MINUTES} sampai ${SESSION_EXTEND_MAX_MINUTES} menit per perpanjangan.`;
    } else if (values.current_duration_minutes + values.duration_minutes > SESSION_MAX_DURATION_MINUTES) {
      errors.duration_minutes = `Total durasi tidak boleh melebihi ${SESSION_MAX_DURATION_MINUTES} menit.`;
    }
  } else {
    const validCashierStep =
      isIntegerInRange(values.duration_minutes, SESSION_EXTEND_MIN_MINUTES, SESSION_EXTEND_MAX_MINUTES) &&
      values.duration_minutes % SESSION_EXTEND_STEP_MINUTES === 0;
    if (!validCashierStep) {
      errors.duration_minutes = `Kasir hanya dapat menambah ${SESSION_EXTEND_MIN_MINUTES} sampai ${SESSION_EXTEND_MAX_MINUTES} menit, kelipatan ${SESSION_EXTEND_STEP_MINUTES} menit.`;
    } else if (values.current_duration_minutes + values.duration_minutes > SESSION_MAX_DURATION_MINUTES) {
      errors.duration_minutes = `Total durasi tidak boleh melebihi ${SESSION_MAX_DURATION_MINUTES} menit.`;
    }
  }

  if (mode === 'paid') {
    Object.assign(
      errors,
      validatePayment({
        payment_method: (values.payment_method ?? '') as PaymentMethod,
        cash_received: values.cash_received,
        amount: values.amount,
      }),
    );
  }
  return errors;
}

export function validateFnbItemForm(values: {
  category: string;
  name: string;
  price: number;
  stock_mode: string;
  stock_quantity: number;
}): FormErrors {
  const errors: FormErrors = {};
  if (values.category !== 'food' && values.category !== 'drink') {
    errors.category = 'Pilih kategori Makanan atau Minuman.';
  }
  const nameError = required(values.name, 'Nama item wajib diisi.');
  if (nameError) errors.name = nameError;
  if (!Number.isInteger(values.price) || values.price < 0) {
    errors.price = 'Harga harus bilangan bulat tidak negatif.';
  }
  if (values.stock_mode !== 'tracked' && values.stock_mode !== 'untracked') {
    errors.stock_mode = 'Pilih mode stok.';
  }
  if (values.stock_mode === 'tracked' && (!Number.isInteger(values.stock_quantity) || values.stock_quantity < 0)) {
    errors.stock_quantity = 'Jumlah stok harus bilangan bulat >= 0.';
  }
  return errors;
}

export function validateSessionEnd(values: {
  payment_method: PaymentMethod;
  amount: number;
  cash_received: number;
}): FormErrors {
  const errors: FormErrors = {};
  if (!isPositiveNumber(values.amount)) errors.amount = 'Nominal pembayaran harus lebih dari 0.';
  if (values.payment_method === 'cash') {
    if (!Number.isFinite(values.cash_received) || values.cash_received <= 0) {
      errors.cash_received = 'Uang diterima wajib diisi.';
    } else if (values.cash_received < values.amount) {
      errors.cash_received = 'Uang diterima kurang dari nominal pembayaran.';
    }
  }
  return errors;
}

export function validatePairingCode(value: string): FormErrors {
  const errors: FormErrors = {};
  if (!value.trim()) errors.pairing_code = 'Kode pairing wajib diisi.';
  else if (!isValidPairingCode(value)) {
    errors.pairing_code = `Kode pairing terdiri dari ${PAIRING_CODE_LENGTH} digit angka.`;
  }
  return errors;
}

export function validateYouTubeInput(value: string): FormErrors {
  const errors: FormErrors = {};
  if (!value.trim()) errors.youtube_url = 'URL YouTube wajib diisi.';
  else if (!parseYouTubeUrl(value)) errors.youtube_url = 'URL YouTube tidak valid.';
  return errors;
}

export function validateYouTubeQuery(value: string): FormErrors {
  const errors: FormErrors = {};
  const query = value.trim();
  if (!query) errors.query = 'Kata kunci wajib diisi.';
  else if (query.length > YOUTUBE_QUERY_MAX_LENGTH) {
    errors.query = `Kata kunci maksimal ${YOUTUBE_QUERY_MAX_LENGTH} karakter.`;
  }
  return errors;
}

export function validateBrandingForm(values: {
  site_name: string;
  primary_color: string;
  secondary_color: string;
}): FormErrors {
  const errors: FormErrors = {};
  const nameError = required(values.site_name, 'Nama site wajib diisi.');
  if (nameError) errors.site_name = nameError;
  const colorPattern = /^#[0-9a-fA-F]{6}$/;
  if (!colorPattern.test(values.primary_color)) errors.primary_color = 'Gunakan format #RRGGBB.';
  if (!colorPattern.test(values.secondary_color)) errors.secondary_color = 'Gunakan format #RRGGBB.';
  return errors;
}

export function hasErrors(errors: FormErrors): boolean {
  return Object.keys(errors).length > 0;
}

export function isValidVideoInput(value: string): boolean {
  return parseYouTubeUrl(value) !== null || isValidYouTubeVideoId(value.trim());
}
