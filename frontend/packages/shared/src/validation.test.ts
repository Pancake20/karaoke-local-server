import { describe, expect, it } from 'vitest';
import {
  isValidPairingCode,
  isValidSiteCode,
  validateRoomForm,
  validateSessionEnd,
  validateSessionExtend,
  validateSessionStart,
  validateSiteForm,
  validateUserForm,
  validateYouTubeInput,
  validateYouTubeQuery,
} from './validation';

describe('form validation', () => {
  it('validates site code format', () => {
    expect(isValidSiteCode('karaoke-harmoni')).toBe(true);
    expect(isValidSiteCode('ab')).toBe(false);
    expect(isValidSiteCode('Karaoke')).toBe(false);
    expect(isValidSiteCode('-starts-with-dash')).toBe(false);
    expect(isValidSiteCode('a'.repeat(65))).toBe(false);
  });

  it('validates site form', () => {
    const errors = validateSiteForm({
      tenant_id: '',
      plan_id: '',
      name: '',
      site_code: 'Bad Code',
      max_rooms: 0,
    });
    expect(Object.keys(errors).sort()).toEqual(
      ['max_rooms', 'name', 'plan_id', 'site_code', 'tenant_id'].sort(),
    );
    expect(validateSiteForm({ tenant_id: 't', plan_id: 'p', name: 'Site', site_code: 'site-1', max_rooms: 6 })).toEqual(
      {},
    );
  });

  it('validates room and user forms', () => {
    expect(validateRoomForm({ name: 'Ruang 1', room_type_id: 'rt', hourly_rate: 75000, status: 'available' })).toEqual({});
    expect(validateRoomForm({ name: '', room_type_id: '', hourly_rate: 0, status: 'available' })).toHaveProperty(
      'hourly_rate',
    );
    expect(validateUserForm({ name: 'Kasir', email: 'kasir@karaoke.local', password: 'rahasia123', role: 'cashier' })).toEqual(
      {},
    );
    expect(validateUserForm({ name: 'Kasir', email: 'bad', password: '123', role: 'boss' })).toHaveProperty('email');
    expect(
      validateUserForm({ name: 'Kasir', email: 'kasir@karaoke.local', password: '', role: 'cashier' }, { requirePassword: false }),
    ).toEqual({});
  });

  it('enforces prepaid duration bounds, 60-minute multiples and cash sufficiency', () => {
    expect(
      validateSessionStart({ room_id: 'r', duration_minutes: 60, payment_method: 'transfer' }),
    ).toEqual({});
    expect(
      validateSessionStart({
        room_id: 'r',
        duration_minutes: 120,
        payment_method: 'cash',
        cash_received: 150000,
        amount: 150000,
      }),
    ).toEqual({});
    expect(
      validateSessionStart({ room_id: 'r', duration_minutes: 10, payment_method: 'transfer' }),
    ).toHaveProperty('duration_minutes');
    expect(
      validateSessionStart({ room_id: 'r', duration_minutes: 90, payment_method: 'transfer' }),
    ).toHaveProperty('duration_minutes');
    expect(
      validateSessionStart({ room_id: 'r', duration_minutes: 721, payment_method: 'transfer' }),
    ).toHaveProperty('duration_minutes');
    expect(
      validateSessionStart({
        room_id: 'r',
        duration_minutes: 60,
        payment_method: 'cash',
        cash_received: 50000,
        amount: 75000,
      }),
    ).toHaveProperty('cash_received');

    expect(
      validateSessionExtend({
        duration_minutes: 30,
        current_duration_minutes: 60,
        role: 'cashier',
        payment_method: 'transfer',
      }),
    ).toEqual({});
    expect(
      validateSessionExtend({
        duration_minutes: 90,
        current_duration_minutes: 60,
        role: 'cashier',
        payment_method: 'transfer',
      }),
    ).toEqual({});
    expect(
      validateSessionExtend({
        duration_minutes: 15,
        current_duration_minutes: 60,
        role: 'cashier',
        payment_method: 'transfer',
      }),
    ).toHaveProperty('duration_minutes');
    expect(
      validateSessionExtend({
        duration_minutes: 45,
        current_duration_minutes: 60,
        role: 'cashier',
        payment_method: 'transfer',
      }),
    ).toHaveProperty('duration_minutes');
    expect(
      validateSessionExtend({
        duration_minutes: 45,
        current_duration_minutes: 60,
        role: 'owner',
        mode: 'paid',
        payment_method: 'transfer',
      }),
    ).toEqual({});
    expect(
      validateSessionExtend({
        duration_minutes: 15,
        current_duration_minutes: 60,
        role: 'owner',
        mode: 'free',
      }),
    ).toEqual({});
    expect(
      validateSessionExtend({
        duration_minutes: 400,
        current_duration_minutes: 60,
        payment_method: 'transfer',
      }),
    ).toHaveProperty('duration_minutes');
    expect(
      validateSessionExtend({
        duration_minutes: 60,
        current_duration_minutes: 700,
        payment_method: 'transfer',
      }),
    ).toHaveProperty('duration_minutes');
    expect(
      validateSessionExtend({
        duration_minutes: 60,
        current_duration_minutes: 120,
        payment_method: 'cash',
        cash_received: 10000,
        amount: 75000,
      }),
    ).toHaveProperty('cash_received');

    expect(validateSessionEnd({ payment_method: 'cash', amount: 60000, cash_received: 100000 })).toEqual({});
    expect(validateSessionEnd({ payment_method: 'cash', amount: 60000, cash_received: 50000 })).toHaveProperty(
      'cash_received',
    );
    expect(validateSessionEnd({ payment_method: 'qris_static', amount: 60000, cash_received: 0 })).toEqual({});
  });

  it('validates pairing codes, youtube input and query', () => {
    expect(isValidPairingCode('123456')).toBe(true);
    expect(isValidPairingCode('12345')).toBe(false);
    expect(isValidPairingCode('12a456')).toBe(false);
    expect(validateYouTubeInput('https://youtu.be/dQw4w9WgXcQ')).toEqual({});
    expect(validateYouTubeInput('https://example.com')).toHaveProperty('youtube_url');
    expect(validateYouTubeQuery('lagu dangdut')).toEqual({});
    expect(validateYouTubeQuery('x'.repeat(101))).toHaveProperty('query');
  });
});
