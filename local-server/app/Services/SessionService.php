<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\KaraokeSession;
use App\Models\PlaybackState;
use App\Models\QueueItem;
use App\Models\Room;
use App\Models\Transaction;
use App\Models\User;
use App\Models\WaitressCall;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

class SessionService
{
    public const MIN_START_MINUTES = 60;

    public const MAX_START_MINUTES = 720;

    public const MIN_EXTEND_MINUTES = 60;

    public const MAX_EXTEND_MINUTES = 360;

    public const MAX_TOTAL_MINUTES = 720;

    public const IDEMPOTENCY_ACTION_START = 'start';

    public const IDEMPOTENCY_ACTION_EXTEND = 'extend';

    public const IDEMPOTENCY_ACTION_END = 'end';

    public const IDEMPOTENCY_ACTION_PAYMENT = 'payment';

    public function __construct(
        protected LicenseService $license,
        protected AuditLogger $audit,
        protected PlaybackService $playback,
    ) {}

    /**
     * Start a session and record the prepaid hourly payment upfront.
     *
     * @return array{session:array,transaction:array,receipt:array}
     */
    public function start(User $cashier, string $roomId, int $durationMinutes, array $data, ?string $idempotencyKey = null): array
    {
        $room = Room::query()->find($roomId) ?? throw ApiException::notFound('Ruangan tidak ditemukan.');
        $idempotencyKey = $this->normalizeIdempotencyKey($idempotencyKey);

        try {
            $result = DB::transaction(function () use ($room, $durationMinutes, $cashier, $data, $idempotencyKey) {
                if ($idempotencyKey !== null) {
                    $existing = $this->findIdempotentReplay($cashier, $idempotencyKey, self::IDEMPOTENCY_ACTION_START, roomId: $room->id);

                    if ($existing) {
                        return ['replay' => $existing];
                    }
                }

                $this->license->assertCanStart();

                $room = Room::query()->lockForUpdate()->find($room->id) ?? throw ApiException::notFound('Ruangan tidak ditemukan.');

                if ($room->status === Room::STATUS_MAINTENANCE) {
                    throw ApiException::operationRejected(['room_id' => ['Ruangan sedang dalam perawatan.']], 'Ruangan sedang dalam perawatan.');
                }

                if ($room->hasActiveSession()) {
                    throw ApiException::operationRejected(['room_id' => ['Ruangan masih memiliki sesi aktif.']], 'Ruangan masih memiliki sesi aktif.');
                }

                $maxRooms = $this->license->maxRooms();

                if ($maxRooms > 0) {
                    $activeSessions = KaraokeSession::query()->where('status', KaraokeSession::STATUS_ACTIVE)->count();

                    if ($activeSessions >= $maxRooms) {
                        throw ApiException::roomLimitReached();
                    }
                }

                $startedAt = now();
                $amount = $this->prepaidAmount((int) $room->hourly_rate, $durationMinutes);

                $session = KaraokeSession::create([
                    'room_id' => $room->id,
                    'cashier_id' => $cashier->id,
                    'status' => KaraokeSession::STATUS_ACTIVE,
                    'duration_minutes' => $durationMinutes,
                    'rate_per_hour' => (int) $room->hourly_rate,
                    'started_at' => $startedAt,
                    'scheduled_end_at' => $startedAt->copy()->addMinutes($durationMinutes),
                    'total_amount' => $amount,
                ]);

                $room->update(['status' => Room::STATUS_OCCUPIED]);

                $playback = $this->playback->stateFor($room);
                $playback->fill([
                    'session_id' => $session->id,
                    'current_item_id' => null,
                    'status' => PlaybackState::STATUS_IDLE,
                    'position_seconds' => 0,
                    'confirmed_at' => null,
                ])->save();

                $transaction = $this->createTransaction(
                    $session,
                    $cashier,
                    $data,
                    $amount,
                    $startedAt,
                    $idempotencyKey,
                    self::IDEMPOTENCY_ACTION_START,
                    $durationMinutes,
                    $startedAt,
                    $session->scheduled_end_at,
                );

                $this->audit->log('session.started', [
                    'session_id' => $session->id,
                    'room_id' => $room->id,
                    'room_name' => $room->name,
                    'duration_minutes' => $durationMinutes,
                    'rate_per_hour' => (int) $room->hourly_rate,
                    'amount' => $amount,
                    'payment_method' => $transaction->payment_method,
                ], $cashier);

                return ['session' => $session, 'transaction' => $transaction];
            });
        } catch (UniqueConstraintViolationException $e) {
            if ($idempotencyKey !== null) {
                $existing = $this->findIdempotentReplay($cashier, $idempotencyKey, self::IDEMPOTENCY_ACTION_START, roomId: $room->id);

                if ($existing) {
                    return $this->paymentResponse($existing);
                }
            }

            throw $e;
        }

        if (isset($result['replay'])) {
            return $this->paymentResponse($result['replay']);
        }

        Realtime::roomState($room, 'session.started');
        Realtime::siteMonitoring($room, 'session.started');

        return $this->paymentResponse($result['transaction']);
    }

