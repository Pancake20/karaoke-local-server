import { describe, expect, it, vi } from 'vitest';
import type { WebContents } from 'electron';
import { installKioskGuards } from '../main/guards';
import { buildPlayerWebPreferences } from '../main/playerSecurity';
import { isAllowedPlayerPageUrl } from '../shared/youtube';

const PLAYER_PAGE_URL = 'file:///opt/karaoke/dist/renderer/player.html';

type Listener = (...args: unknown[]) => void;

interface FakeDetails {
  url: string;
  isMainFrame: boolean;
  prevented: boolean;
  preventDefault(): void;
}

interface FakeEvent {
  prevented: boolean;
  preventDefault(): void;
}

function makeFakeWebContents() {
  const listeners = new Map<string, Listener[]>();
  let windowOpenHandler: ((details: { url: string }) => unknown) | null = null;
  let devToolsClosed = 0;

  const fake = {
    setWindowOpenHandler(fn: (details: { url: string }) => unknown) {
      windowOpenHandler = fn;
    },
    on(event: string, fn: Listener) {
      const list = listeners.get(event) ?? [];
      list.push(fn);
      listeners.set(event, list);
      return fake;
    },
    closeDevTools() {
      devToolsClosed += 1;
    },
    emit(event: string, ...args: unknown[]) {
      for (const fn of listeners.get(event) ?? []) fn(...args);
    },
    makeDetails(url: string, isMainFrame = true): FakeDetails {
      const details: FakeDetails = {
        url,
        isMainFrame,
        prevented: false,
        preventDefault() {
          details.prevented = true;
        },
      };
      return details;
    },
    makeEvent(): FakeEvent {
      const event: FakeEvent = {
        prevented: false,
        preventDefault() {
          event.prevented = true;
        },
      };
      return event;
    },
    openWindow(url: string) {
      return windowOpenHandler ? windowOpenHandler({ url }) : null;
    },
    get devToolsCloseCount() {
      return devToolsClosed;
    },
  };
  return fake;
}

function install(isProduction: boolean) {
  const fake = makeFakeWebContents();
  const confirmQuit = vi.fn();
  const confirmResetPairing = vi.fn();
  installKioskGuards(fake as unknown as WebContents, {
    isProduction,
    isAllowedNavigation: (url) => isAllowedPlayerPageUrl(url, PLAYER_PAGE_URL),
    confirmQuit,
    confirmResetPairing,
  });
  return { fake, confirmQuit, confirmResetPairing };
}

