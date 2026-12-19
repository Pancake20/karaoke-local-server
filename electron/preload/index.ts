import { contextBridge, ipcRenderer } from 'electron';
import {
  IPC_CHANNELS,
  IPC_EVENTS,
  type AppStatus,
  type KaraokeApi,
  type PairingInput,
  type PlayerErrorReport,
  type RendererReadyReport,
  type RoomSnapshot,
} from '../shared/ipc';
import type { SessionWarning } from '../shared/types';

function subscribe<T>(channel: string, listener: (payload: T) => void): () => void {
  const wrapped = (_event: unknown, payload: T) => {
    listener(payload);
  };
  ipcRenderer.on(channel, wrapped);
  return () => {
    ipcRenderer.removeListener(channel, wrapped);
  };
}

const api: KaraokeApi = {
  getStatus: () => ipcRenderer.invoke(IPC_CHANNELS.GetStatus) as Promise<AppStatus>,
  submitPairing: (input: PairingInput) => ipcRenderer.invoke(IPC_CHANNELS.SubmitPairing, input),
  resetDevice: () => ipcRenderer.invoke(IPC_CHANNELS.ResetDevice),
  refreshRoomState: () => ipcRenderer.invoke(IPC_CHANNELS.RefreshRoomState),
  getRoomSnapshot: () => ipcRenderer.invoke(IPC_CHANNELS.GetRoomSnapshot) as Promise<RoomSnapshot | null>,
  reportRendererReady: (report: RendererReadyReport) => {
    ipcRenderer.send(IPC_CHANNELS.RendererReady, report);
  },
  onStatus: (listener) => subscribe<AppStatus>(IPC_EVENTS.Status, listener),
  onRoomState: (listener) => subscribe<RoomSnapshot>(IPC_EVENTS.RoomState, listener),
  onSessionWarning: (listener) => subscribe<SessionWarning>(IPC_EVENTS.SessionWarning, listener),
  onPlayerError: (listener) => subscribe<PlayerErrorReport | null>(IPC_EVENTS.PlayerError, listener),
};

contextBridge.exposeInMainWorld('karaoke', api);