    /**
     * Extend an active session and record the prepaid hourly payment upfront.
     *
     * @return array{session:array,transaction:array,receipt:array}
     */
    public function extend(User $cashier, KaraokeSession $session, int $durationMinutes, array $data, ?string $idempotencyKey = null): array
    {
        $idempotencyKey = $this->normalizeIdempotencyKey($idempotencyKey);

        try {
            $result = DB::transaction(function () use ($session, $durationMinutes, $cashier, $data, $idempotencyKey) {
                if ($idempotencyKey !== null) {
                    $existing = $this->findIdempotentReplay($cashier, $idempotencyKey, self::IDEMPOTENCY_ACTION_EXTEND, $session);

                    if ($existing) {
                        return ['replay' => $existing];
                    }
                }

                $this->license->assertCanExtend();

                $fresh = KaraokeSession::query()->lockForUpdate()->find($session->id);

                if (! $fresh || ! $fresh->isActive()) {
                    throw ApiException::operationRejected([], 'Sesi sudah berakhir.');
                }

                if ($fresh->duration_minutes + $durationMinutes > self::MAX_TOTAL_MINUTES) {
                    throw ApiException::operationRejected(
                        ['duration_minutes' => ['Total durasi sesi tidak boleh melebihi 720 menit.']],
                        'Total durasi sesi tidak boleh melebihi 720 menit.'
                    );
                }

                $paidAt = now();
                $amount = $this->prepaidAmount((int) $fresh->rate_per_hour, $durationMinutes);
                $periodStart = $fresh->scheduled_end_at->copy();

                $fresh->update([
                    'duration_minutes' => $fresh->duration_minutes + $durationMinutes,
                    'scheduled_end_at' => $periodStart->copy()->addMinutes($durationMinutes),
                    'total_amount' => (int) $fresh->total_amount + $amount,
                    'warning_sent_at' => null,
                ]);

                $transaction = $this->createTransaction(
                    $fresh,
                    $cashier,
                    $data,
                    $amount,
                    $paidAt,
                    $idempotencyKey,
                    self::IDEMPOTENCY_ACTION_EXTEND,
                    $durationMinutes,
                    $periodStart,
                    $fresh->scheduled_end_at,
                );

                $this->audit->log('session.extended', [
                    'session_id' => $fresh->id,
                    'room_id' => $fresh->room_id,
                    'duration_minutes' => $durationMinutes,
                    'total_duration_minutes' => $fresh->duration_minutes,
                    'amount' => $amount,
                    'payment_method' => $transaction->payment_method,
                ], $cashier);

                return ['session' => $fresh, 'transaction' => $transaction];
            });
        } catch (UniqueConstraintViolationException $e) {
            if ($idempotencyKey !== null) {
                $existing = $this->findIdempotentReplay($cashier, $idempotencyKey, self::IDEMPOTENCY_ACTION_EXTEND, $session);

                if ($existing) {
                    return $this->paymentResponse($existing);
                }
            }

            throw $e;
        }

        if (isset($result['replay'])) {
            return $this->paymentResponse($result['replay']);
        }

        Realtime::roomState($result['session']->room, 'session.extended');

        return $this->paymentResponse($result['transaction']);
    }

