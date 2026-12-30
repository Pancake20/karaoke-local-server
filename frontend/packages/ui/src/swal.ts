import Swal from 'sweetalert2';
import type { SweetAlertIcon, SweetAlertOptions } from 'sweetalert2';
import 'sweetalert2/dist/sweetalert2.min.css';

const baseSwal = Swal.mixin({
  buttonsStyling: false,
  heightAuto: false,
  scrollbarPadding: false,
  allowEscapeKey: true,
  allowOutsideClick: true,
  returnFocus: true,
  reverseButtons: true,
  animation: false,
  customClass: {
    container: 'kk-swal-container',
    popup: 'kk-swal-popup',
    title: 'kk-swal-title',
    htmlContainer: 'kk-swal-text',
    actions: 'kk-swal-actions',
    confirmButton: 'kk-btn kk-btn-primary kk-swal-confirm',
    cancelButton: 'kk-btn kk-btn-secondary kk-swal-cancel',
    input: 'kk-input kk-swal-input',
    validationMessage: 'kk-swal-validation',
    closeButton: 'kk-swal-close',
  },
});

function buildClass(danger?: boolean): NonNullable<SweetAlertOptions['customClass']> {
  return {
    container: 'kk-swal-container',
    popup: 'kk-swal-popup',
    title: 'kk-swal-title',
    htmlContainer: 'kk-swal-text',
    actions: 'kk-swal-actions',
    confirmButton: danger
      ? 'kk-btn kk-btn-danger kk-swal-confirm'
      : 'kk-btn kk-btn-primary kk-swal-confirm',
    cancelButton: 'kk-btn kk-btn-secondary kk-swal-cancel',
    input: 'kk-input kk-swal-input',
    validationMessage: 'kk-swal-validation',
    closeButton: 'kk-swal-close',
  };
}

export async function alertSuccess(message: string, title = 'Berhasil'): Promise<void> {
  await baseSwal.fire({
    icon: 'success',
    title,
    text: message,
    confirmButtonText: 'OK',
  });
}

export async function alertError(message: string, title = 'Terjadi Kesalahan'): Promise<void> {
  await baseSwal.fire({
    icon: 'error',
    title,
    text: message,
    confirmButtonText: 'Tutup',
    customClass: buildClass(true),
  });
}

export async function alertWarning(message: string, title = 'Perhatian'): Promise<void> {
  await baseSwal.fire({
    icon: 'warning',
    title,
    text: message,
    confirmButtonText: 'Mengerti',
  });
}

export async function alertInfo(message: string, title = 'Informasi'): Promise<void> {
  await baseSwal.fire({
    icon: 'info',
    title,
    text: message,
    confirmButtonText: 'OK',
  });
}

export interface ConfirmActionOptions {
  title: string;
  text?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  icon?: SweetAlertIcon;
}

export async function confirmAction(options: ConfirmActionOptions): Promise<boolean> {
  const result = await baseSwal.fire({
    icon: options.icon ?? (options.danger ? 'warning' : 'question'),
    title: options.title,
    text: options.text,
    showCancelButton: true,
    confirmButtonText: options.confirmLabel ?? 'Konfirmasi',
    cancelButtonText: options.cancelLabel ?? 'Batal',
    focusCancel: Boolean(options.danger),
    customClass: buildClass(options.danger),
  });
  return Boolean(result.isConfirmed);
}

export interface PromptInputOptions {
  title: string;
  text?: string;
  inputLabel?: string;
  placeholder?: string;
  defaultValue?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  minLength?: number;
  maxLength?: number;
  requiredMessage?: string;
  validator?: (value: string) => string | null;
}

export async function promptInput(options: PromptInputOptions): Promise<string | null> {
  const minLength = options.minLength ?? 1;
  const maxLength = options.maxLength ?? 500;
  const requiredMessage = options.requiredMessage ?? 'Isian wajib diisi.';

  const result = await baseSwal.fire({
    icon: options.danger ? 'warning' : 'question',
    title: options.title,
    text: options.text,
    input: 'text',
    inputLabel: options.inputLabel,
    inputPlaceholder: options.placeholder,
    inputValue: options.defaultValue ?? '',
    inputAttributes: {
      maxlength: String(maxLength),
      autocomplete: 'off',
    },
    showCancelButton: true,
    confirmButtonText: options.confirmLabel ?? 'Simpan',
    cancelButtonText: options.cancelLabel ?? 'Batal',
    customClass: buildClass(options.danger),
    inputValidator: (rawValue) => {
      const trimmed = (rawValue ?? '').trim();
      if (minLength > 0 && trimmed.length < minLength) {
        return requiredMessage;
      }
      if (trimmed.length > maxLength) {
        return `Maksimal ${maxLength} karakter.`;
      }
      if (options.validator) {
        return options.validator(trimmed);
      }
      return null;
    },
  });

  if (!result.isConfirmed) return null;
  return typeof result.value === 'string' ? result.value.trim() : '';
}

export { baseSwal as swal };
