import { useState } from 'react';
import { errorMessage } from '@karaoke/api-client';
import {
  SESSION_EXTEND_PRESETS,
  SESSION_MAX_DURATION_MINUTES,
  TABLET_EXTEND_REMINDER_SECONDS,
  computeLiveRemainingSeconds,
  formatIDR,
  prepaidAmount,
} from '@karaoke/shared';
import type { KaraokeSession, SessionExtensionRequest } from '@karaoke/shared';
import { Alert, Button, Modal, TextInput, alertSuccess } from '@karaoke/ui';
import { api } from '../api';
import { useNow } from '../hooks/useNow';

export interface ExtendTimeModalProps {
  open: boolean;
  roomName: string;
  session: KaraokeSession;
  pendingRequest: SessionExtensionRequest | null;
  onClose: () => void;
  onSubmitted: () => void;
  onAuthFailure: (caught: unknown) => boolean;
}

export function ExtendTimeModal({
  open,
  roomName,
  session,
  pendingRequest,
  onClose,
  onSubmitted,
  onAuthFailure,
}: ExtendTimeModalProps) {
  const [selectedMinutes, setSelectedMinutes] = useState<number>(SESSION_EXTEND_PRESETS[0]);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const maxAddable = Math.max(0, SESSION_MAX_DURATION_MINUTES - session.duration_minutes);
  const estimated = prepaidAmount(session.rate_per_hour, selectedMinutes);
  const canSubmit = !pendingRequest && selectedMinutes <= maxAddable && !submitting;

  const handleSubmit = async () => {
    if (!canSubmit) return;
    setSubmitting(true);
    setError(null);
    try {
      await api.createRoomExtensionRequest({
        duration_minutes: selectedMinutes,
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      void alertSuccess(`Permintaan tambah waktu +${selectedMinutes} menit dikirim ke kasir.`);
      setNote('');
      onSubmitted();
      onClose();
    } catch (caught) {
      if (!onAuthFailure(caught)) setError(errorMessage(caught));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      title={`Tambah Waktu - ${roomName}`}
      onClose={submitting ? undefined : onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Batal
          </Button>
          <Button variant="primary" loading={submitting} disabled={!canSubmit} onClick={() => void handleSubmit()}>
            Kirim Permintaan
          </Button>
        </>
      }
    >
      <div className="kk-stack">
        {pendingRequest ? (
          <Alert tone="info" title="Permintaan sedang menunggu konfirmasi kasir">
            Permintaan tambah waktu +{pendingRequest.duration_minutes} menit (
            {formatIDR(pendingRequest.estimated_amount)}) sudah dikirim. Maksimal 1 permintaan menunggu per ruangan.
          </Alert>
        ) : null}

        {error ? (
          <Alert tone="danger" title="Gagal mengirim permintaan">
            {error}
          </Alert>
        ) : null}

        <p className="kk-hint" style={{ margin: 0 }}>
          Tarif ruangan: <strong>{formatIDR(session.rate_per_hour)}/jam</strong> · Durasi berjalan:{' '}
          {session.duration_minutes} menit (maksimal {SESSION_MAX_DURATION_MINUTES} menit).
        </p>

        <div className="kk-extend-presets" role="radiogroup" aria-label="Pilihan tambahan waktu">
          {SESSION_EXTEND_PRESETS.map((minutes) => {
            const est = prepaidAmount(session.rate_per_hour, minutes);
            const disabled = Boolean(pendingRequest) || minutes > maxAddable;
            const active = selectedMinutes === minutes;
            return (
              <button
                key={minutes}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={disabled}
                className={`kk-extend-preset-btn${active ? ' kk-extend-preset-btn-active' : ''}`}
                onClick={() => setSelectedMinutes(minutes)}
              >
                <strong>+{minutes} menit</strong>
                <span style={{ fontSize: '0.82rem' }}>{formatIDR(est)}</span>
              </button>
            );
          })}
        </div>

        <p className="kk-hint" style={{ margin: 0 }}>
          Estimasi tambahan biaya: <strong>{formatIDR(estimated)}</strong> (menunggu konfirmasi kasir).
        </p>

        <TextInput
          label="Catatan untuk kasir (opsional)"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          disabled={Boolean(pendingRequest) || submitting}
          placeholder="Contoh: Tambah 1 jam lagi"
        />
      </div>
    </Modal>
  );
}

export function ExtendReminderBanner({
  session,
  remainingSeconds,
  serverTime,
  locked,
  hasPendingRequest,
  onOpenExtend,
}: {
  session: KaraokeSession | null;
  remainingSeconds: number;
  serverTime: string | null;
  locked: boolean;
  hasPendingRequest: boolean;
  onOpenExtend: () => void;
}) {
  const nowMs = useNow();
  if (!session || !serverTime || locked || hasPendingRequest) return null;

  const remaining = computeLiveRemainingSeconds(remainingSeconds, serverTime, nowMs);
  if (remaining <= 0 || remaining > TABLET_EXTEND_REMINDER_SECONDS) return null;

  const minutesLeft = Math.max(1, Math.ceil(remaining / 60));

  return (
    <div className="kk-tablet-banner" data-testid="extend-reminder-banner">
      <Alert
        tone="info"
        actions={
          <Button size="sm" variant="primary" className="kk-touch-btn" onClick={onOpenExtend}>
            Tambah Waktu
          </Button>
        }
      >
        Sisa waktu sekitar {minutesLeft} menit. Ingin memperpanjang sesi?
      </Alert>
    </div>
  );
}
