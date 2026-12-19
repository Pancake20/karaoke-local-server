import { useState } from 'react';
import type { FormEvent } from 'react';
import { errorMessage } from '@karaoke/api-client';
import {
  PAYMENT_METHODS,
  PAYMENT_METHOD_LABELS,
  SESSION_BILLING_STEP_MINUTES,
  SESSION_DURATION_PRESETS,
  SESSION_EXTEND_MAX_MINUTES,
  SESSION_EXTEND_MIN_MINUTES,
  SESSION_EXTEND_PRESETS,
  SESSION_MAX_DURATION_MINUTES,
  SESSION_MIN_DURATION_MINUTES,
  computeChange,
  estimateSessionAmount,
  formatDateTime,
  formatIDR,
  isCashSufficient,
  parseAmountInput,
  prepaidAmount,
  validateSessionEnd,
  validateSessionExtend,
  validateSessionStart,
} from '@karaoke/shared';
import type {
  FormErrors,
  KaraokeSession,
  PaymentMethod,
  RoomSummary,
  SessionEndResponse,
  SessionExtendResponse,
  SessionStartResponse,
} from '@karaoke/shared';
import {
  Alert,
  Button,
  Modal,
  Select,
  TextArea,
  TextInput,
} from '@karaoke/ui';
import { api } from '../api';
import { elapsedMinutesSince, newIdempotencyKey } from '../format';

function withoutPaymentErrors(errors: FormErrors): FormErrors {
  const next = { ...errors };
  delete next.payment_method;
  delete next.cash_received;
  return next;
}

interface PaymentFieldsProps {
  amount: number;
  method: PaymentMethod;
  onMethodChange: (method: PaymentMethod) => void;
  cashReceived: string;
  onCashReceivedChange: (value: string) => void;
  note: string;
  onNoteChange: (value: string) => void;
  notePlaceholder: string;
  errors: FormErrors;
}

function PaymentFields({
  amount,
  method,
  onMethodChange,
  cashReceived,
  onCashReceivedChange,
  note,
  onNoteChange,
  notePlaceholder,
  errors,
}: PaymentFieldsProps) {
  const cashValue = parseAmountInput(cashReceived);
  const sufficient = isCashSufficient(amount, cashValue);
  const change = computeChange(amount, cashValue);

  return (
    <>
      <Select
        label="Metode Pembayaran"
        value={method}
        onChange={(event) => onMethodChange(event.target.value as PaymentMethod)}
        options={PAYMENT_METHODS.map((value) => ({ value, label: PAYMENT_METHOD_LABELS[value] }))}
        error={errors.payment_method}
        required
      />
      {method === 'cash' ? (
        <div className="kk-form-row">
          <TextInput
            label="Uang Diterima (Rp)"
            inputMode="numeric"
            value={cashReceived}
            onChange={(event) => onCashReceivedChange(event.target.value)}
            error={errors.cash_received}
            placeholder={String(amount)}
            hint={
              cashValue > 0
                ? sufficient
                  ? `Kembalian: ${formatIDR(change)}`
                  : `Kurang ${formatIDR(amount - cashValue)}`
                : 'Masukkan jumlah uang tunai yang diterima.'
            }
            required
          />
          <div className="kk-field">
            <span className="kk-label">Ringkasan</span>
            <div className="kk-code-box">
              <div>Tagihan: {formatIDR(amount)}</div>
              <div>Diterima: {formatIDR(cashValue)}</div>
              <div>Kembalian: {formatIDR(sufficient ? change : 0)}</div>
            </div>
          </div>
        </div>
      ) : null}
      <TextArea
        label="Catatan (opsional)"
        value={note}
        onChange={(event) => onNoteChange(event.target.value)}
        rows={2}
        placeholder={notePlaceholder}
      />
    </>
  );
}

/* ------------------------------ Start session ----------------------------- */

export interface StartSessionModalProps {
  room: RoomSummary;
  onClose: () => void;
  onStarted: (response: SessionStartResponse) => void;
}

