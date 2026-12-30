// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import {
  alertError,
  alertInfo,
  alertSuccess,
  alertWarning,
  confirmAction,
  promptInput,
  swal,
} from './swal';

describe('SweetAlert2 Void wrappers', () => {
  afterEach(() => {
    swal.close();
  });

  it('opens alertSuccess, alertError, alertWarning, and alertInfo with Void classes', async () => {
    const p1 = alertSuccess('Tersimpan dengan rapi.');
    expect(document.querySelector('.kk-swal-popup')).not.toBeNull();
    expect(document.querySelector('.kk-swal-text')?.textContent).toContain('Tersimpan dengan rapi.');
    swal.clickConfirm();
    await p1;

    const p2 = alertError('Koneksi gagal.');
    expect(document.querySelector('.kk-btn-danger')).not.toBeNull();
    swal.clickConfirm();
    await p2;

    const p3 = alertWarning('Stok menipis.');
    expect(document.querySelector('.kk-swal-text')?.textContent).toContain('Stok menipis.');
    swal.clickConfirm();
    await p3;

    const p4 = alertInfo('Info sistem.');
    expect(document.querySelector('.kk-swal-text')?.textContent).toContain('Info sistem.');
    swal.clickConfirm();
    await p4;
  });

  it('returns true on confirm and false on cancel in confirmAction', async () => {
    const pConfirm = confirmAction({
      title: 'Hapus item?',
      text: 'Tindakan ini permanen.',
      confirmLabel: 'Hapus',
      danger: true,
    });
    expect(document.querySelector('.kk-swal-popup')).not.toBeNull();
    expect(document.querySelector('.kk-btn-danger')?.textContent).toBe('Hapus');
    swal.clickConfirm();
    expect(await pConfirm).toBe(true);

    const pCancel = confirmAction({
      title: 'Batal aksi?',
      confirmLabel: 'Ya',
    });
    swal.clickCancel();
    expect(await pCancel).toBe(false);
  });

  it('validates and returns trimmed input in promptInput, or null on cancel', async () => {
    const pPrompt = promptInput({
      title: 'Tolak pesanan',
      inputLabel: 'Alasan penolakan',
      placeholder: 'Contoh: Stok habis',
      minLength: 2,
      requiredMessage: 'Alasan wajib diisi.',
      danger: true,
    });
    expect(document.querySelector('.kk-swal-popup')).not.toBeNull();
    const input = document.querySelector<HTMLInputElement>('.kk-swal-input');
    expect(input).not.toBeNull();
    input!.value = '  Bahan habis  ';
    swal.clickConfirm();
    expect(await pPrompt).toBe('Bahan habis');

    const pCancelled = promptInput({
      title: 'Tolak request',
      minLength: 2,
    });
    swal.clickCancel();
    expect(await pCancelled).toBeNull();
  });
});
