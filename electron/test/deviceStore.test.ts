import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  DEVICE_FILE_NAME,
  deleteDevice,
  loadDevice,
  saveDevice,
  validateStoredDevice,
} from '../main/deviceStore';
import type { StoredDevice } from '../shared/types';

function makeDevice(overrides: Partial<StoredDevice> = {}): StoredDevice {
  return {
    serverUrl: 'http://localhost:8080',
    deviceToken: 'dev_token_abcdefghijklmnop',
    deviceType: 'room_client',
    roomId: 'room-uuid-1',
    roomName: 'Ruang 1',
    siteName: 'Karaoke Harmoni',
    pairedAt: '2026-12-17T08:00:00.000Z',
    ...overrides,
  };
}

describe('deviceStore', () => {
  let tmpDir: string;
  let userDataDir: string;
  let filePath: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'karaoke-device-test-'));
    userDataDir = path.join(tmpDir, 'Karaoke Room');
    filePath = path.join(userDataDir, DEVICE_FILE_NAME);
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('loadDevice mengembalikan missing bila berkas belum ada', async () => {
    await expect(loadDevice(filePath)).resolves.toEqual({ kind: 'missing' });
  });

  it('saveDevice menulis device.json mode 0600 dengan direktori 0700', async () => {
    const device = makeDevice();
    await saveDevice(filePath, device);

    const stat = await fs.stat(filePath);
    if (process.platform !== 'win32') {
      expect(stat.mode & 0o777).toBe(0o600);
      const dirStat = await fs.stat(userDataDir);
      expect(dirStat.mode & 0o777).toBe(0o700);
    }

    const raw = JSON.parse(await fs.readFile(filePath, 'utf8'));
    expect(raw.deviceToken).toBe(device.deviceToken);
    await expect(loadDevice(filePath)).resolves.toEqual({ kind: 'valid', device });
  });

  it('saveDevice menimpa berkas lama secara atomik tanpa sisa berkas tmp', async () => {
    await saveDevice(filePath, makeDevice({ roomName: 'Lama' }));
    await saveDevice(filePath, makeDevice({ roomName: 'Baru' }));

    const loaded = await loadDevice(filePath);
    expect(loaded.kind).toBe('valid');
    if (loaded.kind === 'valid') expect(loaded.device.roomName).toBe('Baru');

    const entries = await fs.readdir(userDataDir);
    expect(entries).toEqual([DEVICE_FILE_NAME]);
    if (process.platform !== 'win32') {
      const stat = await fs.stat(filePath);
      expect(stat.mode & 0o777).toBe(0o600);
    }
  });

  it('loadDevice melaporkan corrupt untuk JSON rusak', async () => {
    await fs.mkdir(userDataDir, { recursive: true });
    await fs.writeFile(filePath, '{bukan json', 'utf8');
    const loaded = await loadDevice(filePath);
    expect(loaded.kind).toBe('corrupt');
  });

  it('validateStoredDevice menolak field wajib yang hilang/lemah', () => {
    expect(validateStoredDevice(null).kind).toBe('corrupt');
    expect(validateStoredDevice([]).kind).toBe('corrupt');
    expect(validateStoredDevice(makeDevice({ deviceToken: 'pendek' })).kind).toBe('corrupt');
    expect(validateStoredDevice(makeDevice({ deviceToken: 'ada spasi di token 12345' })).kind).toBe(
      'corrupt',
    );
    expect(validateStoredDevice(makeDevice({ serverUrl: 'ftp://x' })).kind).toBe('corrupt');
    expect(validateStoredDevice(makeDevice({ roomId: '  ' })).kind).toBe('corrupt');
    expect(
      validateStoredDevice({ ...makeDevice(), deviceType: 'tablet' }).kind,
    ).toBe('corrupt');
  });

  it('deleteDevice menghapus berkas dan aman bila sudah tidak ada', async () => {
    await saveDevice(filePath, makeDevice());
    await deleteDevice(filePath);
    await expect(fs.stat(filePath)).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(deleteDevice(filePath)).resolves.toBeUndefined();
  });
});
