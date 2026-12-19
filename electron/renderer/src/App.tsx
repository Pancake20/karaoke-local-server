import { useBridge } from './hooks/useBridge';
import { PairingScreen } from './screens/PairingScreen';
import { RoomScreen } from './screens/RoomScreen';

export function App() {
  const { status, snapshot, warning, playerError } = useBridge();

  if (!status) {
    return (
      <main className="boot-screen">
        <div className="brand-dot" />
        <p>Menyiapkan Karaoke Room Client…</p>
      </main>
    );
  }

  if (!status.devicePaired) {
    return <PairingScreen status={status} />;
  }

  return (
    <RoomScreen status={status} snapshot={snapshot} warning={warning} playerError={playerError} />
  );
}