    /**
     * End a session. Prepaid sessions end without a new transaction or refund;
     * legacy sessions without transactions are billed on elapsed time. Always
     * allowed regardless of license state.
     *
     * @return array{session:array,transaction?:array,receipt?:array}
     */
    public function end(User $cashier, KaraokeSession $session, array $data, ?string $idempotencyKey = null): array
    {
        $idempotencyKey = $this->normalizeIdempotencyKey($idempotencyKey);
        $resolvedWaitressCalls = [];

        try {
            $result = DB::transaction(function () use ($session, $cashier, $data, $idempotencyKey, &$resolvedWaitressCalls) {
                $fresh = KaraokeSession::query()->lockForUpdate()->find($session->id);

                if ($idempotencyKey !== null) {
                    $existing = $this->findIdempotentReplay($cashier, $idempotencyKey, self::IDEMPOTENCY_ACTION_END, $session);

                    if ($existing) {
                        return ['replay' => $existing];
                    }
                }

                if (! $fresh || ! $fresh->isActive()) {
                    throw ApiException::operationRejected([], 'Sesi sudah berakhir.');
                }

                $now = now();
                $prepaid = $fresh->isPrepaid();
                $transaction = null;

                if ($prepaid) {
                    if ($this->hasPrepaidEndPaymentFields($data)) {
                        $message = 'Sesi ini sudah dibayar di muka; akhiri tanpa pembayaran.';

                        throw ApiException::operationRejected(['payment_method' => [$message]], $message);
                    }

                    $fresh->update([
                        'status' => KaraokeSession::STATUS_ENDED,
                        'actual_end_at' => $now,
                    ]);
                } else {
                    $method = $data['payment_method'] ?? null;

                    if (! is_string($method) || $method === '') {
                        throw ApiException::validation(['payment_method' => ['Metode pembayaran wajib diisi.']]);
                    }

                    $amount = $this->resolveEndAmount($fresh, $data, $now);

                    $fresh->update([
                        'status' => KaraokeSession::STATUS_ENDED,
                        'actual_end_at' => $now,
                        'total_amount' => $amount,
                    ]);

                    $transaction = $this->createTransaction(
                        $fresh,
                        $cashier,
                        $data,
                        $amount,
                        $now,
                        $idempotencyKey,
                        self::IDEMPOTENCY_ACTION_END,
                    );
                }

                $room = Room::query()->find($fresh->room_id);

                if ($room) {
                    $room->update(['status' => Room::STATUS_AVAILABLE]);
                }

                $playback = $room ? PlaybackState::query()->where('room_id', $room->id)->first() : null;

                if ($playback) {
                    $playback->update([
                        'status' => PlaybackState::STATUS_IDLE,
                        'current_item_id' => null,
                        'position_seconds' => 0,
                        'confirmed_at' => null,
                    ]);
                }

                $this->audit->log('session.ended', [
                    'session_id' => $fresh->id,
                    'room_id' => $fresh->room_id,
                    'amount' => $transaction?->amount,
                    'payment_method' => $transaction?->payment_method,
                    'prepaid' => $prepaid,
                ], $cashier);

                $resolvedWaitressCalls = $this->resolvePendingWaitressCalls($fresh, $now);

                return ['session' => $fresh, 'transaction' => $transaction];
            });
        } catch (UniqueConstraintViolationException $e) {
            if ($idempotencyKey !== null) {
                $existing = $this->findIdempotentReplay($cashier, $idempotencyKey, self::IDEMPOTENCY_ACTION_END, $session);

                if ($existing) {
                    return $this->paymentResponse($existing);
                }
            }

            throw $e;
        }

        if (isset($result['replay'])) {
            return $this->paymentResponse($result['replay']);
        }

        $room = $result['session']->room;

        if ($room) {
            Realtime::roomState($room, 'session.ended');
            Realtime::siteMonitoring($room, 'session.ended');
        }

        foreach ($resolvedWaitressCalls as $waitressCall) {
            Realtime::waitressCall($waitressCall, 'resolved');
        }

        if ($result['transaction'] instanceof Transaction) {
            return $this->paymentResponse($result['transaction']);
        }

        return ['session' => Presented::session($result['session']->fresh(['room', 'cashier', 'transactions']))];
    }

