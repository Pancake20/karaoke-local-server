import { describe, expect, it } from 'vitest';
import { createMemoryStorage, createTokenStore } from './tokens';
import type { CloudSession, DeviceSession, LocalSession } from './tokens';

const cloudSession: CloudSession = {
  token: 'cloud-token',
  user: {
    id: 'u1',
    name: 'Superadmin',
    email: 'superadmin@karaoke.local',
    role: 'superadmin',
    is_active: true,
    created_at: '2026-12-11T10:00:00+07:00',
  },
};

const localSession: LocalSession = {
  token: 'local-token',
  user: {
    id: 'u2',
    name: 'Owner',
    email: 'owner@karaoke.local',
    role: 'owner',
    is_active: true,
    created_at: '2026-12-11T10:00:00+07:00',
  },
};

const deviceSession: DeviceSession = {
  token: 'dev_abc',
  deviceType: 'tablet',
  roomId: 'r1',
  roomName: 'Ruang 1',
  siteName: 'Karaoke Harmoni',
};

describe('token store', () => {
  it('persists sessions per namespace prefix', () => {
    const storage = createMemoryStorage();
    const adminStore = createTokenStore({ storage, prefix: 'kk.admin' });
    const cashierStore = createTokenStore({ storage, prefix: 'kk.cashier' });

    adminStore.setCloudSession(cloudSession);
    cashierStore.setLocalSession(localSession);

    expect(storage.getItem('kk.admin.cloud.session')).toContain('cloud-token');
    expect(storage.getItem('kk.cashier.local.session')).toContain('local-token');
    expect(adminStore.getCloudSession()).toEqual(cloudSession);
    expect(adminStore.getLocalSession()).toBeNull();
    expect(cashierStore.getLocalSession()).toEqual(localSession);
  });

  it('persists device sessions and clears them', () => {
    const store = createTokenStore({ storage: createMemoryStorage(), prefix: 'kk.tablet' });
    store.setDeviceSession(deviceSession);
    expect(store.getDeviceSession()).toEqual(deviceSession);
    store.clearDeviceSession();
    expect(store.getDeviceSession()).toBeNull();
  });

  it('rejects corrupt JSON, wrong roles and invalid device sessions', () => {
    const storage = createMemoryStorage();
    const store = createTokenStore({ storage, prefix: 'kk' });

    storage.setItem('kk.cloud.session', '{broken');
    expect(store.getCloudSession()).toBeNull();
    expect(storage.getItem('kk.cloud.session')).toBeNull();

    storage.setItem('kk.cloud.session', JSON.stringify(localSession));
    expect(store.getCloudSession()).toBeNull();

    storage.setItem('kk.device.session', JSON.stringify({ token: 'x', deviceType: 'other' }));
    expect(store.getDeviceSession()).toBeNull();
  });

  it('clears all namespaced keys', () => {
    const storage = createMemoryStorage();
    const store = createTokenStore({ storage, prefix: 'kk.test' });
    store.setCloudSession(cloudSession);
    store.setLocalSession(localSession);
    store.setDeviceSession(deviceSession);
    store.clearAll();
    expect(store.getCloudSession()).toBeNull();
    expect(store.getLocalSession()).toBeNull();
    expect(store.getDeviceSession()).toBeNull();
  });

  it('falls back to in-memory storage when storage is null', () => {
    const store = createTokenStore({ storage: null });
    store.setLocalSession(localSession);
    expect(store.getLocalSession()).toEqual(localSession);
  });
});
