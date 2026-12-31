import type { CloudUser, LocalRole, LocalUser } from './types';

export type LocalPermission =
  | 'dashboard.view'
  | 'rooms.view'
  | 'rooms.manage'
  | 'roomTypes.view'
  | 'roomTypes.manage'
  | 'devices.view'
  | 'devices.manage'
  | 'sessions.operate'
  | 'fnb.operate'
  | 'fnb.manage'
  | 'transactions.view'
  | 'shifts.manage'
  | 'reports.view'
  | 'users.manage'
  | 'branding.manage'
  | 'license.view'
  | 'license.refresh';

const CASHIER_PERMISSIONS: readonly LocalPermission[] = [
  'dashboard.view',
  'rooms.view',
  'roomTypes.view',
  'devices.view',
  'sessions.operate',
  'fnb.operate',
  'transactions.view',
  'license.view',
];

const OWNER_PERMISSIONS: readonly LocalPermission[] = [
  ...CASHIER_PERMISSIONS,
  'rooms.manage',
  'roomTypes.manage',
  'devices.manage',
  'fnb.manage',
  'shifts.manage',
  'reports.view',
  'users.manage',
  'branding.manage',
  'license.refresh',
];

export const LOCAL_ROLE_PERMISSIONS: Record<LocalRole, readonly LocalPermission[]> = {
  owner: OWNER_PERMISSIONS,
  cashier: CASHIER_PERMISSIONS,
};

export function can(role: LocalRole | null | undefined, permission: LocalPermission): boolean {
  if (!role) return false;
  const permissions = LOCAL_ROLE_PERMISSIONS[role] as readonly LocalPermission[] | undefined;
  return permissions ? permissions.includes(permission) : false;
}

export function isOwner(role: LocalRole | null | undefined): boolean {
  return role === 'owner';
}

export function isLocalUser(user: LocalUser | null | undefined): user is LocalUser {
  return Boolean(user && (user.role === 'owner' || user.role === 'cashier'));
}

export function isSuperadmin(user: CloudUser | null | undefined): user is CloudUser {
  return Boolean(user && user.role === 'superadmin');
}
