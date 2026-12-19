// Jembatan main process → elemen `<video id="player">` di halaman pemutar
// lokal (player.html). Semua nilai dimasukkan lewat JSON.stringify agar tidak
// ada injeksi.

import type { PlayerCommand } from '../shared/playback';

export type PlayerBridgeCommand =
  | Exclude<PlayerCommand, { type: 'clear' } | { type: 'load' }>
  | { type: 'load'; videoId: string; url: string; positionSeconds: number; autoplay: boolean }
  | { type: 'clear' };

export const PLAYER_STATE = {
  UNSTARTED: -1,
  ENDED: 0,
  PLAYING: 1,
  PAUSED: 2,
  BUFFERING: 3,
  CUED: 5,
} as const;

export interface PlayerSnapshot {
  ready: boolean;
  state: number | null;
  currentTime: number;
  duration: number;
  volume: number;
  videoId: string | null;
  errorCode: number | null;
  errorMessage: string | null;
}

export interface PlayerErrorMapping {
  code: number;
  message: string;
}

const VIDEO_REF = "document.getElementById('player')";

export function buildSnapshotScript(): string {
  return `(() => {
  const video = ${VIDEO_REF};
  if (!video || typeof video.readyState !== 'number' || typeof video.pause !== 'function') {
    return { ready: false };
  }
  const safeNumber = (fn, fallback) => {
    try {
      const value = fn();
      return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
    } catch (error) {
      return fallback;
    }
  };
  const currentSrc = typeof video.currentSrc === 'string' ? video.currentSrc : '';
  const hasSource = Boolean(currentSrc) || Boolean(video.getAttribute('src'));
  const readyState = video.readyState;
  const ended = video.ended === true;
  const paused = video.paused === true;
  let state = 5;
  if (hasSource) {
    if (ended) state = 0;
    else if (paused) state = 2;
    else if (readyState >= 3) state = 1;
    else state = 3;
  }
  const mediaError = video.error && typeof video.error.code === 'number' ? video.error : null;
  return {
    ready: readyState >= 1 && Boolean(currentSrc),
    state,
    currentTime: safeNumber(() => video.currentTime, 0),
    duration: safeNumber(() => video.duration, 0),
    volume: safeNumber(() => video.volume, 1),
    videoId:
      video.dataset && typeof video.dataset.videoId === 'string' && video.dataset.videoId
        ? video.dataset.videoId
        : null,
    errorCode: mediaError ? mediaError.code : null,
    errorMessage:
      mediaError && typeof mediaError.message === 'string' && mediaError.message
        ? mediaError.message.slice(0, 400)
        : null,
  };
})()`;
}

export function buildCommandScript(command: PlayerBridgeCommand): string {
  const setup = `const video = ${VIDEO_REF}; if (!video) return false;`;
  switch (command.type) {
    case 'load': {
      const videoId = JSON.stringify(command.videoId);
      const url = JSON.stringify(command.url);
      const start = Math.max(0, Math.floor(command.positionSeconds));
      const autoplay = command.autoplay ? 'true' : 'false';
      return `(() => {
  const video = ${VIDEO_REF};
  if (!video) return false;
  try { video.pause(); } catch (error) {}
  const token = String((Number(video.dataset.loadToken) || 0) + 1);
  video.dataset.loadToken = token;
  video.dataset.videoId = ${videoId};
  video.src = ${url};
  const onMeta = () => {
    video.removeEventListener('loadedmetadata', onMeta);
    if (video.dataset.loadToken !== token) return;
    const start = ${start};
    if (start > 0) {
      let target = start;
      try {
        if (isFinite(video.duration) && video.duration > 0) {
          target = Math.min(start, Math.max(0, video.duration - 0.25));
        }
        video.currentTime = target;
      } catch (error) {}
    }
    if (${autoplay}) {
      try {
        const result = video.play();
        if (result && typeof result.catch === 'function') result.catch(() => {});
      } catch (error) {}
    }
  };
  video.addEventListener('loadedmetadata', onMeta);
  video.load();
  return true;
})()`;
    }
    case 'play':
      return `(() => { ${setup}
  try {
    const result = video.play();
    if (result && typeof result.catch === 'function') result.catch(() => {});
  } catch (error) {}
  return true;
})()`;
    case 'pause':
      return `(() => { ${setup}
  try { video.pause(); } catch (error) {}
  return true;
})()`;
    case 'seek': {
      const seconds = Math.max(0, Math.floor(command.positionSeconds));
      return `(() => { ${setup}
  try { video.currentTime = ${seconds}; } catch (error) {}
  return true;
})()`;
    }
    case 'volume': {
      const volume = Math.min(100, Math.max(0, Math.round(command.volume))) / 100;
      return `(() => { ${setup}
  try { video.volume = ${volume}; video.muted = false; } catch (error) {}
  return true;
})()`;
    }
    case 'clear':
      return `(() => { ${setup}
  try { video.pause(); } catch (error) {}
  try { video.removeAttribute('src'); } catch (error) {}
  try { if (video.dataset) delete video.dataset.videoId; } catch (error) {}
  try { video.load(); } catch (error) {}
  return true;
})()`;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function finiteNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export function parsePlayerSnapshot(raw: unknown): PlayerSnapshot | null {
  if (!isRecord(raw)) return null;
  const videoId = typeof raw.videoId === 'string' && raw.videoId ? raw.videoId : null;
  const errorCode =
    typeof raw.errorCode === 'number' && Number.isFinite(raw.errorCode) ? raw.errorCode : null;
  const errorMessage =
    typeof raw.errorMessage === 'string' && raw.errorMessage.trim()
      ? raw.errorMessage.trim().slice(0, 400)
      : null;
  if (raw.ready !== true) {
    return {
      ready: false,
      state: null,
      currentTime: 0,
      duration: 0,
      volume: 1,
      videoId,
      errorCode,
      errorMessage,
    };
  }
  const state = typeof raw.state === 'number' && Number.isFinite(raw.state) ? raw.state : null;
  return {
    ready: true,
    state,
    currentTime: Math.max(0, finiteNumber(raw.currentTime)),
    duration: Math.max(0, finiteNumber(raw.duration)),
    volume: Math.min(1, Math.max(0, finiteNumber(raw.volume, 1))),
    videoId,
    errorCode,
    errorMessage,
  };
}

/**
 * Memetakan `MediaError.code` elemen `<video>` ke pesan Indonesia yang jelas.
 * Kode 1 (MEDIA_ERR_ABORTED, biasanya karena ganti sumber) bukan error lagu.
 */
export function mapMediaError(code: number | null): PlayerErrorMapping | null {
  if (code === 2) {
    return { code: 2, message: 'Koneksi ke sumber video terputus saat memutar.' };
  }
  if (code === 3) {
    return { code: 3, message: 'Video gagal didekode oleh pemutar (berkas rusak atau tidak didukung).' };
  }
  if (code === 4) {
    return { code: 4, message: 'Format video tidak didukung oleh pemutar.' };
  }
  return null;
}
