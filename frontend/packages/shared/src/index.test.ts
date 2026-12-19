import { describe, expect, it } from 'vitest';
import {
  APP_BASE_PATHS,
  APP_PORTS,
  API_CONTRACT_VERSION,
  SESSION_BILLING_STEP_MINUTES,
  SESSION_DURATION_PRESETS,
  SESSION_EXTEND_MIN_MINUTES,
  SESSION_EXTEND_PRESETS,
  SESSION_MIN_DURATION_MINUTES,
} from './index';

describe('shared foundation constants', () => {
  it('keeps the frozen API contract version', () => {
    expect(API_CONTRACT_VERSION).toBe('1.0.0');
  });

  it('registers the three browser webapps with base paths and ports', () => {
    expect(APP_BASE_PATHS).toEqual({
      superadmin: '/admin/',
      cashier: '/cashier/',
      tablet: '/tablet/',
    });
    expect(APP_PORTS).toEqual({ superadmin: 5176, cashier: 5175, tablet: 5174 });
  });

  it('exposes prepaid hourly session presets and 60-minute step', () => {
    expect(SESSION_DURATION_PRESETS).toEqual([60, 120, 180, 240]);
    expect(SESSION_EXTEND_PRESETS).toEqual([60, 120]);
    expect(SESSION_MIN_DURATION_MINUTES).toBe(60);
    expect(SESSION_EXTEND_MIN_MINUTES).toBe(60);
    expect(SESSION_BILLING_STEP_MINUTES).toBe(60);
  });
});
