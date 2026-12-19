import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WebContentsView } from 'electron';

const electronMock = vi.hoisted(() => {
  type Listener = (...args: unknown[]) => void;

  class FakeWebContents {
    events = new Map<string, Listener[]>();
    destroyed = false;
    sent: Array<{ channel: string; payload: unknown }> = [];

    isDestroyed(): boolean {
      return this.destroyed;
    }

    loadFile(_path: string): Promise<void> {
      return Promise.resolve();
    }

    loadURL(_url: string): Promise<void> {
      return Promise.resolve();
    }

    reload(): void {}

    send(channel: string, payload: unknown): void {
      this.sent.push({ channel, payload });
    }

    setWindowOpenHandler(_handler: unknown): void {}

    closeDevTools(): void {}

    on(event: string, listener: Listener): this {
      const listeners = this.events.get(event) ?? [];
      listeners.push(listener);
      this.events.set(event, listeners);
      return this;
    }

    once(event: string, listener: Listener): this {
      const wrapped: Listener = (...args) => {
        this.removeListener(event, wrapped);
        listener(...args);
      };
      return this.on(event, wrapped);
    }

    removeListener(event: string, listener: Listener): void {
      const listeners = this.events.get(event) ?? [];
      this.events.set(
        event,
        listeners.filter((entry) => entry !== listener),
      );
    }

    emit(event: string, ...args: unknown[]): void {
      for (const listener of [...(this.events.get(event) ?? [])]) listener(...args);
    }
  }

  class FakeWebContentsView {
    static instances: FakeWebContentsView[] = [];
    webContents = new FakeWebContents();
    setBoundsCalls: unknown[] = [];
    backgroundColor: string | null = null;

    constructor(options?: unknown) {
      void options;
      FakeWebContentsView.instances.push(this);
    }

    setBounds(bounds: unknown): void {
      this.setBoundsCalls.push(bounds);
    }

    setBackgroundColor(color: string): void {
      this.backgroundColor = color;
    }
  }

  class FakeBaseWindow {
    static instances: FakeBaseWindow[] = [];
    options: Record<string, unknown>;
    kiosk: boolean;
    fullscreen: boolean;
    destroyed = false;
    shown = false;
    focused = false;
    minimized = false;
    calls: Array<{ method: string; args: unknown[] }> = [];
    listeners = new Map<string, Listener[]>();
    children: unknown[] = [];
    contentView = {
      addChildView: (view: unknown) => {
        this.children.push(view);
      },
    };

    constructor(options: Record<string, unknown> = {}) {
      this.options = options;
      this.kiosk = Boolean(options.kiosk);
      this.fullscreen = Boolean(options.fullscreen);
      FakeBaseWindow.instances.push(this);
    }

    isDestroyed(): boolean {
      return this.destroyed;
    }

    isKiosk(): boolean {
      return this.kiosk;
    }

    isFullScreen(): boolean {
      return this.fullscreen;
    }

    setKiosk(value: boolean): void {
      this.kiosk = value;
      this.calls.push({ method: 'setKiosk', args: [value] });
    }

    setFullScreen(value: boolean): void {
      this.fullscreen = value;
      this.calls.push({ method: 'setFullScreen', args: [value] });
    }

    show(): void {
      this.shown = true;
    }

    focus(): void {
      this.focused = true;
    }

    isMinimized(): boolean {
      return this.minimized;
    }

    restore(): void {
      this.minimized = false;
    }

    getContentBounds(): { x: number; y: number; width: number; height: number } {
      return { x: 0, y: 0, width: 1280, height: 720 };
    }

    destroy(): void {
      this.destroyed = true;
      this.emit('closed');
    }

    on(event: string, listener: Listener): this {
      const listeners = this.listeners.get(event) ?? [];
      listeners.push(listener);
      this.listeners.set(event, listeners);
      return this;
    }

    emit(event: string, ...args: unknown[]): void {
      for (const listener of [...(this.listeners.get(event) ?? [])]) listener(...args);
    }
  }

  return {
    BaseWindow: FakeBaseWindow,
    WebContentsView: FakeWebContentsView,
    app: { quit: vi.fn() },
    dialog: { showMessageBoxSync: vi.fn(() => 0) },
  };
});

vi.mock('electron', () => ({
  BaseWindow: electronMock.BaseWindow,
  WebContentsView: electronMock.WebContentsView,
  app: electronMock.app,
  dialog: electronMock.dialog,
}));

