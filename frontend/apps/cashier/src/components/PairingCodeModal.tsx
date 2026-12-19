import { useCallback, useEffect, useState } from 'react';
import { errorMessage } from '@karaoke/api-client';
import { formatCountdown, formatDateTime } from '@karaoke/shared';
import type { PairingCodeResponse } from '@karaoke/shared';
import { Alert, Button, Modal, useInterval, useToast } from '@karaoke/ui';
import { api } from '../api';

export interface PairingCodeModalProps {
  roomId: string;
  roomName: string;
  onClose: () => void;
}

interface PairingState {
  data: PairingCodeResponse;
  receivedAt: number;
  expiresIn: number;
}

function resolveExpiresIn(data: PairingCodeResponse, receivedAt: number): number {
  if (typeof data.expires_in === 'number' && Number.isFinite(data.expires_in) && data.expires_in >= 0) {
    return Math.floor(data.expires_in);
  }
  const expires = new Date(data.expires_at).getTime();
  if (Number.isNaN(expires)) return 0;
  return Math.max(0, Math.floor((expires - receivedAt) / 1000));
}

export function PairingCodeModal({ roomId, roomName, onClose }: PairingCodeModalProps) {
  const toast = useToast();
  const [state, setState] = useState<PairingState | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const generate = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.createPairingCode(roomId);
      const receivedAt = Date.now();
      setNowMs(receivedAt);
      setState({ data, receivedAt, expiresIn: resolveExpiresIn(data, receivedAt) });
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [roomId]);

  useEffect(() => {
    void generate();
  }, [generate]);

  useInterval(() => setNowMs(Date.now()), 1000);

  const elapsed = state ? Math.max(0, Math.floor((nowMs - state.receivedAt) / 1000)) : 0;
  const remaining = state ? Math.max(0, state.expiresIn - elapsed) : 0;
  const expired = Boolean(state) && remaining <= 0;

  const copyUrl = async () => {
    if (!state) return;
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable');
      await navigator.clipboard.writeText(state.data.tablet_url);
      toast.notify('Tautan tablet disalin ke clipboard.', 'success');
    } catch {
      toast.notify('Gagal menyalin otomatis. Salin tautan secara manual.', 'error');
    }
  };

  return (
    <Modal
      open
      title={`Kode Pairing — ${roomName}`}
      onClose={loading ? undefined : onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={loading}>
            Tutup
          </Button>
          <Button onClick={() => void generate()} loading={loading}>
            Buat Kode Baru
          </Button>
        </>
      }
    >
      {error ? (
        <Alert
          tone="danger"
          title="Gagal membuat kode pairing"
          actions={
            <Button size="sm" variant="secondary" onClick={() => void generate()} loading={loading}>
              Coba lagi
            </Button>
          }
        >
          {error}
        </Alert>
      ) : null}

      {!state && loading ? (
        <div className="kk-loading" role="status">
          <span className="kk-spinner kk-spinner-lg" aria-hidden="true" />
          <span>Membuat kode pairing…</span>
        </div>
      ) : null}

      {state ? (
        <div className="kk-stack">
          <div className="kk-pairing-code" data-testid="pairing-code" aria-label="Kode pairing 6 digit">
            {state.data.pairing_code}
          </div>
          {expired ? (
            <Alert tone="warning" title="Kode kedaluwarsa">
              Kode ini sudah tidak berlaku. Klik <strong>Buat Kode Baru</strong> untuk menerbitkan kode baru.
            </Alert>
          ) : (
            <p className="kk-hint" style={{ textAlign: 'center' }}>
              Berlaku <strong>{formatCountdown(remaining)}</strong> lagi · kedaluwarsa{' '}
              {formatDateTime(state.data.expires_at)}
            </p>
          )}
          <Alert tone="info" title="Cara pairing">
            <ol style={{ margin: '0.25rem 0 0 1.1rem', padding: 0 }}>
              <li>Buka halaman tablet di perangkat ruangan lain.</li>
              <li>Masukkan kode 6 digit di atas.</li>
              <li>
                Atau buka tautan tablet:{' '}
                <a href={state.data.tablet_url} target="_blank" rel="noreferrer">
                  {state.data.tablet_url}
                </a>
              </li>
            </ol>
          </Alert>
          <div className="kk-row">
            <Button variant="secondary" size="sm" onClick={() => void copyUrl()}>
              Salin Tautan Tablet
            </Button>
          </div>
          <p className="kk-hint">
            Kode 6 digit bersifat sekali pakai. Membuat kode baru otomatis membatalkan kode sebelumnya untuk ruangan
            ini.
          </p>
        </div>
      ) : null}
    </Modal>
  );
}