    /**
     * Record a manual payment for a legacy session that was auto-ended
     * (no transaction yet). Prepaid sessions are rejected: already paid upfront.
     *
     * @return array{session:array,transaction:array,receipt:array}
     */
    public function recordPayment(User $cashier, KaraokeSession $session, array $data, ?string $idempotencyKey = null): array
    {
        $idempotencyKey = $this->normalizeIdempotencyKey($idempotencyKey);

        try {
            $result = DB::transaction(function () use ($session, $cashier, $data, $idempotencyKey) {
                $fresh = KaraokeSession::query()->lockForUpdate()->find($session->id);

                if ($idempotencyKey !== null) {
                    $existing = $this->findIdempotentReplay($cashier, $idempotencyKey, self::IDEMPOTENCY_ACTION_PAYMENT, $session);

                    if ($existing) {
                        return ['replay' => $existing];
                    }
                }

                if (! $fresh) {
                    throw ApiException::notFound('Sesi tidak ditemukan.');
                }

                if ($fresh->isActive()) {
                    throw ApiException::operationRejected([], 'Sesi masih aktif. Akhiri sesi terlebih dahulu.');
                }

                if ($fresh->isPrepaid()) {
                    throw ApiException::operationRejected([], 'Sesi prepaid sudah dibayar di muka. Tidak ada tagihan tambahan.');
                }

                if ($fresh->transaction()->exists()) {
                    throw ApiException::operationRejected([], 'Sesi ini sudah memiliki transaksi.');
                }

                $now = now();

                $amount = isset($data['amount']) && $data['amount'] !== null
                    ? (int) $data['amount']
                    : (int) $fresh->total_amount;

                $fresh->update(['total_amount' => $amount]);

                $transaction = $this->createTransaction(
                    $fresh,
                    $cashier,
                    $data,
                    $amount,
                    $now,
                    $idempotencyKey,
                    self::IDEMPOTENCY_ACTION_PAYMENT,
                );

                return ['transaction' => $transaction];
            });
        } catch (UniqueConstraintViolationException $e) {
            if ($idempotencyKey !== null) {
                $existing = $this->findIdempotentReplay($cashier, $idempotencyKey, self::IDEMPOTENCY_ACTION_PAYMENT, $session);

                if ($existing) {
                    return $this->paymentResponse($existing);
                }
            }

            if (Transaction::query()->where('session_id', $session->id)->exists()) {
                throw ApiException::operationRejected([], 'Sesi ini sudah memiliki transaksi.');
            }

            throw $e;
        }

        if (isset($result['replay'])) {
            return $this->paymentResponse($result['replay']);
        }

        return $this->paymentResponse($result['transaction']);
    }

    /**
     * Auto-end active sessions past their scheduled end (scheduler). Prepaid
     * sessions end without any extra charge or transaction; legacy sessions
     * keep their computed total amount and the cashier records payment later
     * via POST /transactions.
     */
    public function expireOverdue(): int
    {
        $sessions = KaraokeSession::query()
            ->where('status', KaraokeSession::STATUS_ACTIVE)
            ->where('scheduled_end_at', '<', now())
            ->get();

        $count = 0;

        foreach ($sessions as $session) {
            if ($this->expireSession($session)) {
                $count++;
            }
        }

        return $count;
    }

