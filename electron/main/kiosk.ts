export interface KeyInputLike {
  type: string;
  key: string;
  control?: boolean;
  shift?: boolean;
  alt?: boolean;
  meta?: boolean;
}

export type ShortcutAction = 'quit-confirm' | 'reset-pairing-confirm' | 'block' | 'allow';

const BLOCKED_KEYS = new Set([
  'f11',
  'f12',
  'f1',
  'f2',
  'f3',
  'f4',
  'f5',
  'f6',
  'f7',
  'f8',
  'f9',
  'f10',
  'escape',
]);

export interface KioskWindowLike {
  isKiosk(): boolean;
  isFullScreen(): boolean;
  setKiosk(flag: boolean): void;
  setFullScreen(flag: boolean): void;
}

export interface KioskReassertPlan {
  setKiosk: boolean;
  setFullScreen: boolean;
}

export const KIOSK_REASSERT_COOLDOWN_MS = 1_000;

/**
 * Menentukan pemanggilan pemulihan kiosk/fullscreen yang benar-benar perlu:
 * hanya state yang menyimpang, dan tidak lebih sering dari cooldown.
 */
export function planKioskReassert(
  win: KioskWindowLike,
  nowMs: number,
  lastReassertAtMs: number,
  cooldownMs = KIOSK_REASSERT_COOLDOWN_MS,
): KioskReassertPlan | null {
  if (nowMs - lastReassertAtMs < cooldownMs) return null;
  const setKiosk = !win.isKiosk();
  const setFullScreen = !win.isFullScreen();
  if (!setKiosk && !setFullScreen) return null;
  return { setKiosk, setFullScreen };
}

export function classifyShortcut(input: KeyInputLike, isProduction: boolean): ShortcutAction {
  if (input.type !== 'keyDown') return 'allow';
  const key = input.key.toLowerCase();
  const ctrl = Boolean(input.control);
  const shift = Boolean(input.shift);
  const alt = Boolean(input.alt);
  const meta = Boolean(input.meta);

  // Kombinasi darurat operator (diizinkan di produksi, dengan konfirmasi).
  if (ctrl && shift && !alt && !meta && key === 'q') return 'quit-confirm';
  if (ctrl && shift && !alt && !meta && key === 'r') return 'reset-pairing-confirm';

  if (!isProduction) {
    // Mode pengembangan: izinkan devtools & reload.
    if (key === 'f12' || (ctrl && shift && key === 'i') || (ctrl && key === 'r')) return 'allow';
    if (ctrl && key === 'w') return 'block';
    return 'allow';
  }

  if (key === 'f12' || (ctrl && shift && (key === 'i' || key === 'j' || key === 'c'))) return 'block';
  if (ctrl && (key === 'r' || key === 'w' || key === 'q' || key === 'n' || key === 't' || key === 'p' || key === 's' || key === 'u')) {
    return 'block';
  }
  if (ctrl && key === 'tab') return 'block';
  if (meta) return 'block';
  if (alt && (key === 'arrowleft' || key === 'arrowright' || key === 'arrowup' || key === 'arrowdown' || key === 'f4')) {
    return 'block';
  }
  if (BLOCKED_KEYS.has(key)) return 'block';
  if (key === 'contextmenu') return 'block';
  return 'allow';
}
