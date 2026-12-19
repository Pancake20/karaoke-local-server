import { app, Menu, ipcMain, session, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron';
import path from 'node:path';
import {
  IPC_CHANNELS,
  IPC_EVENTS,
  toPublicDevice,
  type AppStatus,
  type PairingResult,
  type ResetResult,
  type RoomSnapshot,
} from '../shared/ipc';
import type { SessionWarning, StoredDevice } from '../shared/types';
import { validatePairingSubmit, validateRendererReady } from '../shared/validation';
import { decideEndedAction } from './autoNext';
import { BackendClient, BackendError, describeBackendError } from './backendClient';
import { BrandingLogoStore } from './brandingLogo';
import { deleteDevice, loadDevice, saveDevice } from './deviceStore';
import { installAdblocker } from './adblock/install';
import { PlayerController } from './playerController';
import { createPlayerLog, type PlayerLog } from './playerLog';
import { PlayerView } from './playerView';
import { RoomController, parseHeartbeatInterval } from './roomController';
import { RoomWindow } from './window';

if (process.env.KARAOKE_USER_DATA) {
  app.setPath('userData', process.env.KARAOKE_USER_DATA);
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();

let roomWindow: RoomWindow | null = null;
let controller: RoomController | null = null;
let activeClient: BackendClient | null = null;
let playerView: PlayerView | null = null;
let playerController: PlayerController | null = null;
let playerLog: PlayerLog | null = null;
let playerPollTimer: ReturnType<typeof setInterval> | null = null;
let adblockStats: { blocked: number } | null = null;
let lastAdblockLogAt = 0;
let lastAdblockBlocked = -1;
let currentDevice: StoredDevice | null = null;
let deviceFilePath = '';
let lastSnapshot: RoomSnapshot | null = null;
let pairingInFlight = false;
let status: AppStatus = {
  devicePaired: false,
  device: null,
  connection: 'unpaired',
  realtime: 'disabled',
  error: null,
  pairingNotice: null,
  appVersion: app.getVersion(),
  isPackaged: app.isPackaged,
};

function publishStatus(): void {
  roomWindow?.send(IPC_EVENTS.Status, status);
}

function writePlayerLog(message: string): void {
  playerLog?.write(message);
}

/** Catat total blokir adblock ke log (maksimal tiap 30 detik, hanya bila berubah). */
function logAdblockStats(): void {
  const blocked = adblockStats?.blocked ?? 0;
  if (blocked === lastAdblockBlocked) return;
  const nowMs = Date.now();
  if (nowMs - lastAdblockLogAt < 30_000) return;
  lastAdblockLogAt = nowMs;
  lastAdblockBlocked = blocked;
  const message = `[adblock] total diblokir=${blocked}`;
  console.log(message);
  writePlayerLog(message);
}

function updateStatus(patch: Partial<AppStatus>): void {
  status = { ...status, ...patch };
  publishStatus();
}

function isTrustedSender(event: IpcMainInvokeEvent | IpcMainEvent): boolean {
  const wc = roomWindow?.webContents;
  if (!wc) return false;
  if (event.sender !== wc) return false;
  return Boolean(event.senderFrame && event.senderFrame === wc.mainFrame);
}

function createController(device: StoredDevice): RoomController {
  const client = new BackendClient({ baseUrl: device.serverUrl });
  activeClient = client;
  const brandingLogo = new BrandingLogoStore({
    client,
    onLog: (message) => writePlayerLog(`[branding] ${message}`),
  });
  const rt = new RoomController({
    client,
    device,
    pollIntervalMs: 15_000,
    heartbeatIntervalMs: parseHeartbeatInterval(process.env.KARAOKE_HEARTBEAT_SECONDS),
    getPlayerReport: () => playerController?.getPlaybackReport() ?? null,
    brandingLogo,
    onLog: (message) => writePlayerLog(`[room] ${message}`),
    onSnapshot: (snapshot) => {
      lastSnapshot = snapshot;
      roomWindow?.send(IPC_EVENTS.RoomState, snapshot);
      playerController?.applySnapshot(snapshot);
    },
    onConnection: (connection, error) => {
      updateStatus({ connection, error });
    },
    onRealtime: (realtime) => {
      updateStatus({ realtime });
    },
    onWarning: (warning: SessionWarning) => {
      roomWindow?.send(IPC_EVENTS.SessionWarning, warning);
    },
  });
  return rt;
}

function startRoom(device: StoredDevice): void {
  currentDevice = device;
  lastSnapshot = null;
  console.log(`[room] mulai room="${device.roomName}" site="${device.siteName}"`);
  writePlayerLog(`[room] mulai room="${device.roomName}" site="${device.siteName}"`);
  playerController?.reset();
  playerView?.clear();
  if (controller) {
    controller.stop();
    controller = null;
  }
  activeClient = null;
  controller = createController(device);
  status = {
    ...status,
    devicePaired: true,
    device: toPublicDevice(device),
    connection: 'connecting',
    realtime: 'disabled',
    error: null,
    pairingNotice: null,
  };
  publishStatus();
  controller.start();
}

async function handlePlayerEnded(videoId: string | null, positionSeconds: number): Promise<void> {
  const device = currentDevice;
  const client = activeClient;
  if (!device || !client) return;
  const action = decideEndedAction(lastSnapshot?.state ?? null, videoId, positionSeconds);
  if (action.kind === 'ignore') return;
  console.log(
    `[player] ended video=${videoId ?? '-'} pos=${Math.floor(positionSeconds)} aksi=${action.kind}`,
  );
  try {
    if (action.kind === 'skip') {
      await client.sendPlaybackCommand(device.deviceToken, { action: 'skip' });
    } else {
      await client.reportPlaybackState(device.deviceToken, {
        status: 'ended',
        positionSeconds: action.positionSeconds,
        videoId: action.videoId,
      });
    }
    await controller?.refresh('manual');
  } catch (error) {
    console.log(`[player] gagal memproses ENDED: ${describeBackendError(error)}`);
  }
}

async function handlePairingSubmit(raw: unknown): Promise<PairingResult> {
  const validated = validatePairingSubmit(raw);
  if (!validated.ok) return { ok: false, message: validated.message };
  if (pairingInFlight) return { ok: false, message: 'Proses pairing sedang berjalan.' };
  pairingInFlight = true;
  try {
    const client = new BackendClient({ baseUrl: validated.value.serverUrl });
    const paired = await client.pair(validated.value.pairingCode);
    const record: StoredDevice = {
      serverUrl: client.baseUrl,
      deviceToken: paired.deviceToken,
      deviceType: 'room_client',
      roomId: paired.roomId,
      roomName: paired.roomName,
      siteName: paired.siteName,
      pairedAt: new Date().toISOString(),
    };
    await saveDevice(deviceFilePath, record);
    startRoom(record);
    console.log(`[pairing] berhasil room="${record.roomName}" site="${record.siteName}"`);
    return { ok: true };
  } catch (error) {
    const message = describeBackendError(error);
    console.log(`[pairing] gagal: ${message}`);
    return { ok: false, message };
  } finally {
    pairingInFlight = false;
  }
}

async function handleResetDevice(): Promise<ResetResult> {
  try {
    await deleteDevice(deviceFilePath);
  } catch (error) {
    return {
      ok: false,
      message: `Gagal menghapus data pairing: ${error instanceof Error ? error.message : 'unknown'}`,
    };
  }
  if (controller) {
    controller.stop();
    controller = null;
  }
  activeClient = null;
  currentDevice = null;
  lastSnapshot = null;
  playerController?.reset();
  playerView?.clear();
  status = {
    ...status,
    devicePaired: false,
    device: null,
    connection: 'unpaired',
    realtime: 'disabled',
    error: null,
    pairingNotice: null,
  };
  publishStatus();
  console.log('[device] pairing direset; device.json dihapus');
  writePlayerLog('[device] pairing direset; device.json dihapus');
  return { ok: true };
}

function registerIpcHandlers(): void {
  ipcMain.handle(IPC_CHANNELS.GetStatus, (event) => {
    if (!isTrustedSender(event)) throw new Error('unauthorized');
    return status;
  });

  ipcMain.handle(IPC_CHANNELS.SubmitPairing, async (event, payload: unknown) => {
    if (!isTrustedSender(event)) return { ok: false, message: 'Pengirim tidak sah.' } satisfies PairingResult;
    return handlePairingSubmit(payload);
  });

  ipcMain.handle(IPC_CHANNELS.ResetDevice, async (event) => {
    if (!isTrustedSender(event)) return { ok: false, message: 'Pengirim tidak sah.' } satisfies ResetResult;
    return handleResetDevice();
  });

  ipcMain.handle(IPC_CHANNELS.RefreshRoomState, async (event) => {
    if (!isTrustedSender(event)) return;
    await controller?.refresh('manual');
  });

  ipcMain.handle(IPC_CHANNELS.GetRoomSnapshot, (event) => {
    if (!isTrustedSender(event)) throw new Error('unauthorized');
    return lastSnapshot;
  });

  ipcMain.on(IPC_CHANNELS.RendererReady, (event, payload: unknown) => {
    if (!isTrustedSender(event)) return;
    const validated = validateRendererReady(payload);
    if (!validated.ok) return;
    console.log(`[renderer] layar ${validated.value.mode} siap`);
    publishStatus();
    if (lastSnapshot) roomWindow?.send(IPC_EVENTS.RoomState, lastSnapshot);
  });
}

function installSessionGuards(): void {
  session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => {
    callback(false);
  });
  session.defaultSession.setPermissionCheckHandler(() => false);
  session.defaultSession.on('will-download', (event) => {
    console.log('[session] unduhan diblokir');
    event.preventDefault();
  });
}

async function boot(): Promise<void> {
  const isProduction = app.isPackaged;
  const windowed = process.env.KARAOKE_WINDOWED === '1';
  const userData = app.getPath('userData');
  deviceFilePath = path.join(userData, 'device.json');
  playerLog = createPlayerLog({ directory: path.join(userData, 'logs') });

  console.log(`[boot] versi=${app.getVersion()} packaged=${isProduction} userData=${userData}`);
  writePlayerLog(
    `[boot] versi=${app.getVersion()} packaged=${isProduction} userData=${userData} log=${playerLog.filePath()}`,
  );

  Menu.setApplicationMenu(null);
  installSessionGuards();
  adblockStats = installAdblocker(session.defaultSession).stats;

  status = {
    devicePaired: false,
    device: null,
    connection: 'unpaired',
    realtime: 'disabled',
    error: null,
    pairingNotice: null,
    appVersion: app.getVersion(),
    isPackaged: isProduction,
  };

  const loaded = await loadDevice(deviceFilePath);
  let device: StoredDevice | null = null;
  if (loaded.kind === 'valid') {
    device = loaded.device;
    console.log(`[device] terpasang room="${device.roomName}" site="${device.siteName}"`);
  } else if (loaded.kind === 'corrupt') {
    status.pairingNotice =
      'Data pairing perangkat rusak atau tidak lengkap. Silakan pasangkan ulang perangkat ini.';
    console.log(`[device] device.json rusak (${loaded.reason}); kembali ke layar pairing`);
  } else {
    console.log('[device] belum dipasangkan; menampilkan layar pairing');
  }

  const view = new PlayerView({
    isProduction,
    playerHtmlPath: path.join(__dirname, '../renderer/player.html'),
    confirmQuit: () => roomWindow?.confirmQuit(),
    confirmResetPairing: () => void roomWindow?.confirmResetPairing(),
    onLog: (message) => writePlayerLog(`[player] ${message}`),
  });
  playerView = view;
  playerController = new PlayerController({
    execute: (script) => view.execute(script),
    resolveSource: async (videoId) => {
      const device = currentDevice;
      const client = activeClient;
      if (!device || !client) {
        throw new BackendError('network', 'Local Server belum terhubung.');
      }
      const source = await client.fetchPlaybackSource(device.deviceToken, videoId);
      return {
        videoId,
        url: source.streamUrl,
        mimeType: source.mimeType,
        expiresAt: source.expiresAt,
      };
    },
    onEnded: (videoId, position) => {
      void handlePlayerEnded(videoId, position);
    },
    onPlaybackSignal: (report) => {
      controller?.reportPlaybackNow(report);
    },
    onError: (error) => {
      if (error) {
        const message = `[player] error code=${error.code} video=${error.videoId ?? '-'} pesan="${error.message}"`;
        console.log(message);
        writePlayerLog(message);
      } else {
        console.log('[player] error dibersihkan');
        writePlayerLog('[player] error dibersihkan');
      }
      roomWindow?.send(IPC_EVENTS.PlayerError, error);
    },
    onLog: (message) => writePlayerLog(`[player] ${message}`),
  });

  const preloadPath = path.join(__dirname, '../preload/index.js');
  const rendererHtmlPath = path.join(__dirname, '../renderer/index.html');
  roomWindow = new RoomWindow({
    preloadPath,
    rendererHtmlPath,
    devRendererUrl: process.env.KARAOKE_RENDERER_URL,
    isProduction,
    windowed,
    playerView: view.view,
    onResetPairing: async () => {
      await handleResetDevice();
    },
  });
  registerIpcHandlers();
  roomWindow.create();
  playerPollTimer = setInterval(() => {
    void playerController?.pollOnce();
    logAdblockStats();
  }, 1_000);

  if (device) {
    startRoom(device);
  } else {
    publishStatus();
  }

  app.on('activate', () => {
    if (!roomWindow?.window) {
      roomWindow?.create();
    }
  });
}

if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
  app.commandLine.appendSwitch('disable-pinch');

  app.on('second-instance', () => {
    roomWindow?.focus();
  });

  app.on('web-contents-created', (_event, contents) => {
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
    contents.on('will-attach-webview', (event) => {
      event.preventDefault();
    });
  });

  app.on('before-quit', () => {
    if (playerPollTimer) {
      clearInterval(playerPollTimer);
      playerPollTimer = null;
    }
    playerController?.stop();
    playerController = null;
    if (controller) {
      controller.stop();
      controller = null;
    }
    activeClient = null;
    playerView?.destroy();
    playerView = null;
    roomWindow?.destroyForQuit();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });

  void app
    .whenReady()
    .then(boot)
    .catch((error: unknown) => {
      console.error(`[boot] fatal: ${error instanceof Error ? error.message : 'unknown'}`);
      app.quit();
    });
}
