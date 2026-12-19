import { describe, expect, it } from 'vitest';
import { classifyShortcut, planKioskReassert, type KeyInputLike, type KioskWindowLike } from '../main/kiosk';

function key(overrides: Partial<KeyInputLike>): KeyInputLike {
  return { type: 'keyDown', key: 'a', ...overrides };
}

describe('classifyShortcut (produksi)', () => {
  it('emergency quit & reset pairing meminta konfirmasi', () => {
    expect(classifyShortcut(key({ key: 'Q', control: true, shift: true }), true)).toBe(
      'quit-confirm',
    );
    expect(classifyShortcut(key({ key: 'r', control: true, shift: true }), true)).toBe(
      'reset-pairing-confirm',
    );
  });

  it('memblokir shortcut keluar, devtools, reload, dan navigasi', () => {
    const blocked: Array<Partial<KeyInputLike>> = [
      { key: 'w', control: true },
      { key: 'r', control: true },
      { key: 'q', control: true },
      { key: 'n', control: true },
      { key: 't', control: true },
      { key: 'p', control: true },
      { key: 's', control: true },
      { key: 'u', control: true },
      { key: 'Tab', control: true },
      { key: 'i', control: true, shift: true },
      { key: 'j', control: true, shift: true },
      { key: 'c', control: true, shift: true },
      { key: 'F12' },
      { key: 'F1' },
      { key: 'F5' },
      { key: 'F11' },
      { key: 'Escape' },
      { key: 'ArrowLeft', alt: true },
      { key: 'F4', alt: true },
      { key: 'x', meta: true },
      { key: 'ContextMenu' },
    ];
    for (const overrides of blocked) {
      expect(classifyShortcut(key(overrides), true), JSON.stringify(overrides)).toBe('block');
    }
  });

  it('mengizinkan tombol biasa dan keyUp', () => {
    expect(classifyShortcut(key({ key: 'a' }), true)).toBe('allow');
    expect(classifyShortcut(key({ key: 'Enter' }), true)).toBe('allow');
    expect(classifyShortcut(key({ type: 'keyUp', key: 'Escape' }), true)).toBe('allow');
    expect(classifyShortcut(key({ key: 'q', control: true, shift: true, alt: true }), true)).toBe(
      'block',
    );
  });
});

describe('classifyShortcut (pengembangan)', () => {
  it('mengizinkan devtools & reload, tetapi tetap memblokir Ctrl+W', () => {
    expect(classifyShortcut(key({ key: 'F12' }), false)).toBe('allow');
    expect(classifyShortcut(key({ key: 'i', control: true, shift: true }), false)).toBe('allow');
    expect(classifyShortcut(key({ key: 'r', control: true }), false)).toBe('allow');
    expect(classifyShortcut(key({ key: 'w', control: true }), false)).toBe('block');
    expect(classifyShortcut(key({ key: 'q', control: true, shift: true }), false)).toBe(
      'quit-confirm',
    );
  });
});

describe('planKioskReassert', () => {
  function windowState(initial: { kiosk: boolean; fullscreen: boolean }) {
    const state = { ...initial };
    const win: KioskWindowLike = {
      isKiosk: () => state.kiosk,
      isFullScreen: () => state.fullscreen,
      setKiosk: (flag) => {
        state.kiosk = flag;
      },
      setFullScreen: (flag) => {
        state.fullscreen = flag;
      },
    };
    return { state, win };
  }

  it('tidak merencanakan apa pun bila state sudah sesuai', () => {
    const { win } = windowState({ kiosk: true, fullscreen: true });
    expect(planKioskReassert(win, 10_000, Number.NEGATIVE_INFINITY)).toBeNull();
  });

  it('hanya menandai state yang menyimpang', () => {
    const kioskOff = windowState({ kiosk: false, fullscreen: true });
    expect(planKioskReassert(kioskOff.win, 10_000, Number.NEGATIVE_INFINITY)).toEqual({
      setKiosk: true,
      setFullScreen: false,
    });

    const fullscreenOff = windowState({ kiosk: true, fullscreen: false });
    expect(planKioskReassert(fullscreenOff.win, 10_000, Number.NEGATIVE_INFINITY)).toEqual({
      setKiosk: false,
      setFullScreen: true,
    });

    const bothOff = windowState({ kiosk: false, fullscreen: false });
    expect(planKioskReassert(bothOff.win, 10_000, Number.NEGATIVE_INFINITY)).toEqual({
      setKiosk: true,
      setFullScreen: true,
    });
  });

  it('menghormati cooldown antar pemulihan', () => {
    const { win } = windowState({ kiosk: false, fullscreen: true });
    expect(planKioskReassert(win, 10_000, 9_500)).toBeNull();
    expect(planKioskReassert(win, 10_000, 9_000)).toEqual({
      setKiosk: true,
      setFullScreen: false,
    });
  });
});
