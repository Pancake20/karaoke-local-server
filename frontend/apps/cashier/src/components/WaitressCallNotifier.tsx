import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, broadcastingAuthUrl, createRealtime, errorMessage } from '@karaoke/api-client';
import type { RealtimeStatus } from '@karaoke/api-client';
import { formatTime } from '@karaoke/shared';
import type { LocalRole, WaitressCall } from '@karaoke/shared';
import { Badge, Button, useInterval, useToast } from '@karaoke/ui';
import { api, env } from '../api';
import { playWaitressChime, unlockWaitressSound } from '../waitressSound';

interface WaitressCallEvent {
  action: string;
  call: WaitressCall;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function asWaitressCall(value: unknown): WaitressCall | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== 'string' || typeof value.room_id !== 'string') return null;
  if (typeof value.room_name !== 'string' || typeof value.requested_at !== 'string') return null;
  if (value.status !== 'pending' && value.status !== 'resolved') return null;
  return value as unknown as WaitressCall;
}

function asWaitressCallEvent(value: unknown): WaitressCallEvent | null {
  if (!isRecord(value)) return null;
  if (typeof value.action !== 'string') return null;
  const call = asWaitressCall(value.call);
  if (!call) return null;
  return { action: value.action, call };
}

export function WaitressCallNotifier({ role }: { role: LocalRole }) {
  const { notify } = useToast();
  const [calls, setCalls] = useState<WaitressCall[]>([]);
  const [realtimeStatus, setRealtimeStatus] = useState<RealtimeStatus>('stopped');
  const [resolvingId, setResolvingId] = useState<string | null>(null);

  const callsRef = useRef<WaitressCall[]>([]);
  const knownIds = useRef<Set<string>>(new Set());
  const initialized = useRef(false);
  const roleRef = useRef(role);
  roleRef.current = role;

  const commitPending = useCallback(
    (next: WaitressCall[]) => {
      const pending = next.filter((call) => call.status === 'pending');
      const previous = knownIds.current;
      const newCalls = pending.filter((call) => !previous.has(call.id));
      knownIds.current = new Set(pending.map((call) => call.id));
      callsRef.current = pending;
      setCalls(pending);

      if (!initialized.current) {
        initialized.current = true;
        if (roleRef.current === 'cashier' && pending.length > 0) {
          playWaitressChime();
          notify(
            pending.length === 1
              ? 'Ada 1 panggilan waitress menunggu.'
              : `Ada ${pending.length} panggilan waitress menunggu.`,
            'info',
          );
        }
        return;
      }

      if (roleRef.current !== 'cashier' || newCalls.length === 0) return;
      playWaitressChime();
      for (const call of newCalls) {
        notify(`Waitress dipanggil di ${call.room_name}.`, 'info');
      }
    },
    [notify],
  );

  const refresh = useCallback(async () => {
    try {
      const list = await api.listWaitressCalls();
      commitPending(list);
    } catch {
      // Background polling failures stay silent; the next poll retries.
    }
  }, [commitPending]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (role !== 'cashier') return;
    const handleGesture = () => unlockWaitressSound();
    window.addEventListener('pointerdown', handleGesture, { passive: true });
    window.addEventListener('keydown', handleGesture);
    return () => {
      window.removeEventListener('pointerdown', handleGesture);
      window.removeEventListener('keydown', handleGesture);
    };
  }, [role]);

  useEffect(() => {
    const token = api.getToken();
    if (!token) return;
    const client = createRealtime({
      wsUrl: env.localWsUrl,
      appKey: env.reverbAppKey,
      authUrl: broadcastingAuthUrl(env.localApiUrl),
      token,
      channels: ['site.waitress'],
      onStatus: setRealtimeStatus,
      onEvent: (event) => {
        if (event.event !== 'waitress.call') return;
        const payload = asWaitressCallEvent(event.data);
        if (!payload) return;
        const current = callsRef.current;
        if (payload.action === 'called') {
          if (payload.call.status !== 'pending') return;
          if (current.some((call) => call.id === payload.call.id)) return;
          commitPending([payload.call, ...current]);
          return;
        }
        if (payload.action === 'resolved') {
          const remaining = current.filter((call) => call.id !== payload.call.id);
          if (remaining.length !== current.length) commitPending(remaining);
        }
      },
    });
    client.start();
    return () => client.stop();
  }, [commitPending]);

  useInterval(() => void refresh(), realtimeStatus === 'connected' ? 30000 : 5000);

  useInterval(
    () => {
      if (callsRef.current.length > 0) playWaitressChime();
    },
    role === 'cashier' && calls.length > 0 ? 30000 : null,
  );

  const handleResolve = useCallback(
    async (call: WaitressCall) => {
      if (resolvingId !== null) return;
      setResolvingId(call.id);
      try {
        await api.resolveWaitressCall(call.id);
        commitPending(callsRef.current.filter((item) => item.id !== call.id));
        notify(`Panggilan waitress ${call.room_name} selesai.`, 'success');
      } catch (caught) {
        if (caught instanceof ApiError && caught.status === 409) {
          commitPending(callsRef.current.filter((item) => item.id !== call.id));
          notify(`Panggilan waitress ${call.room_name} sudah diselesaikan.`, 'info');
        } else {
          notify(errorMessage(caught), 'error');
        }
      } finally {
        setResolvingId(null);
      }
    },
    [resolvingId, commitPending, notify],
  );

  if (calls.length === 0) return null;

  return (
    <aside className="kk-waitress-dock" role="region" aria-label="Panggilan waitress">
      <div className="kk-waitress-dock-head">
        <h2 className="kk-waitress-dock-title">Panggilan Waitress</h2>
        <Badge tone="warning">{calls.length}</Badge>
      </div>
      <ul className="kk-waitress-list" aria-live="polite">
        {calls.map((call) => (
          <li key={call.id} className="kk-waitress-item">
            <div className="kk-waitress-item-main">
              <p className="kk-waitress-room">{call.room_name}</p>
              <p className="kk-waitress-time">Dipanggil {formatTime(call.requested_at)}</p>
            </div>
            <Button
              size="sm"
              variant="success"
              loading={resolvingId === call.id}
              disabled={resolvingId !== null && resolvingId !== call.id}
              aria-label={`Tandai selesai panggilan ${call.room_name}`}
              onClick={() => void handleResolve(call)}
            >
              Selesai
            </Button>
          </li>
        ))}
      </ul>
    </aside>
  );
}
