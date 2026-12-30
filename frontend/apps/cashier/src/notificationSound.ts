type AudioContextCtor = new () => AudioContext;

let sharedCtx: AudioContext | null = null;

const SOUND_ENABLED_KEY = 'kk.cashier.sound.enabled';
const SOUND_REMINDER_KEY = 'kk.cashier.sound.reminder';

function resolveCtor(): AudioContextCtor | null {
  if (typeof window === 'undefined') return null;
  const scope = window as unknown as {
    AudioContext?: AudioContextCtor;
    webkitAudioContext?: AudioContextCtor;
  };
  return scope.AudioContext ?? scope.webkitAudioContext ?? null;
}

function getContext(): AudioContext | null {
  if (sharedCtx) return sharedCtx;
  const Ctor = resolveCtor();
  if (!Ctor) return null;
  try {
    sharedCtx = new Ctor();
  } catch {
    return null;
  }
  return sharedCtx;
}

export function readSoundEnabled(): boolean {
  try {
    const raw = window.localStorage.getItem(SOUND_ENABLED_KEY);
    return raw === null ? true : raw === '1';
  } catch {
    return true;
  }
}

export function writeSoundEnabled(enabled: boolean): void {
  try {
    window.localStorage.setItem(SOUND_ENABLED_KEY, enabled ? '1' : '0');
  } catch {
    // Storage may be blocked; toggle still works for current session.
  }
}

export function readReminderEnabled(): boolean {
  try {
    const raw = window.localStorage.getItem(SOUND_REMINDER_KEY);
    return raw === null ? true : raw === '1';
  } catch {
    return true;
  }
}

export function writeReminderEnabled(enabled: boolean): void {
  try {
    window.localStorage.setItem(SOUND_REMINDER_KEY, enabled ? '1' : '0');
  } catch {
    // Storage may be blocked; toggle still works for current session.
  }
}

export function unlockNotificationSound(): void {
  const ctx = getContext();
  if (!ctx || ctx.state !== 'suspended') return;
  try {
    void ctx.resume().catch(() => undefined);
  } catch {
    // Best-effort browser autoplay unlock.
  }
}

function playNotes(notes: Array<{ frequency: number; offset: number; duration?: number; gain?: number }>): void {
  const ctx = getContext();
  if (!ctx) return;
  try {
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
    const start = ctx.currentTime;
    for (const note of notes) {
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      const dur = note.duration ?? 0.28;
      const peak = note.gain ?? 0.18;
      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(note.frequency, start + note.offset);
      gain.gain.setValueAtTime(0.0001, start + note.offset);
      gain.gain.exponentialRampToValueAtTime(peak, start + note.offset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + note.offset + dur);
      oscillator.connect(gain);
      gain.connect(ctx.destination);
      oscillator.start(start + note.offset);
      oscillator.stop(start + note.offset + dur + 0.02);
    }
  } catch {
    // Audio playback is best-effort and must never break UI state.
  }
}

export function playFnbOrderSound(): void {
  playNotes([
    { frequency: 659.25, offset: 0 },
    { frequency: 880, offset: 0.15 },
  ]);
}

export function playExtensionRequestSound(): void {
  playNotes([
    { frequency: 523.25, offset: 0 },
    { frequency: 659.25, offset: 0.14 },
    { frequency: 1046.5, offset: 0.28 },
  ]);
}

export function playReminderSound(): void {
  playNotes([
    { frequency: 783.99, offset: 0, duration: 0.24, gain: 0.12 },
    { frequency: 987.77, offset: 0.18, duration: 0.24, gain: 0.12 },
  ]);
}