    /**
     * Expire overdue active sessions for a single room. Called from device
     * requests so expiry is enforced even when the scheduler is not running.
     */
    public function expireOverdueForRoom(string $roomId): int
    {
        $sessions = KaraokeSession::query()
            ->where('room_id', $roomId)
            ->where('status', KaraokeSession::STATUS_ACTIVE)
            ->where('scheduled_end_at', '<', now())
            ->get();

        $count = 0;

        foreach ($sessions as $session) {
            if ($this->expireSession($session)) {
                $count++;
            }
        }

        return $count;
    }

    private function expireSession(KaraokeSession $session): bool
    {
        $ended = false;
        $room = null;
        $resolvedWaitressCalls = [];

        DB::transaction(function () use ($session, &$ended, &$room, &$resolvedWaitressCalls) {
            $fresh = KaraokeSession::query()->lockForUpdate()->find($session->id);

            if (! $fresh || ! $fresh->isActive() || $fresh->scheduled_end_at->gte(now())) {
                return;
            }

            $endedAt = $fresh->scheduled_end_at->copy();
            $prepaid = $fresh->isPrepaid();
            $amount = null;

            $updates = [
                'status' => KaraokeSession::STATUS_ENDED,
                'actual_end_at' => $endedAt,
            ];

            if (! $prepaid) {
                $amount = $this->resolveEndAmount($fresh, [], $endedAt);
                $updates['total_amount'] = $amount;
            }

            $fresh->update($updates);

            $room = Room::query()->find($fresh->room_id);

            if ($room) {
                $room->update(['status' => Room::STATUS_AVAILABLE]);
            }

            $playback = $room ? PlaybackState::query()->where('room_id', $room->id)->first() : null;

            if ($playback) {
                $playback->update([
                    'status' => PlaybackState::STATUS_IDLE,
                    'current_item_id' => null,
                    'position_seconds' => 0,
                    'confirmed_at' => null,
                ]);
            }

            $this->audit->log('session.auto_ended', [
                'session_id' => $fresh->id,
                'room_id' => $fresh->room_id,
                'amount' => $amount,
                'prepaid' => $prepaid,
            ]);

            $resolvedWaitressCalls = $this->resolvePendingWaitressCalls($fresh, $endedAt);

            $ended = true;
        });

        if (! $ended) {
            return false;
        }

        if ($room) {
            Realtime::roomState($room, 'session.auto_ended');
            Realtime::siteMonitoring($room, 'session.auto_ended');
        }

        foreach ($resolvedWaitressCalls as $waitressCall) {
            Realtime::waitressCall($waitressCall, 'resolved');
        }

        return true;
    }

    /**
     * Resolve pending waitress calls for the room inside the session-end
     * transaction; callers broadcast them after commit.
     *
     * @return list<WaitressCall>
     */
    private function resolvePendingWaitressCalls(KaraokeSession $session, \DateTimeInterface $resolvedAt): array
    {
        $calls = WaitressCall::query()
            ->where('room_id', $session->room_id)
            ->where('status', WaitressCall::STATUS_PENDING)
            ->lockForUpdate()
            ->get();

        foreach ($calls as $call) {
            $call->update([
                'status' => WaitressCall::STATUS_RESOLVED,
                'resolved_at' => $resolvedAt,
                'resolved_by_user_id' => null,
                'resolution' => WaitressCall::RESOLUTION_SESSION_ENDED,
            ]);

            $this->audit->log('waitress.resolved', [
                'waitress_call_id' => $call->id,
                'room_id' => $call->room_id,
                'session_id' => $call->karaoke_session_id,
                'resolution' => WaitressCall::RESOLUTION_SESSION_ENDED,
            ]);
        }

        return $calls->all();
    }

