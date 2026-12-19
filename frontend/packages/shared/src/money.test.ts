import { describe, expect, it } from 'vitest';
import {
  computeChange,
  estimateSessionAmount,
  formatIDR,
  isCashSufficient,
  parseAmountInput,
  prepaidAmount,
} from './money';

describe('money utilities', () => {
  it('formats IDR with Indonesian thousand separators', () => {
    expect(formatIDR(75000)).toBe('Rp 75.000');
    expect(formatIDR(1500000)).toBe('Rp 1.500.000');
    expect(formatIDR(0)).toBe('Rp 0');
    expect(formatIDR(null)).toBe('Rp 0');
  });

  it('parses free-form rupiah input', () => {
    expect(parseAmountInput('Rp 75.000')).toBe(75000);
    expect(parseAmountInput('1500000')).toBe(1500000);
    expect(parseAmountInput('')).toBe(0);
  });

  it('estimates session amount using the backend rule with a one minute minimum', () => {
    expect(estimateSessionAmount(75000, 60)).toBe(75000);
    expect(estimateSessionAmount(75000, 30)).toBe(37500);
    expect(estimateSessionAmount(75000, 0)).toBe(1250);
    expect(estimateSessionAmount(75000, 1)).toBe(1250);
    expect(estimateSessionAmount(60000, 45)).toBe(45000);
  });

  it('computes prepaid hourly amounts without prorata', () => {
    expect(prepaidAmount(75000, 60)).toBe(75000);
    expect(prepaidAmount(150000, 120)).toBe(300000);
    expect(prepaidAmount(150000, 720)).toBe(1800000);
    expect(prepaidAmount(75000, 90)).toBe(112500);
    expect(prepaidAmount(75000, 0)).toBe(0);
    expect(prepaidAmount(75000, -60)).toBe(0);
    expect(prepaidAmount(0, 60)).toBe(0);
  });

  it('computes change and cash sufficiency', () => {
    expect(computeChange(60000, 100000)).toBe(40000);
    expect(computeChange(60000, 50000)).toBe(0);
    expect(isCashSufficient(60000, 60000)).toBe(true);
    expect(isCashSufficient(60000, 59999)).toBe(false);
  });
});
