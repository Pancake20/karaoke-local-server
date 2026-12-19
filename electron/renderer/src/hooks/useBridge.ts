import { useEffect, useRef, useState } from 'react';
import type { AppStatus, PlayerErrorReport, RoomSnapshot } from '../../../shared/ipc';
import type { SessionWarning } from '../../../shared/types';

export interface WarningState {
  warning: SessionWarning;
  receivedAt: number;
}

export interface BridgeState {
  status: AppStatus | null;
  snapshot: RoomSnapshot | null;
  warning: WarningState | null;
  playerError: PlayerErrorReport | null;
}

export function useBridge(): BridgeState {
  const [status, setStatus] = useState<AppStatus | null>(null);
  const [snapshot, setSnapshot] = useState<RoomSnapshot | null>(null);
  const [warning, setWarning] = useState<WarningState | null>(null);
  const [playerError, setPlayerError] = useState<PlayerErrorReport | null>(null);
  const lastPairedRef = useRef<boolean | null>(null);

  useEffect(() => {
    let mounted = true;
    const unsubs = [
      window.karaoke.onStatus((next) => {
        if (mounted) setStatus(next);
      }),
      window.karaoke.onRoomState((next) => {
        if (mounted) setSnapshot(next);
      }),
      window.karaoke.onSessionWarning((next) => {
        if (mounted) setWarning({ warning: next, receivedAt: Date.now() });
      }),
      window.karaoke.onPlayerError((next) => {
        if (mounted) setPlayerError(next);
      }),
    ];
    void (async () => {
      try {
        const [initialStatus, initialSnapshot] = await Promise.all([
          window.karaoke.getStatus(),
          window.karaoke.getRoomSnapshot(),
        ]);
        if (!mounted) return;
        setStatus((prev) => prev ?? initialStatus);
        if (initialSnapshot) {
          setSnapshot((prev) => {
            if (prev && prev.receivedAt > initialSnapshot.receivedAt) return prev;
            return initialSnapshot;
          });
        }
      } catch {
        // Renderer tetap hidup walau IPC awal gagal; status akan datang lewat event.
      }
    })();
    return () => {
      mounted = false;
      for (const unsub of unsubs) unsub();
    };
  }, []);

  useEffect(() => {
    if (!status) return;
    if (lastPairedRef.current === status.devicePaired) return;
    lastPairedRef.current = status.devicePaired;
    if (!status.devicePaired) {
      setSnapshot(null);
      setWarning(null);
      setPlayerError(null);
    }
    window.karaoke.reportRendererReady({ mode: status.devicePaired ? 'room' : 'pairing' });
  }, [status]);

  return { status, snapshot, warning, playerError };
}
