import type { KaraokeApi } from '../../shared/ipc';

declare global {
  interface Window {
    karaoke: KaraokeApi;
  }
}

export {};