    /**
     * Broadcast 5-minute warnings for active sessions inside the warning window.
     */
    public function sendWarnings(): int
    {
        $sessions = KaraokeSession::query()
            ->where('status', KaraokeSession::STATUS_ACTIVE)
            ->whereNull('warning_sent_at')
            ->where('scheduled_end_at', '>', now())
            ->where('scheduled_end_at', '<=', now()->addMinutes(5))
            ->get();

        $count = 0;

        foreach ($sessions as $session) {
            $remaining = $session->remainingSeconds();
            $minutes = max(1, (int) ceil($remaining / 60));

            $session->update(['warning_sent_at' => now()]);

            event(new \App\Events\SessionWarning(
                $session->room_id,
                $session->id,
                $remaining,
                'Sesi akan berakhir dalam '.$minutes.' menit.',
            ));

            $count++;
        }

        return $count;
    }

    public function prepaidAmount(int $ratePerHour, int $billingMinutes): int
    {
        return (int) round($ratePerHour * $billingMinutes / 60);
    }

    /**
     * Legacy prorata pricing for sessions without transactions.
     */
    public function resolveEndAmount(KaraokeSession $session, array $data, ?\DateTimeInterface $endAt = null): int
    {
        if (isset($data['amount']) && $data['amount'] !== null && $data['amount'] !== '') {
            return max(0, (int) $data['amount']);
        }

        $end = $endAt ? Carbon::instance($endAt) : now();
        $elapsedSeconds = max(0, $end->getTimestamp() - $session->started_at->getTimestamp());
        $elapsedMinutes = max(1, (int) ceil($elapsedSeconds / 60));

        return (int) round($session->rate_per_hour * $elapsedMinutes / 60);
    }

    public function nextReceiptNumber(?\DateTimeInterface $at = null): string
    {
        $date = $at ? Carbon::instance($at) : now();
        $prefix = 'INV-'.$date->format('Ymd').'-';

        if (DB::connection()->getDriverName() === 'pgsql') {
            // Transaction-scoped advisory lock per day; callers insert the transaction in the same transaction.
            DB::select(
                "SELECT pg_advisory_xact_lock(hashtext('transactions.receipt_number'), hashtext(?))",
                [$prefix],
            );
        }

        $sequence = Transaction::query()->where('receipt_number', 'like', $prefix.'%')->count() + 1;

        do {
            $candidate = $prefix.str_pad((string) $sequence, 4, '0', STR_PAD_LEFT);
            $exists = Transaction::query()->where('receipt_number', $candidate)->exists();
            $sequence++;
        } while ($exists);

        return $candidate;
    }

    /**
     * @return array{session:array,transaction:array,receipt:array}
     */
    private function createTransaction(
        KaraokeSession $session,
        User $cashier,
        array $data,
        int $amount,
        \DateTimeInterface $paidAt,
        ?string $idempotencyKey,
        ?string $action,
        ?int $billingMinutes = null,
        ?\DateTimeInterface $periodStart = null,
        ?\DateTimeInterface $periodEnd = null,
    ): Transaction {
        $method = (string) ($data['payment_method'] ?? '');
        $cashReceived = null;
        $change = 0;

        if ($method === Transaction::METHOD_CASH) {
            if (! isset($data['cash_received']) || $data['cash_received'] === null || $data['cash_received'] === '') {
                throw ApiException::validation(['cash_received' => ['Uang diterima wajib diisi untuk pembayaran tunai.']]);
            }

            $cashReceived = (int) $data['cash_received'];

            if ($cashReceived < $amount) {
                throw ApiException::operationRejected(
                    ['cash_received' => ['Uang diterima kurang dari jumlah tagihan.']],
                    'Uang diterima kurang dari jumlah tagihan.'
                );
            }

            $change = $cashReceived - $amount;
        }

        $paidAt = Carbon::instance($paidAt);

        $transaction = Transaction::create([
            'session_id' => $session->id,
            'room_id' => $session->room_id,
            'cashier_id' => $cashier->id,
            'amount' => $amount,
            'payment_method' => $method,
            'receipt_number' => $this->nextReceiptNumber($paidAt),
            'paid_at' => $paidAt,
            'cash_received' => $cashReceived,
            'change_amount' => $change,
            'note' => $data['note'] ?? null,
            'idempotency_key' => $idempotencyKey,
            'idempotency_action' => $action,
            'billing_minutes' => $billingMinutes,
            'period_start_at' => $periodStart,
            'period_end_at' => $periodEnd,
        ]);

        $this->audit->log('transaction.created', [
            'transaction_id' => $transaction->id,
            'session_id' => $session->id,
            'receipt_number' => $transaction->receipt_number,
            'amount' => $amount,
            'payment_method' => $method,
            'billing_minutes' => $billingMinutes,
        ], $cashier);

        return $transaction;
    }

