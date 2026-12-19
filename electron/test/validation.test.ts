import { describe, expect, it } from 'vitest';
import {
  isValidVideoId,
  normalizePairingCode,
  normalizeServerUrl,
  sanitizePairingCodeInput,
  validatePairingSubmit,
  validateRendererReady,
} from '../shared/validation';
import { toPublicDevice } from '../shared/ipc';
import { formatClock, formatRemaining } from '../shared/format';
import type { StoredDevice } from '../shared/types';

describe('normalizeServerUrl', () => {
  it('menerima http/https dan menormalkan garis miring akhir', () => {
    expect(normalizeServerUrl('http://localhost:8080/')).toEqual({
      ok: true,
      value: 'http://localhost:8080',
    });
    expect(normalizeServerUrl(' https://karaoke.local/api/ ')).toEqual({
      ok: true,
      value: 'https://karaoke.local/api',
    });
  });

  it('menambahkan http:// bila skema tidak diisi', () => {
    expect(normalizeServerUrl('192.168.1.10:8080')).toEqual({
      ok: true,
      value: 'http://192.168.1.10:8080',
    });
  });

  it('menolak input kosong, non-string, skema lain, dan kredensial', () => {
    expect(normalizeServerUrl('').ok).toBe(false);
    expect(normalizeServerUrl('   ').ok).toBe(false);
    expect(normalizeServerUrl(123).ok).toBe(false);
    expect(normalizeServerUrl('ftp://example.com').ok).toBe(false);
    expect(normalizeServerUrl('http://user:pass@example.com').ok).toBe(false);
    expect(normalizeServerUrl('http://').ok).toBe(false);
    expect(normalizeServerUrl(`http://example.com/${'a'.repeat(520)}`).ok).toBe(false);
  });
});

describe('normalizePairingCode', () => {
  it('menerima 6 digit dan membuang spasi', () => {
    expect(normalizePairingCode('123456')).toEqual({ ok: true, value: '123456' });
    expect(normalizePairingCode(' 123 456 ')).toEqual({ ok: true, value: '123456' });
  });

  it('menolak panjang/karakter yang salah', () => {
    expect(normalizePairingCode('12345').ok).toBe(false);
    expect(normalizePairingCode('1234567').ok).toBe(false);
    expect(normalizePairingCode('12a456').ok).toBe(false);
    expect(normalizePairingCode(null).ok).toBe(false);
  });

  it('sanitizePairingCodeInput hanya mengambil digit maksimal 6', () => {
    expect(sanitizePairingCodeInput('ab12-34-56-78')).toBe('123456');
    expect(sanitizePairingCodeInput('')).toBe('');
  });
});

describe('validatePairingSubmit', () => {
  it('memvalidasi dan menormalkan payload pairing', () => {
    expect(validatePairingSubmit({ serverUrl: 'localhost:8080/', pairingCode: ' 654321 ' })).toEqual({
      ok: true,
      value: { serverUrl: 'http://localhost:8080', pairingCode: '654321' },
    });
  });

  it('menolak payload tidak valid', () => {
    expect(validatePairingSubmit(null).ok).toBe(false);
    expect(validatePairingSubmit({ serverUrl: 'http://localhost:8080', pairingCode: 'abc' }).ok).toBe(
      false,
    );
    expect(validatePairingSubmit({ serverUrl: 'ftp://x', pairingCode: '123456' }).ok).toBe(false);
  });
});

describe('player & renderer validation', () => {
  it('isValidVideoId mensyaratkan 11 karakter aman', () => {
    expect(isValidVideoId('dQw4w9WgXcQ')).toBe(true);
    expect(isValidVideoId('short')).toBe(false);
    expect(isValidVideoId('dQw4w9WgXcQ<script>')).toBe(false);
    expect(isValidVideoId(null)).toBe(false);
  });

  it('validateRendererReady hanya menerima mode pairing/room', () => {
    expect(validateRendererReady({ mode: 'pairing' })).toEqual({
      ok: true,
      value: { mode: 'pairing' },
    });
    expect(validateRendererReady({ mode: 'room' })).toEqual({ ok: true, value: { mode: 'room' } });
    expect(validateRendererReady({ mode: 'other' }).ok).toBe(false);
    expect(validateRendererReady(undefined).ok).toBe(false);
  });
});

describe('format & toPublicDevice', () => {
  it('formatRemaining memformat detik ke mm:ss atau h:mm:ss', () => {
    expect(formatRemaining(0)).toBe('00:00');
    expect(formatRemaining(65)).toBe('01:05');
    expect(formatRemaining(3661)).toBe('1:01:01');
    expect(formatRemaining(-5)).toBe('00:00');
  });

  it('formatClock memformat jam dan menit dua digit', () => {
    expect(formatClock(new Date(2026, 11, 17, 9, 5))).toBe('09:05');
  });

  it('toPublicDevice tidak membocorkan deviceToken', () => {
    const device: StoredDevice = {
      serverUrl: 'http://localhost:8080',
      deviceToken: 'dev_token_abcdefghijklmnop',
      deviceType: 'room_client',
      roomId: 'room-1',
      roomName: 'Ruang 1',
      siteName: 'Karaoke Harmoni',
      pairedAt: '2026-12-17T08:00:00.000Z',
    };
    const pub = toPublicDevice(device);
    expect(pub).toEqual({
      serverUrl: 'http://localhost:8080',
      roomId: 'room-1',
      roomName: 'Ruang 1',
      siteName: 'Karaoke Harmoni',
      pairedAt: '2026-12-17T08:00:00.000Z',
    });
    expect(JSON.stringify(pub)).not.toContain(device.deviceToken);
  });
});