export function StartSessionModal({ room, onClose, onStarted }: StartSessionModalProps) {
  const [duration, setDuration] = useState(String(SESSION_DURATION_PRESETS[0]));
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [cashReceived, setCashReceived] = useState('');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<FormErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [idempotencyKey] = useState(() => newIdempotencyKey('start'));

  const minutes = Number(duration);
  const validMinutes = Number.isInteger(minutes) && minutes > 0;
  const total = validMinutes ? prepaidAmount(room.hourly_rate, minutes) : 0;
  const cashValue = parseAmountInput(cashReceived);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setServerError(null);
    const validation = validateSessionStart({
      room_id: room.id,
      duration_minutes: minutes,
      payment_method: method,
      cash_received: method === 'cash' ? cashValue : undefined,
      amount: total,
    });
    setErrors(validation);
    if (Object.keys(validation).length > 0) return;
    setSaving(true);
    try {
      const response = await api.startSession(
        {
          room_id: room.id,
          duration_minutes: minutes,
          payment_method: method,
          ...(method === 'cash' ? { cash_received: cashValue } : {}),
          ...(note.trim() ? { note: note.trim() } : {}),
        },
        { idempotencyKey },
      );
      onStarted(response);
    } catch (caught) {
      setServerError(errorMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      title={`Mulai Sesi — ${room.name}`}
      onClose={saving ? undefined : onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Batal
          </Button>
          <Button type="submit" form="start-session-form" loading={saving}>
            Bayar &amp; Mulai
          </Button>
        </>
      }
    >
      <form id="start-session-form" onSubmit={handleSubmit} noValidate>
        {serverError ? (
          <Alert tone="danger" title="Gagal memulai sesi">
            {serverError}
          </Alert>
        ) : null}
        <p className="kk-hint">
          {room.name} · {room.room_type_name} · {formatIDR(room.hourly_rate)}/jam (bayar di muka per jam utuh, tanpa
          prorata per menit)
        </p>
        <div className="kk-field">
          <span className="kk-label">Pilih Durasi</span>
          <div className="kk-row" style={{ flexWrap: 'wrap' }}>
            {SESSION_DURATION_PRESETS.map((preset) => (
              <Button
                key={preset}
                size="sm"
                variant={duration === String(preset) ? 'primary' : 'secondary'}
                onClick={() => setDuration(String(preset))}
              >
                {preset} menit
              </Button>
            ))}
          </div>
        </div>
        <TextInput
          label="Durasi (menit)"
          type="number"
          min={SESSION_MIN_DURATION_MINUTES}
          max={SESSION_MAX_DURATION_MINUTES}
          step={SESSION_BILLING_STEP_MINUTES}
          value={duration}
          onChange={(event) => setDuration(event.target.value)}
          error={errors.duration_minutes}
          hint={`${SESSION_MIN_DURATION_MINUTES}–${SESSION_MAX_DURATION_MINUTES} menit, kelipatan ${SESSION_BILLING_STEP_MINUTES} menit.`}
          required
        />
        {validMinutes ? (
          <p className="kk-hint">
            Total bayar di muka: <strong>{formatIDR(total)}</strong> (tarif × menit ÷ 60)
          </p>
        ) : null}
        <PaymentFields
          amount={total}
          method={method}
          onMethodChange={(value) => {
            setMethod(value);
            setErrors(withoutPaymentErrors);
          }}
          cashReceived={cashReceived}
          onCashReceivedChange={setCashReceived}
          note={note}
          onNoteChange={setNote}
          notePlaceholder="Contoh: bayar QRIS sebelum sesi dimulai"
          errors={errors}
        />
      </form>
    </Modal>
  );
}

/* ----------------------------- Extend session ----------------------------- */

export interface ExtendSessionModalProps {
  roomName: string;
  session: KaraokeSession;
  onClose: () => void;
  onExtended: (response: SessionExtendResponse) => void;
}

export function ExtendSessionModal({ roomName, session, onClose, onExtended }: ExtendSessionModalProps) {
  const [duration, setDuration] = useState(String(SESSION_EXTEND_PRESETS[0]));
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [cashReceived, setCashReceived] = useState('');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<FormErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [idempotencyKey] = useState(() => newIdempotencyKey('extend'));

  const minutes = Number(duration);
  const validMinutes = Number.isInteger(minutes) && minutes > 0;
  const newTotal = session.duration_minutes + (validMinutes ? minutes : 0);
  const total = validMinutes ? prepaidAmount(session.rate_per_hour, minutes) : 0;
  const cashValue = parseAmountInput(cashReceived);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setServerError(null);
    const validation = validateSessionExtend({
      duration_minutes: minutes,
      current_duration_minutes: session.duration_minutes,
      payment_method: method,
      cash_received: method === 'cash' ? cashValue : undefined,
      amount: total,
    });
    setErrors(validation);
    if (Object.keys(validation).length > 0) return;
    setSaving(true);
    try {
      const response = await api.extendSession(
        session.id,
        {
          duration_minutes: minutes,
          payment_method: method,
          ...(method === 'cash' ? { cash_received: cashValue } : {}),
          ...(note.trim() ? { note: note.trim() } : {}),
        },
        { idempotencyKey },
      );
      onExtended(response);
    } catch (caught) {
      setServerError(errorMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      title={`Perpanjang Sesi — ${roomName}`}
      onClose={saving ? undefined : onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Batal
          </Button>
          <Button type="submit" form="extend-session-form" loading={saving}>
            Bayar &amp; Perpanjang
          </Button>
        </>
      }
    >
      <form id="extend-session-form" onSubmit={handleSubmit} noValidate>
        {serverError ? (
          <Alert tone="danger" title="Gagal memperpanjang sesi">
            {serverError}
          </Alert>
        ) : null}
        <p className="kk-hint">
          Durasi saat ini {session.duration_minutes} menit · berakhir {formatDateTime(session.scheduled_end_at)} ·
          tarif {formatIDR(session.rate_per_hour)}/jam
        </p>
        <div className="kk-field">
          <span className="kk-label">Pilih Tambahan</span>
          <div className="kk-row" style={{ flexWrap: 'wrap' }}>
            {SESSION_EXTEND_PRESETS.map((preset) => (
              <Button
                key={preset}
                size="sm"
                variant={duration === String(preset) ? 'primary' : 'secondary'}
                onClick={() => setDuration(String(preset))}
              >
                +{preset} menit
              </Button>
            ))}
          </div>
        </div>
        <TextInput
          label="Tambahan Durasi (menit)"
          type="number"
          min={SESSION_EXTEND_MIN_MINUTES}
          max={SESSION_EXTEND_MAX_MINUTES}
          step={SESSION_BILLING_STEP_MINUTES}
          value={duration}
          onChange={(event) => setDuration(event.target.value)}
          error={errors.duration_minutes}
          hint={`${SESSION_EXTEND_MIN_MINUTES}–${SESSION_EXTEND_MAX_MINUTES} menit per perpanjangan, kelipatan ${SESSION_BILLING_STEP_MINUTES} menit; total maksimal ${SESSION_MAX_DURATION_MINUTES} menit.`}
          required
        />
        {validMinutes ? (
          <p className="kk-hint">
            Total durasi baru: <strong>{newTotal} menit</strong> (maksimal {SESSION_MAX_DURATION_MINUTES} menit) ·
            biaya perpanjangan di muka: <strong>{formatIDR(total)}</strong>
          </p>
        ) : null}
        <PaymentFields
          amount={total}
          method={method}
          onMethodChange={(value) => {
            setMethod(value);
            setErrors(withoutPaymentErrors);
          }}
          cashReceived={cashReceived}
          onCashReceivedChange={setCashReceived}
          note={note}
          onNoteChange={setNote}
          notePlaceholder="Contoh: bayar QRIS untuk perpanjangan"
          errors={errors}
        />
      </form>
    </Modal>
  );
}

/* ------------------------------- End session ------------------------------ */

export interface EndSessionModalProps {
  room: RoomSummary;
  session: KaraokeSession;
  onClose: () => void;
  onEnded: (response: SessionEndResponse) => void;
}

export function EndSessionModal(props: EndSessionModalProps) {
  if (props.session.is_prepaid) {
    return <PrepaidEndConfirm {...props} />;
  }
  return <LegacyEndForm {...props} />;
}

function PrepaidEndConfirm({ room, session, onClose, onEnded }: EndSessionModalProps) {
  const [openedAt] = useState(() => Date.now());
  const elapsedMinutes = elapsedMinutesSince(session.started_at, openedAt);
  const [serverError, setServerError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [idempotencyKey] = useState(() => newIdempotencyKey('end'));

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setServerError(null);
    setSaving(true);
    try {
      const response = await api.endSession(session.id, {}, { idempotencyKey });
      onEnded(response);
    } catch (caught) {
      setServerError(errorMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      title={`Akhiri Sesi — ${room.name}`}
      onClose={saving ? undefined : onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Batal
          </Button>
          <Button type="submit" form="end-prepaid-session-form" variant="success" loading={saving}>
            Akhiri Sesi
          </Button>
        </>
      }
    >
      <form id="end-prepaid-session-form" onSubmit={handleSubmit} noValidate>
        {serverError ? (
          <Alert tone="danger" title="Gagal mengakhiri sesi">
            {serverError}
          </Alert>
        ) : null}
        <Alert tone="warning" title="Akhiri sesi lebih awal? Tidak ada refund.">
          Sesi ini sudah dibayar di muka untuk {session.duration_minutes} menit. Mengakhiri sesi lebih awal tidak
          menghasilkan refund dan tidak membuat transaksi baru.
        </Alert>
        <p className="kk-hint">
          Mulai {formatDateTime(session.started_at)} · jadwal berakhir {formatDateTime(session.scheduled_end_at)} ·
          berjalan {elapsedMinutes} menit · tarif {formatIDR(session.rate_per_hour)}/jam
        </p>
        <div className="kk-code-box">
          <div>Durasi dibayar di muka: {session.duration_minutes} menit</div>
          <div>Total sudah dibayar: {formatIDR(session.total_amount)}</div>
        </div>
        <p className="kk-hint">
          Mengakhiri sesi selalu diizinkan meskipun lisensi sedang ditangguhkan. Sesi langsung berakhir tanpa tagihan
          tambahan.
        </p>
      </form>
    </Modal>
  );
}

function LegacyEndForm({ room, session, onClose, onEnded }: EndSessionModalProps) {
  const [openedAt] = useState(() => Date.now());
  const elapsedMinutes = elapsedMinutesSince(session.started_at, openedAt);
  const [amount, setAmount] = useState(String(estimateSessionAmount(session.rate_per_hour, elapsedMinutes)));
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [cashReceived, setCashReceived] = useState('');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<FormErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [idempotencyKey] = useState(() => newIdempotencyKey('end'));

  const amountValue = parseAmountInput(amount);
  const estimate = estimateSessionAmount(session.rate_per_hour, elapsedMinutes);
  const cashValue = parseAmountInput(cashReceived);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setServerError(null);
    const validation = validateSessionEnd({
      payment_method: method,
      amount: amountValue,
      cash_received: method === 'cash' ? cashValue : 0,
    });
    setErrors(validation);
    if (Object.keys(validation).length > 0) return;
    setSaving(true);
    try {
      const response = await api.endSession(
        session.id,
        {
          payment_method: method,
          amount: amountValue,
          ...(method === 'cash' ? { cash_received: cashValue } : {}),
          ...(note.trim() ? { note: note.trim() } : {}),
        },
        { idempotencyKey },
      );
      onEnded(response);
    } catch (caught) {
      setServerError(errorMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      title={`Akhiri Sesi & Pembayaran — ${room.name}`}
      onClose={saving ? undefined : onClose}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Batal
          </Button>
          <Button type="submit" form="end-session-form" variant="success" loading={saving}>
            Akhiri &amp; Cetak Struk
          </Button>
        </>
      }
    >
      <form id="end-session-form" onSubmit={handleSubmit} noValidate>
        {serverError ? (
          <Alert tone="danger" title="Gagal mengakhiri sesi">
            {serverError}
          </Alert>
        ) : null}
        <p className="kk-hint">
          Mulai {formatDateTime(session.started_at)} · jadwal berakhir {formatDateTime(session.scheduled_end_at)} ·
          berjalan {elapsedMinutes} menit · tarif {formatIDR(session.rate_per_hour)}/jam
        </p>
        <TextInput
          label="Nominal Tagihan (Rp)"
          inputMode="numeric"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          error={errors.amount}
          hint={`Estimasi otomatis: ${formatIDR(estimate)} · terbaca ${formatIDR(amountValue)}`}
          required
        />
        <PaymentFields
          amount={amountValue}
          method={method}
          onMethodChange={(value) => {
            setMethod(value);
            setErrors(withoutPaymentErrors);
          }}
          cashReceived={cashReceived}
          onCashReceivedChange={setCashReceived}
          note={note}
          onNoteChange={setNote}
          notePlaceholder="Contoh: bayar pakai QRIS statis"
          errors={errors}
        />
        <p className="kk-hint">
          Mengakhiri sesi selalu diizinkan meskipun lisensi sedang ditangguhkan. Struk akan tampil setelah pembayaran
          tersimpan.
        </p>
      </form>
    </Modal>
  );
}
