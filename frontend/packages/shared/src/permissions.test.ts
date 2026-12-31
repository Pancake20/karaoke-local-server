import { describe, expect, it } from 'vitest';
import { can, isOwner } from './permissions';

describe('local RBAC permissions', () => {
  it('grants owner full access', () => {
    expect(isOwner('owner')).toBe(true);
    expect(can('owner', 'rooms.manage')).toBe(true);
    expect(can('owner', 'users.manage')).toBe(true);
    expect(can('owner', 'branding.manage')).toBe(true);
    expect(can('owner', 'reports.view')).toBe(true);
    expect(can('owner', 'shifts.manage')).toBe(true);
  });

  it('limits cashier to operational permissions', () => {
    expect(isOwner('cashier')).toBe(false);
    expect(can('cashier', 'sessions.operate')).toBe(true);
    expect(can('cashier', 'rooms.view')).toBe(true);
    expect(can('cashier', 'transactions.view')).toBe(true);
    expect(can('cashier', 'shifts.manage')).toBe(false);
    expect(can('cashier', 'rooms.manage')).toBe(false);
    expect(can('cashier', 'users.manage')).toBe(false);
    expect(can('cashier', 'branding.manage')).toBe(false);
    expect(can('cashier', 'reports.view')).toBe(false);
    expect(can('cashier', 'devices.manage')).toBe(false);
  });

  it('denies unknown roles', () => {
    expect(can(null, 'rooms.view')).toBe(false);
    expect(can(undefined, 'dashboard.view')).toBe(false);
  });
});