    private function findIdempotentReplay(
        User $cashier,
        string $idempotencyKey,
        string $action,
        ?KaraokeSession $session = null,
        ?string $roomId = null,
    ): ?Transaction {
        $existing = Transaction::query()
            ->where('cashier_id', $cashier->id)
            ->where('idempotency_key', $idempotencyKey)
            ->first();

        if (! $existing) {
            return null;
        }

        $existingAction = $existing->idempotency_action;
        $actionMatches = $existingAction === null
            ? in_array($action, [self::IDEMPOTENCY_ACTION_END, self::IDEMPOTENCY_ACTION_PAYMENT], true)
            : (string) $existingAction === $action;

        if (! $actionMatches) {
            throw ApiException::operationRejected(
                ['idempotency_key' => ['Kunci idempotensi sudah dipakai untuk operasi lain.']],
                'Kunci idempotensi sudah dipakai untuk operasi lain.'
            );
        }

        if ($session !== null && (string) $existing->session_id !== (string) $session->id) {
            throw ApiException::operationRejected(
                ['idempotency_key' => ['Kunci idempotensi sudah dipakai untuk sesi lain.']],
                'Kunci idempotensi sudah dipakai untuk sesi lain.'
            );
        }

        if ($roomId !== null) {
            $existingRoomId = KaraokeSession::query()->whereKey($existing->session_id)->value('room_id');

            if ((string) $existingRoomId !== (string) $roomId) {
                throw ApiException::operationRejected(
                    ['idempotency_key' => ['Kunci idempotensi sudah dipakai untuk sesi lain.']],
                    'Kunci idempotensi sudah dipakai untuk sesi lain.'
                );
            }
        }

        return $existing;
    }

    private function hasPrepaidEndPaymentFields(array $data): bool
    {
        $method = $data['payment_method'] ?? null;
        if (is_string($method) && trim($method) !== '') {
            return true;
        }

        foreach (['amount', 'cash_received'] as $field) {
            $value = $data[$field] ?? null;
            if ($value !== null && $value !== '') {
                return true;
            }
        }

        return false;
    }

    private function normalizeIdempotencyKey(?string $key): ?string
    {
        if (! is_string($key)) {
            return null;
        }

        $key = trim($key);

        return $key === '' ? null : $key;
    }

    /**
     * @return array{session:array,transaction:array,receipt:array}
     */
    private function paymentResponse(Transaction $transaction): array
    {
        $transaction->loadMissing(['room', 'cashier', 'session.room', 'session.cashier']);
        $session = $transaction->session;

        if (! $session) {
            throw ApiException::notFound('Sesi tidak ditemukan.');
        }

        return [
            'session' => Presented::session($session),
            'transaction' => Presented::transaction($transaction),
            'receipt' => Presented::receipt($transaction),
        ];
    }
}
