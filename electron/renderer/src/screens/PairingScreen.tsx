import { useState, type FormEvent } from 'react';
import type { AppStatus } from '../../../shared/ipc';

export interface PairingScreenProps {
  status: AppStatus | null;
}

const DEFAULT_SERVER_URL = 'http://localhost:8080';

export function PairingScreen({ status }: PairingScreenProps) {
  const [serverUrl, setServerUrl] = useState(DEFAULT_SERVER_URL);
  const [pairingCode, setPairingCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const notice = status?.pairingNotice ?? null;
  const version = status?.appVersion ?? '';

  const handleCodeChange = (value: string) => {
    setPairingCode(value.replace(/\D/g, '').slice(0, 6));
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting) return;
    if (pairingCode.length !== 6) {
      setError('Kode pairing harus 6 digit angka.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const result = await window.karaoke.submitPairing({
        serverUrl: serverUrl.trim() || DEFAULT_SERVER_URL,
        pairingCode,
      });
      if (!result.ok) {
        setError(result.message);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Pairing gagal. Periksa koneksi ke Local Server.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="pairing-screen">
      <form className="pairing-card" onSubmit={handleSubmit}>
        <div className="pairing-brand">
          <span className="brand-dot" />
          <div>
            <h1>Karaoke Room Client</h1>
            <p className="muted">Pasangkan layar room dengan Local Server</p>
          </div>
        </div>

        {notice ? <div className="banner banner-warning">{notice}</div> : null}
        {error ? (
          <div className="banner banner-error" role="alert">
            {error}
          </div>
        ) : null}

        <label className="field">
          <span>URL Local Server</span>
          <input
            type="url"
            value={serverUrl}
            onChange={(e) => setServerUrl(e.target.value)}
            placeholder={DEFAULT_SERVER_URL}
            autoComplete="off"
            spellCheck={false}
            disabled={submitting}
          />
        </label>

        <label className="field">
          <span>Kode Pairing (6 digit)</span>
          <input
            className="code-input"
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={6}
            value={pairingCode}
            onChange={(e) => handleCodeChange(e.target.value)}
            placeholder="••••••"
            autoFocus
            disabled={submitting}
          />
        </label>

        <button className="primary-button" type="submit" disabled={submitting || pairingCode.length !== 6}>
          {submitting ? 'Memasangkan…' : 'Pasangkan Perangkat'}
        </button>

        <p className="hint">
          Minta kode 6 digit dari kasir, lalu masukkan bersama URL Local Server di jaringan yang sama.
        </p>
        {version ? <p className="version">Versi {version}</p> : null}
      </form>
    </main>
  );
}
