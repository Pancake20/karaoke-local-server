import { BaseWindow, WebContentsView, app, dialog, type WebContents } from 'electron';
import { pathToFileURL } from 'node:url';
import { installKioskGuards } from './guards';
import { planKioskReassert } from './kiosk';

export interface RoomWindowOptions {
  preloadPath: string;
  rendererHtmlPath: string;
  devRendererUrl?: string;
  isProduction: boolean;
  windowed?: boolean;
  playerView: WebContentsView;
  onResetPairing: () => Promise<void> | void;
}

/**
 * Jendela kiosk dengan dua view: view pemutar YouTube di bawah (dikelola
 * PlayerView) dan view UI lokal transparan di atasnya.
 */
export class RoomWindow {
  private win: BaseWindow | null = null;
  private uiView: WebContentsView | null = null;
  private allowClose = false;
  private lastKioskReassertAt = Number.NEGATIVE_INFINITY;
  private readonly options: RoomWindowOptions;

  constructor(options: RoomWindowOptions) {
    this.options = options;
  }

  get window(): BaseWindow | null {
    return this.win;
  }

  get webContents(): WebContents | null {
    return this.uiView?.webContents ?? null;
  }

  create(): BaseWindow {
    const { options } = this;
    const windowed = Boolean(options.windowed);
    const win = new BaseWindow({
      width: 1280,
      height: 720,
      minWidth: 800,
      minHeight: 600,
      backgroundColor: '#000000',
      show: false,
      frame: windowed || !options.isProduction,
      autoHideMenuBar: true,
      kiosk: !windowed && options.isProduction,
    });
    this.win = win;
    this.allowClose = false;
    this.lastKioskReassertAt = Number.NEGATIVE_INFINITY;

    const uiView = new WebContentsView({
      webPreferences: {
        preload: options.preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        nodeIntegrationInWorker: false,
        nodeIntegrationInSubFrames: false,
        sandbox: true,
        spellcheck: false,
        devTools: !options.isProduction,
        webSecurity: true,
        backgroundThrottling: false,
      },
    });
    this.uiView = uiView;
    uiView.setBackgroundColor('#00000000');

    win.contentView.addChildView(options.playerView);
    win.contentView.addChildView(uiView);

    this.layout();
    win.on('resize', () => this.layout());
    win.on('enter-full-screen', () => this.layout());
    win.on('leave-full-screen', () => {
      this.layout();
      this.reassertKiosk(win, windowed);
    });

    this.installGuards(uiView);

    let shown = false;
    const showWindow = () => {
      if (shown || win.isDestroyed()) return;
      shown = true;
      win.show();
      if (!windowed && options.isProduction) {
        win.setKiosk(true);
      }
      win.focus();
    };
    uiView.webContents.once('did-finish-load', showWindow);
    const showTimer = setTimeout(showWindow, 5_000);

    win.on('close', (event) => {
      if (!this.allowClose) {
        event.preventDefault();
      }
    });

    win.on('closed', () => {
      clearTimeout(showTimer);
      if (this.win === win) {
        this.win = null;
        this.uiView = null;
      }
    });

    uiView.webContents.on('leave-html-full-screen', () => {
      this.reassertKiosk(win, windowed);
    });

    options.playerView.webContents.on('enter-html-full-screen', () => {
      this.layout();
    });
    options.playerView.webContents.on('leave-html-full-screen', () => {
      this.layout();
      this.reassertKiosk(win, windowed);
    });

    uiView.webContents.on('render-process-gone', (_event, details) => {
      console.log(`[window] renderer UI berhenti: ${details.reason}`);
      if (this.allowClose) return;
      setTimeout(() => {
        if (this.uiView === uiView && !win.isDestroyed()) {
          uiView.webContents.reload();
        }
      }, 1_500);
    });

    uiView.webContents.on('unresponsive', () => {
      console.log('[window] renderer UI tidak responsif, reload');
      if (!win.isDestroyed()) uiView.webContents.reload();
    });

    uiView.webContents.on(
      'did-fail-load',
      (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
        if (!isMainFrame) return;
        console.log(`[window] gagal memuat (${errorCode}) ${errorDescription} ${validatedURL}`);
        if (this.allowClose) return;
        setTimeout(() => {
          if (this.uiView === uiView && !win.isDestroyed()) void this.load(uiView);
        }, 1_500);
      },
    );

    void this.load(uiView);
    return win;
  }