describe('installKioskGuards', () => {
  it('selalu menolak jendela baru', () => {
    const { fake } = install(true);
    expect(fake.openWindow('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toEqual({
      action: 'deny',
    });
    expect(fake.openWindow(PLAYER_PAGE_URL)).toEqual({ action: 'deny' });
    expect(fake.openWindow('https://evil.test')).toEqual({ action: 'deny' });
  });

  it('hanya mengizinkan player.html lokal dan about:blank di main frame', () => {
    const { fake } = install(true);

    const allowed = fake.makeDetails(PLAYER_PAGE_URL);
    fake.emit('will-navigate', allowed);
    expect(allowed.prevented).toBe(false);

    const blank = fake.makeDetails('about:blank');
    fake.emit('will-navigate', blank);
    expect(blank.prevented).toBe(false);

    const blocked = fake.makeDetails('https://evil.test/phish');
    fake.emit('will-navigate', blocked);
    expect(blocked.prevented).toBe(true);

    const youtube = fake.makeDetails('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    fake.emit('will-navigate', youtube);
    expect(youtube.prevented).toBe(true);

    const otherFile = fake.makeDetails('file:///etc/passwd');
    fake.emit('will-navigate', otherFile);
    expect(otherFile.prevented).toBe(true);

    const subframe = fake.makeDetails('https://evil.test/frame', false);
    fake.emit('will-navigate', subframe);
    expect(subframe.prevented).toBe(false);
  });

  it('memeriksa allowlist yang sama pada redirect', () => {
    const { fake } = install(true);

    const samePage = fake.makeDetails(PLAYER_PAGE_URL);
    fake.emit('will-redirect', samePage);
    expect(samePage.prevented).toBe(false);

    const consent = fake.makeDetails('https://consent.youtube.com/m?continue=x');
    fake.emit('will-redirect', consent);
    expect(consent.prevented).toBe(true);

    const blocked = fake.makeDetails('https://evil.test/redirect');
    fake.emit('will-redirect', blocked);
    expect(blocked.prevented).toBe(true);
  });

  it('memblokir webview dan context menu', () => {
    const { fake } = install(true);

    const webview = fake.makeEvent();
    fake.emit('will-attach-webview', webview, {}, {});
    expect(webview.prevented).toBe(true);

    const menu = fake.makeEvent();
    fake.emit('context-menu', menu, {});
    expect(menu.prevented).toBe(true);
  });

  it('menutup devtools yang dibuka di produksi, tidak di mode pengembangan', () => {
    const prod = install(true);
    prod.fake.emit('devtools-opened');
    expect(prod.fake.devToolsCloseCount).toBe(1);

    const dev = install(false);
    dev.fake.emit('devtools-opened');
    expect(dev.fake.devToolsCloseCount).toBe(0);
  });

  it('memetakan shortcut darurat dan blokir di produksi', () => {
    const { fake, confirmQuit, confirmResetPairing } = install(true);

    const quitKey = fake.makeEvent();
    fake.emit('before-input-event', quitKey, {
      type: 'keyDown',
      key: 'q',
      control: true,
      shift: true,
      alt: false,
      meta: false,
    });
    expect(quitKey.prevented).toBe(true);
    expect(confirmQuit).toHaveBeenCalledTimes(1);
    expect(confirmResetPairing).not.toHaveBeenCalled();

    const resetKey = fake.makeEvent();
    fake.emit('before-input-event', resetKey, {
      type: 'keyDown',
      key: 'r',
      control: true,
      shift: true,
      alt: false,
      meta: false,
    });
    expect(resetKey.prevented).toBe(true);
    expect(confirmResetPairing).toHaveBeenCalledTimes(1);

    const devtoolsKey = fake.makeEvent();
    fake.emit('before-input-event', devtoolsKey, {
      type: 'keyDown',
      key: 'F12',
      control: false,
      shift: false,
      alt: false,
      meta: false,
    });
    expect(devtoolsKey.prevented).toBe(true);

    const normalKey = fake.makeEvent();
    fake.emit('before-input-event', normalKey, {
      type: 'keyDown',
      key: 'a',
      control: false,
      shift: false,
      alt: false,
      meta: false,
    });
    expect(normalKey.prevented).toBe(false);
  });

  it('mengizinkan devtools dan reload di pengembangan, tetap memblokir Ctrl+W', () => {
    const { fake, confirmQuit } = install(false);

    const f12 = fake.makeEvent();
    fake.emit('before-input-event', f12, {
      type: 'keyDown',
      key: 'F12',
      control: false,
      shift: false,
      alt: false,
      meta: false,
    });
    expect(f12.prevented).toBe(false);

    const closeKey = fake.makeEvent();
    fake.emit('before-input-event', closeKey, {
      type: 'keyDown',
      key: 'w',
      control: true,
      shift: false,
      alt: false,
      meta: false,
    });
    expect(closeKey.prevented).toBe(true);
    expect(confirmQuit).not.toHaveBeenCalled();
  });
});

describe('buildPlayerWebPreferences', () => {
  it('mengunci view pemutar: sandbox, contextIsolation, tanpa Node, autoplay diizinkan', () => {
    const prod = buildPlayerWebPreferences(true);
    expect(prod).toEqual({
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      nodeIntegrationInSubFrames: false,
      sandbox: true,
      spellcheck: false,
      devTools: false,
      webSecurity: true,
      backgroundThrottling: false,
      autoplayPolicy: 'no-user-gesture-required',
    });
    expect('preload' in prod).toBe(false);
    expect(buildPlayerWebPreferences(false).devTools).toBe(true);
  });
});