import { RoomWindow, type RoomWindowOptions } from '../main/window';

function makeRoomWindow(overrides: Partial<RoomWindowOptions> = {}) {
  const playerView = new electronMock.WebContentsView();
  const uiViewIndex = electronMock.WebContentsView.instances.length;
  const roomWindow = new RoomWindow({
    preloadPath: '/tmp/preload.js',
    rendererHtmlPath: '/tmp/index.html',
    isProduction: true,
    playerView: playerView as unknown as WebContentsView,
    onResetPairing: vi.fn(),
    ...overrides,
  });
  const win = roomWindow.create();
  const uiView = electronMock.WebContentsView.instances[uiViewIndex];
  const baseWin = win as unknown as InstanceType<typeof electronMock.BaseWindow>;
  return { roomWindow, win, baseWin, playerView, uiView };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(100_000);
  electronMock.BaseWindow.instances.length = 0;
  electronMock.WebContentsView.instances.length = 0;
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('RoomWindow — mode kiosk', () => {
  it('produksi membuat BaseWindow dengan kiosk saja dan showWindow hanya setKiosk(true)', () => {
    const { baseWin, uiView } = makeRoomWindow();

    expect(baseWin.options).toMatchObject({ kiosk: true, frame: false });
    expect(baseWin.options.fullscreen).toBeUndefined();
    expect(baseWin.calls).toEqual([]);
    expect(baseWin.shown).toBe(false);

    uiView.webContents.emit('did-finish-load');
    expect(baseWin.shown).toBe(true);
    expect(baseWin.focused).toBe(true);
    expect(baseWin.calls).toEqual([{ method: 'setKiosk', args: [true] }]);
  });

  it('windowed atau non-produksi tidak memakai kiosk', () => {
    const windowed = makeRoomWindow({ windowed: true });
    expect(windowed.baseWin.options.kiosk).toBe(false);
    expect(windowed.baseWin.options.frame).toBe(true);
    expect(windowed.baseWin.options.fullscreen).toBeUndefined();

    electronMock.BaseWindow.instances.length = 0;
    electronMock.WebContentsView.instances.length = 0;
    const dev = makeRoomWindow({ isProduction: false });
    expect(dev.baseWin.options.kiosk).toBe(false);
    expect(dev.baseWin.options.frame).toBe(true);
  });

  it('pemulihan kiosk hanya memanggil setter yang menyimpang dan dibatasi cooldown', () => {
    const { win, baseWin, playerView, uiView } = makeRoomWindow();
    baseWin.kiosk = true;
    baseWin.fullscreen = true;
    baseWin.calls.length = 0;

    win.emit('leave-full-screen');
    expect(baseWin.calls).toEqual([]);

    baseWin.kiosk = false;
    win.emit('leave-full-screen');
    expect(baseWin.calls).toEqual([{ method: 'setKiosk', args: [true] }]);

    baseWin.calls.length = 0;
    baseWin.kiosk = false;
    baseWin.fullscreen = false;
    uiView.webContents.emit('leave-html-full-screen');
    expect(baseWin.calls).toEqual([]);

    vi.advanceTimersByTime(1_000);
    uiView.webContents.emit('leave-html-full-screen');
    expect(baseWin.calls).toEqual([
      { method: 'setKiosk', args: [true] },
      { method: 'setFullScreen', args: [true] },
    ]);

    baseWin.calls.length = 0;
    baseWin.kiosk = true;
    baseWin.fullscreen = true;
    playerView.setBoundsCalls.length = 0;
    playerView.webContents.emit('enter-html-full-screen');
    playerView.webContents.emit('leave-html-full-screen');
    expect(baseWin.calls).toEqual([]);
    expect(playerView.setBoundsCalls).toEqual([
      { x: 0, y: 0, width: 1280, height: 720 },
      { x: 0, y: 0, width: 1280, height: 720 },
    ]);
  });

  it('non-produksi tidak memulihkan kiosk saat event fullscreen keluar', () => {
    const { win, baseWin, uiView } = makeRoomWindow({ isProduction: false });
    baseWin.kiosk = false;
    baseWin.fullscreen = false;
    baseWin.calls.length = 0;

    win.emit('leave-full-screen');
    uiView.webContents.emit('leave-html-full-screen');
    expect(baseWin.calls).toEqual([]);
  });
});
