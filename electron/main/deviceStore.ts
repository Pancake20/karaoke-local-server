import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { StoredDevice } from '../shared/types';
import { normalizeServerUrl } from '../shared/validation';

export const DEVICE_FILE_NAME = 'device.json';

export type LoadDeviceResult =
  | { kind: 'missing' }
  | { kind: 'valid'; device: StoredDevice }
  | { kind: 'corrupt'; reason: string };

export function validateStoredDevice(raw: unknown): LoadDeviceResult {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { kind: 'corrupt', reason: 'bukan objek JSON' };
  }
  const record = raw as Record<string, unknown>;
  const url = normalizeServerUrl(record.serverUrl);
  if (!url.ok) return { kind: 'corrupt', reason: 'serverUrl tidak valid' };
  const token = record.deviceToken;
  if (typeof token !== 'string' || token.length < 16 || /\s/.test(token)) {
    return { kind: 'corrupt', reason: 'deviceToken tidak valid' };
  }
  const roomId = record.roomId;
  if (typeof roomId !== 'string' || roomId.trim().length === 0) {
    return { kind: 'corrupt', reason: 'roomId tidak valid' };
  }
  if (record.deviceType !== 'room_client') {
    return { kind: 'corrupt', reason: 'deviceType tidak valid' };
  }
  const device: StoredDevice = {
    serverUrl: url.value,
    deviceToken: token,
    deviceType: 'room_client',
    roomId: roomId.trim(),
    roomName: typeof record.roomName === 'string' ? record.roomName : '',
    siteName: typeof record.siteName === 'string' ? record.siteName : '',
    pairedAt:
      typeof record.pairedAt === 'string' && record.pairedAt
        ? record.pairedAt
        : new Date(0).toISOString(),
  };
  return { kind: 'valid', device };
}

export async function loadDevice(filePath: string): Promise<LoadDeviceResult> {
  let text: string;
  try {
    text = await fs.readFile(filePath, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return { kind: 'missing' };
    }
    return { kind: 'corrupt', reason: 'berkas tidak dapat dibaca' };
  }
  try {
    return validateStoredDevice(JSON.parse(text));
  } catch {
    return { kind: 'corrupt', reason: 'JSON rusak' };
  }
}

export async function saveDevice(filePath: string, device: StoredDevice): Promise<void> {
  const dir = path.dirname(filePath);
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  const payload = `${JSON.stringify(device, null, 2)}\n`;
  let handle: Awaited<ReturnType<typeof fs.open>> | null = null;
  try {
    handle = await fs.open(tmpPath, 'wx', 0o600);
    await handle.writeFile(payload, 'utf8');
    await handle.sync();
    await handle.close();
    handle = null;
    await fs.chmod(tmpPath, 0o600);
    await fs.rename(tmpPath, filePath);
    await fs.chmod(filePath, 0o600);
  } catch (error) {
    if (handle) {
      try {
        await handle.close();
      } catch {
        /* ignore */
      }
    }
    try {
      await fs.rm(tmpPath, { force: true });
    } catch {
      /* ignore */
    }
    throw error;
  }
}

export async function deleteDevice(filePath: string): Promise<void> {
  try {
    await fs.rm(filePath, { force: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}
