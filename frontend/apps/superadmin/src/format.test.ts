import { describe, expect, it } from 'vitest';
import type { LicenseDocument, Subscription } from '@karaoke/shared';
import {
  formatMetadataDetailValue,
  isLicenseActiveNow,
  isLicenseExpiringSoon,
  licenseValiditySource,
  metadataDetailEntries,
  referenceSubscription,
  subscriptionLicenseExpiry,
  summarizeMetadata,
} from './format';

const UUID = '12345678-1234-4abc-8def-1234567890ab';

describe('summarizeMetadata', () => {
  it('returns an empty marker for missing or empty metadata', () => {
    expect(summarizeMetadata(null)).toBe('—');
    expect(summarizeMetadata(undefined)).toBe('—');
    expect(summarizeMetadata({})).toBe('—');
    expect(summarizeMetadata({ empty: null, missing: undefined })).toBe('—');
  });

  it('hides null values, shortens UUIDs and long values, and limits keys', () => {
    const summary = summarizeMetadata({
      subscription_id: UUID,
      status: 'past_due',
      note: 'x'.repeat(50),
      extra: 'fourth',
      ignored: null,
    });

    expect(summary).toBe(`subscription_id: ${UUID.slice(0, 8)}…, status: past_due, note: ${'x'.repeat(31)}…, +1 lainnya`);
    expect(summary).not.toContain(UUID);
    expect(summary).not.toContain('ignored');
  });

  it('shows only a remaining-count marker when more than three keys exist', () => {
    expect(
      summarizeMetadata({ a: 1, b: true, c: 'ok', d: 'hidden', e: 'hidden too' }),
    ).toBe('a: 1, b: true, c: ok, +2 lainnya');
  });
});

describe('metadata detail helpers', () => {
  it('formats scalar, null, nested, and empty values for the detail list', () => {
    expect(formatMetadataDetailValue('plain')).toBe('plain');
    expect(formatMetadataDetailValue(null)).toBe('null');
    expect(formatMetadataDetailValue(undefined)).toBe('undefined');
    expect(formatMetadataDetailValue('')).toBe('(kosong)');
    expect(formatMetadataDetailValue({ nested: true })).toBe('{"nested":true}');
    expect(formatMetadataDetailValue(['a', 'b'])).toBe('["a","b"]');
  });

  it('returns full key/value entries without dropping values', () => {
    const entries = metadataDetailEntries({
      subscription_id: UUID,
      note: 'x'.repeat(50),
      nullable: null,
    });

    expect(entries).toEqual([
      { key: 'subscription_id', value: UUID },
      { key: 'note', value: 'x'.repeat(50) },
      { key: 'nullable', value: 'null' },
    ]);
    expect(metadataDetailEntries(null)).toEqual([]);
    expect(metadataDetailEntries(undefined)).toEqual([]);
  });
});

function subscription(overrides: Partial<Subscription> = {}): Subscription {
  return {
    id: 'sub-1',
    site_id: 'site-1',
    plan_id: 'plan-1',
    starts_at: '2026-12-01T00:00:00+07:00',
    ends_at: '2026-12-20T23:59:59+07:00',
    grace_days: 7,
    status: 'active',
    ...overrides,
  };
}

function license(overrides: Partial<LicenseDocument> = {}): LicenseDocument {
  return {
    id: 'lic-1',
    site_id: 'site-1',
    payload: {
      license_id: 'lic-1',
      site_id: 'site-1',
      site_code: 'karaoke-harmoni',
      max_rooms: 6,
      status: 'active',
      issued_at: '2026-12-01T00:00:00+07:00',
      expires_at: '2026-12-27T23:59:59+07:00',
      offline_grace_days: 7,
      version: 1,
    },
    signature: 'sig',
    issued_at: '2026-12-01T00:00:00+07:00',
    expires_at: '2026-12-27T23:59:59+07:00',
    status: 'active',
    ...overrides,
  };
}

describe('license subscription helpers', () => {
  it('adds grace days to the subscription end date', () => {
    expect(subscriptionLicenseExpiry(subscription())).toBe('2026-12-27T16:59:59.000Z');
    expect(subscriptionLicenseExpiry(subscription({ grace_days: 0 }))).toBe('2026-12-20T16:59:59.000Z');
  });

  it('picks the latest non-cancelled subscription and ignores cancelled rows', () => {
    const subscriptions = [
      subscription({ id: 'old', ends_at: '2026-11-30T23:59:59+07:00' }),
      subscription({ id: 'current' }),
      subscription({ id: 'cancelled-later', ends_at: '2027-06-01T23:59:59+07:00', status: 'cancelled' }),
    ];

    expect(referenceSubscription('site-1', subscriptions)?.id).toBe('current');
    expect(referenceSubscription('site-other', subscriptions)).toBeNull();
  });

  it('falls back to the latest cancelled subscription when none is usable', () => {
    const subscriptions = [
      subscription({ id: 'cancelled-old', ends_at: '2026-12-20T23:59:59+07:00', status: 'cancelled' }),
      subscription({ id: 'cancelled-new', ends_at: '2027-01-20T23:59:59+07:00', status: 'cancelled' }),
    ];

    expect(referenceSubscription('site-1', subscriptions)?.id).toBe('cancelled-new');
  });

  it('describes the validity source for subscription, cancelled, and unsubscribed sites', () => {
    const active = subscription();
    expect(licenseValiditySource(license(), [active])).toBe('Langganan s.d. 20 Des 2026 + 7 hari');
    expect(licenseValiditySource(license(), [])).toBe('Tanpa langganan, TTL bergulir');
    expect(
      licenseValiditySource(license(), [subscription({ status: 'cancelled' })]),
    ).toBe('Langganan dibatalkan, berakhir 20 Des 2026');
  });

  it('flags grace period and licenses expiring within seven days', () => {
    const now = Date.parse('2026-12-21T00:00:00+07:00');

    expect(isLicenseExpiringSoon(license({ status: 'grace_period' }), now)).toBe(true);
    expect(isLicenseExpiringSoon(license(), now)).toBe(true);
    expect(isLicenseExpiringSoon(license(), Date.parse('2026-12-15T00:00:00+07:00'))).toBe(false);
    expect(isLicenseExpiringSoon(license({ status: 'expired' }), now)).toBe(false);
    expect(
      isLicenseExpiringSoon(license({ expires_at: '2026-12-10T23:59:59+07:00' }), now),
    ).toBe(false);
  });

  it('treats trial, active, and grace period as usable until expiry', () => {
    const now = Date.parse('2026-12-21T00:00:00+07:00');

    expect(isLicenseActiveNow(license(), now)).toBe(true);
    expect(isLicenseActiveNow(license({ status: 'trial' }), now)).toBe(true);
    expect(isLicenseActiveNow(license({ status: 'grace_period' }), now)).toBe(true);
    expect(isLicenseActiveNow(license({ status: 'expired' }), now)).toBe(false);
    expect(isLicenseActiveNow(license({ status: 'revoked' }), now)).toBe(false);
    expect(
      isLicenseActiveNow(license({ status: 'grace_period', expires_at: '2026-12-10T23:59:59+07:00' }), now),
    ).toBe(false);
  });
});
