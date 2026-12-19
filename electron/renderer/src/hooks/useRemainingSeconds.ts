import { useEffect, useRef, useState } from 'react';
import type { RoomSnapshot } from '../../../shared/ipc';
import type { WarningState } from './useBridge';

interface BaseRemaining {
  seconds: number;
  at: number;
}

export function useRemainingSeconds(
  snapshot: RoomSnapshot | null,
  warning: WarningState | null,
): number | null {
  const baseRef = useRef<BaseRemaining | null>(null);
  const [remaining, setRemaining] = useState<number | null>(null);

  useEffect(() => {
    if (!snapshot || !snapshot.state.session) {
      baseRef.current = null;
      return;
    }
    const at = snapshot.receivedAt;
    if (!baseRef.current || at >= baseRef.current.at) {
      baseRef.current = { seconds: snapshot.state.remaining_seconds, at };
    }
  }, [snapshot]);

  useEffect(() => {
    if (!warning) return;
    const at = warning.receivedAt;
    if (!baseRef.current || at >= baseRef.current.at) {
      baseRef.current = { seconds: warning.warning.remainingSeconds, at };
    }
  }, [warning]);

  useEffect(() => {
    const update = () => {
      const base = baseRef.current;
      if (!base) {
        setRemaining(null);
        return;
      }
      const elapsed = Math.max(0, (Date.now() - base.at) / 1000);
      setRemaining(Math.max(0, Math.floor(base.seconds - elapsed)));
    };
    update();
    const timer = window.setInterval(update, 500);
    return () => window.clearInterval(timer);
  }, [snapshot, warning]);

  return remaining;
}
