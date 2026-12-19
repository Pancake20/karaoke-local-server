import { WebContentsView, type WebContents } from 'electron';
import { pathToFileURL } from 'node:url';
import { isAllowedPlayerPageUrl } from '../shared/youtube';
import { installKioskGuards } from './guards';
import { buildCommandScript } from './playerBridge';
import { buildPlayerWebPreferences } from './playerSecurity';

export interface PlayerViewOptions {
  isProduction: boolean;
  /** Path absolut ke `dist/renderer/player.html` (halaman pemutar lokal). */
  playerHtmlPath: string;
  confirmQuit: () => void;
  confirmResetPairing: () => void;
  onLog?: (message: string) => void;
}

/**
 * View Chromium yang memuat halaman pemutar lokal (`player.html`). Tidak
 * memakai preload/Node; kontrol hanya lewat executeJavaScript dari main
 * process. Halaman tidak pernah bernavigasi ke internet.
 */
export class PlayerView {
  readonly view: WebContentsView;
  private readonly opts: PlayerViewOptions;
  private readonly playerUrl: string;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(options: PlayerViewOptions) {
    this.opts = options;
    this.playerUrl = pathToFileURL(options.playerHtmlPath).toString();
    this.view = new WebContentsView({
      webPreferences: buildPlayerWebPreferences(options.isProduction),
    });
    this.view.setBackgroundColor('#000000');

    const contents = this.view.webContents;
    contents.setAudioMuted(false);

    installKioskGuards(contents, {
      isProduction: options.isProduction,
      isAllowedNavigation: (url) => isAllowedPlayerPageUrl(url, this.playerUrl),
      confirmQuit: options.confirmQuit,
      confirmResetPairing: options.confirmResetPairing,
    });

    contents.on('did-finish-load', () => {
      this.log('muat pemutar');
    });
    contents.on('render-process-gone', (_event, details) => {
      this.log(`renderer berhenti (${details.reason}), muat ulang 1,5 dtk`);
      this.scheduleReload();
    });
    contents.on('unresponsive', () => {
      this.log('tidak responsif, muat ulang 1,5 dtk');
      this.scheduleReload();
    });
    contents.on('did-fail-load', (_event, code, description, url, isMainFrame) => {
      if (!isMainFrame) return;
      this.log(`gagal memuat (${code}) ${description} ${url.slice(0, 200)}`);
      this.scheduleReload();
    });

    this.loadPlayer();
  }

  get webContents(): WebContents {
    return this.view.webContents;
  }

  /** Hentikan pemutaran dan kosongkan elemen `<video>` (tanpa navigasi). */
  clear(): void {
    this.log('kosongkan view');
    if (this.view.webContents.isDestroyed()) return;
    void this.view.webContents
      .executeJavaScript(buildCommandScript({ type: 'clear' }), true)
      .catch(() => undefined);
  }

  execute(script: string): Promise<unknown> {
    return this.view.webContents.executeJavaScript(script, true);
  }

  reload(): void {
    if (this.view.webContents.isDestroyed()) return;
    this.loadPlayer();
  }

  destroy(): void {
    this.cancelScheduledReload();
    if (!this.view.webContents.isDestroyed()) {
      this.view.webContents.close();
    }
  }

  private loadPlayer(): void {
    if (this.view.webContents.isDestroyed()) return;
    this.log(`muat halaman pemutar ${this.opts.playerHtmlPath}`);
    void this.view.webContents.loadFile(this.opts.playerHtmlPath).catch((error: unknown) => {
      this.log(`gagal memuat: ${error instanceof Error ? error.message : 'unknown error'}`);
    });
  }

  private cancelScheduledReload(): void {
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }

  private scheduleReload(): void {
    if (this.retryTimer || this.view.webContents.isDestroyed()) return;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (this.view.webContents.isDestroyed()) return;
      this.loadPlayer();
    }, 1_500);
  }

  private log(message: string): void {
    console.log(`[player] ${message}`);
    this.opts.onLog?.(message);
  }
}
