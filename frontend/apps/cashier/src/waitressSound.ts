type AudioContextCtor = new () => AudioContext;

let context: AudioContext | null = null;

function resolveCtor(): AudioContextCtor | null {
  if (typeof window === 'undefined') return null;
  const scope = window as unknown as {
    AudioContext?: AudioContextCtor;
    webkitAudioContext?: AudioContextCtor;
  };
  return scope.AudioContext ?? scope.webkitAudioContext ?? null;
}

function getContext(): AudioContext | null {
  if (context) return context;
  const Ctor = resolveCtor();
  if (!Ctor) return null;
  try {
    context = new Ctor();
  } catch {
    return null;
  }
  return context;
}

export function unlockWaitressSound(): void {
  const ctx = getContext();
  if (!ctx || ctx.state !== 'suspended') return;
  try {
    void ctx.resume().catch(() => undefined);
  } catch {
    // Audio unlock is best-effort.
  }
}

export function playWaitressChime(): void {
  const ctx = getContext();
  if (!ctx) return;
  try {
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
    const start = ctx.currentTime;
    const notes = [
      { frequency: 880, offset: 0 },
      { frequency: 1174.66, offset: 0.18 },
    ];
    for (const note of notes) {
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(note.frequency, start + note.offset);
      gain.gain.setValueAtTime(0.0001, start + note.offset);
      gain.gain.exponentialRampToValueAtTime(0.18, start + note.offset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + note.offset + 0.32);
      oscillator.connect(gain);
      gain.connect(ctx.destination);
      oscillator.start(start + note.offset);
      oscillator.stop(start + note.offset + 0.34);
    }
  } catch {
    // Audio is best-effort and must never break the notification UI.
  }
}