  private layout(): void {
    const win = this.win;
    if (!win || win.isDestroyed()) return;
    const { width, height } = win.getContentBounds();
    const bounds = { x: 0, y: 0, width, height };
    this.options.playerView.setBounds(bounds);
    this.uiView?.setBounds(bounds);
  }

  private reassertKiosk(win: BaseWindow, windowed: boolean): void {
    if (windowed || !this.options.isProduction || this.allowClose || win.isDestroyed()) return;
    const now = Date.now();
    const plan = planKioskReassert(win, now, this.lastKioskReassertAt);
    if (!plan) return;
    this.lastKioskReassertAt = now;
    if (plan.setKiosk) win.setKiosk(true);
    if (plan.setFullScreen) win.setFullScreen(true);
  }

  private async load(uiView: WebContentsView): Promise<void> {
    if (uiView.webContents.isDestroyed()) return;
    try {
      if (this.options.devRendererUrl) {
        await uiView.webContents.loadURL(this.options.devRendererUrl);
      } else {
        await uiView.webContents.loadFile(this.options.rendererHtmlPath);
      }
    } catch (error) {
      console.log(
        `[window] gagal memuat UI: ${error instanceof Error ? error.message : 'unknown error'}`,
      );
    }
  }

  private installGuards(uiView: WebContentsView): void {
    const allowedDevOrigin = this.options.devRendererUrl
      ? new URL(this.options.devRendererUrl).origin
      : null;
    const allowedFileUrl = pathToFileURL(this.options.rendererHtmlPath).toString();

    const isAllowedNavigation = (url: string): boolean => {
      if (allowedDevOrigin) {
        try {
          return new URL(url).origin === allowedDevOrigin;
        } catch {
          return false;
        }
      }
      return url === allowedFileUrl || url.startsWith(`${allowedFileUrl}#`);
    };

    installKioskGuards(uiView.webContents, {
      isProduction: this.options.isProduction,
      isAllowedNavigation,
      confirmQuit: () => this.confirmQuit(),
      confirmResetPairing: () => void this.confirmResetPairing(),
    });
  }

  confirmQuit(): void {
    const win = this.win;
    const messageOptions = {
      type: 'question' as const,
      buttons: ['Batal', 'Keluar'],
      defaultId: 0,
      cancelId: 0,
      title: 'Keluar dari Karaoke Room',
      message: 'Keluar dari aplikasi Room Client?',
      detail: 'Hanya teknisi yang seharusnya melakukan ini.',
    };
    const choice =
      win && !win.isDestroyed()
        ? dialog.showMessageBoxSync(win, messageOptions)
        : dialog.showMessageBoxSync(messageOptions);
    if (choice === 1) {
      this.allowClose = true;
      app.quit();
    }
  }

  async confirmResetPairing(): Promise<void> {
    const win = this.win;
    const messageOptions = {
      type: 'warning' as const,
      buttons: ['Batal', 'Reset Pairing'],
      defaultId: 0,
      cancelId: 0,
      title: 'Reset Pairing',
      message: 'Hapus data pairing perangkat ini?',
      detail: 'Token perangkat akan dihapus dan aplikasi kembali ke layar pairing.',
    };
    const choice =
      win && !win.isDestroyed()
        ? dialog.showMessageBoxSync(win, messageOptions)
        : dialog.showMessageBoxSync(messageOptions);
    if (choice === 1) {
      await this.options.onResetPairing();
    }
  }

  focus(): void {
    if (!this.win || this.win.isDestroyed()) return;
    if (this.win.isMinimized()) this.win.restore();
    this.win.show();
    this.win.focus();
  }

  send(channel: string, payload: unknown): void {
    if (!this.uiView || this.uiView.webContents.isDestroyed()) return;
    this.uiView.webContents.send(channel, payload);
  }

  reload(): void {
    if (this.uiView && !this.uiView.webContents.isDestroyed()) this.uiView.webContents.reload();
  }

  destroyForQuit(): void {
    this.allowClose = true;
    if (this.win && !this.win.isDestroyed()) this.win.destroy();
    this.win = null;
    this.uiView = null;
  }
}
