import { useCallback, useMemo, useState } from 'react';
import type { DeviceSession } from '@karaoke/api-client';
import { ToastProvider } from '@karaoke/ui';
import { applyDeviceSession, tokenStore } from './api';
import { PairingPage } from './pages/PairingPage';
import { RoomPage } from './pages/RoomPage';

function readInitialPairingCode(): string {
  if (typeof window === 'undefined') return '';
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get('code') ?? params.get('pair') ?? '';
    return raw.replace(/\D/g, '').slice(0, 6);
  } catch {
    return '';
  }
}

export function App() {
  return (
    <ToastProvider>
      <TabletApp />
    </ToastProvider>
  );
}

function TabletApp() {
  const [session, setSession] = useState<DeviceSession | null>(() => {
    const saved = tokenStore.getDeviceSession();
    return saved && saved.deviceType === 'tablet' ? saved : null;
  });
  const [notice, setNotice] = useState<string | null>(null);
  const initialCode = useMemo(readInitialPairingCode, []);

  const handlePaired = useCallback((next: DeviceSession) => {
    tokenStore.setDeviceSession(next);
    applyDeviceSession(next);
    setNotice(null);
    setSession(next);
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.has('code') || params.has('pair')) {
        params.delete('code');
        params.delete('pair');
        const query = params.toString();
        window.history.replaceState(null, '', `${window.location.pathname}${query ? `?${query}` : ''}`);
      }
    } catch {
      // URL cleanup is best-effort only.
    }
  }, []);

  const handleUnpair = useCallback(() => {
    tokenStore.clearDeviceSession();
    applyDeviceSession(null);
    setSession(null);
    setNotice(null);
  }, []);

  const handleReauthRequired = useCallback((message: string) => {
    tokenStore.clearDeviceSession();
    applyDeviceSession(null);
    setSession(null);
    setNotice(message);
  }, []);

  if (!session) {
    return <PairingPage initialCode={initialCode} notice={notice} onPaired={handlePaired} />;
  }

  return (
    <RoomPage deviceSession={session} onUnpair={handleUnpair} onReauthRequired={handleReauthRequired} />
  );
}
