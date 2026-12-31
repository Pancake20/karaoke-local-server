<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\CashierShift;
use App\Models\Transaction;
use App\Models\User;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;

class CashierShiftService
{
    public function __construct(protected AuditLogger $audit) {}

    public function open(User $owner, array $data): CashierShift
    {
        $cashier = User::query()->find($data['user_id']);

        if (! $cashier) {
            throw ApiException::validation(['user_id' => ['Kasir tidak ditemukan.']]);
        }

        if (! $cashier->isCashier()) {
            throw ApiException::validation(['user_id' => ['Shift hanya dapat dibuka untuk akun ber-role kasir.']]);
        }

        if (! $cashier->is_active) {
            throw ApiException::operationRejected(
                ['user_id' => ['Akun kasir sedang nonaktif.']],
                'Akun kasir sedang nonaktif.'
            );
        }

        $label = trim((string) ($data['label'] ?? ''));
        if ($label === '') {
            $label = $cashier->name;
        }
        $openingCash = (int) $data['opening_cash'];
        $openingNote = trim((string) ($data['opening_note'] ?? '')) ?: null;

        try {
            $shift = DB::transaction(function () use ($owner, $cashier, $label, $openingCash, $openingNote) {
                User::query()->whereKey($cashier->id)->lockForUpdate()->first();

                $alreadyOpen = CashierShift::query()
                    ->where('user_id', $cashier->id)
                    ->where('status', CashierShift::STATUS_OPEN)
                    ->exists();

                if ($alreadyOpen) {
                    throw ApiException::conflict(
                        'Kasir ini sudah memiliki shift aktif.',
                        ['user_id' => ['Kasir ini sudah memiliki shift aktif.']]
                    );
                }

                $shift = CashierShift::create([
                    'user_id' => $cashier->id,
                    'label' => $label,
                    'opening_cash' => $openingCash,
                    'opening_note' => $openingNote,
                    'status' => CashierShift::STATUS_OPEN,
                    'opened_by_user_id' => $owner->id,
                    'opened_at' => now(),
                ]);

                $this->audit->log('shift.opened', [
                    'shift_id' => $shift->id,
                    'cashier_id' => $cashier->id,
                    'cashier_name' => $cashier->name,
                    'label' => $shift->label,
                    'opening_cash' => $shift->opening_cash,
                ], $owner);

                return $shift;
            });
        } catch (QueryException $e) {
            if ($this->isUniqueConstraintViolation($e)) {
                throw ApiException::conflict(
                    'Kasir ini sudah memiliki shift aktif.',
                    ['user_id' => ['Kasir ini sudah memiliki shift aktif.']]
                );
            }

            throw $e;
        }

        return $shift->fresh(['cashier', 'openedBy', 'closedBy']);
    }

    public function close(User $owner, CashierShift $shift, array $data): CashierShift
    {
        $actualCash = (int) $data['actual_cash'];
        $closingNote = trim((string) ($data['closing_note'] ?? '')) ?: null;

        $closed = DB::transaction(function () use ($owner, $shift, $actualCash, $closingNote) {
            $locked = CashierShift::query()
                ->whereKey($shift->id)
                ->lockForUpdate()
                ->firstOrFail();

            if (! $locked->isOpen()) {
                throw ApiException::conflict('Shift ini sudah ditutup sebelumnya.');
            }

            $totals = $this->aggregateTransactions($locked->id);
            $expectedCash = (int) $locked->opening_cash + $totals['cash'];
            $difference = $actualCash - $expectedCash;

            if ($difference !== 0 && $closingNote === null) {
                throw ApiException::validation(
                    ['closing_note' => ['Catatan closing wajib diisi karena terdapat selisih uang fisik.']],
                    'Catatan closing wajib diisi jika terdapat selisih.'
                );
            }

            $locked->update([
                'status' => CashierShift::STATUS_CLOSED,
                'closed_by_user_id' => $owner->id,
                'closed_at' => now(),
                'expected_cash' => $expectedCash,
                'actual_cash' => $actualCash,
                'cash_difference' => $difference,
                'closing_note' => $closingNote,
            ]);

            $cashier = User::query()->find($locked->user_id);
            $cashier?->tokens()->delete();

            $this->audit->log('shift.closed', [
                'shift_id' => $locked->id,
                'cashier_id' => $locked->user_id,
                'cashier_name' => $cashier?->name,
                'label' => $locked->label,
                'opening_cash' => (int) $locked->opening_cash,
                'cash_sales_total' => $totals['cash'],
                'expected_cash' => $expectedCash,
                'actual_cash' => $actualCash,
                'cash_difference' => $difference,
                'has_discrepancy' => $difference !== 0,
                'non_cash_total' => $totals['qris_static'] + $totals['transfer'] + $totals['edc'],
                'transaction_count' => $totals['count'],
                'closing_note' => $closingNote,
            ], $owner);

            return $locked;
        });

        return $closed->fresh(['cashier', 'openedBy', 'closedBy']);
    }

    public function summarize(CashierShift $shift): array
    {
        $shift->loadMissing(['cashier', 'openedBy', 'closedBy']);

        $totals = $this->aggregateTransactions($shift->id);
        $cashSales = $totals['cash'];
        $expectedCash = $shift->isClosed() && $shift->expected_cash !== null
            ? (int) $shift->expected_cash
            : (int) $shift->opening_cash + $cashSales;
        $nonCashTotal = $totals['qris_static'] + $totals['transfer'] + $totals['edc'];

        return [
            'id' => $shift->id,
            'user_id' => $shift->user_id,
            'label' => $shift->label,
            'status' => $shift->status,
            'opening_note' => $shift->opening_note,
            'closing_note' => $shift->closing_note,
            'opened_at' => $shift->opened_at?->toIso8601String(),
            'closed_at' => $shift->closed_at?->toIso8601String(),
            'cashier' => $this->presentUserBrief($shift->cashier),
            'opened_by' => $this->presentUserBrief($shift->openedBy),
            'closed_by' => $this->presentUserBrief($shift->closedBy),
            'cash_drawer' => [
                'opening_cash' => (int) $shift->opening_cash,
                'cash_sales_total' => $cashSales,
                'expected_cash' => $expectedCash,
                'actual_cash' => $shift->isClosed() ? $shift->actual_cash : null,
                'cash_difference' => $shift->isClosed() ? $shift->cash_difference : null,
                'has_discrepancy' => $shift->hasDiscrepancy(),
            ],
            'non_cash' => [
                'qris_static' => $totals['qris_static'],
                'transfer' => $totals['transfer'],
                'edc' => $totals['edc'],
                'total' => $nonCashTotal,
            ],
            'transaction_count' => $totals['count'],
            'total_sales' => $cashSales + $nonCashTotal,
        ];
    }

    /**
     * @return array{cash: int, qris_static: int, transfer: int, edc: int, count: int}
     */
    private function aggregateTransactions(string $shiftId): array
    {
        $rows = Transaction::query()
            ->selectRaw('payment_method, COALESCE(SUM(amount), 0) as total_amount, COUNT(*) as total_count')
            ->where('cashier_shift_id', $shiftId)
            ->groupBy('payment_method')
            ->get();

        $result = [
            Transaction::METHOD_CASH => 0,
            Transaction::METHOD_QRIS_STATIC => 0,
            Transaction::METHOD_TRANSFER => 0,
            Transaction::METHOD_EDC => 0,
            'count' => 0,
        ];

        foreach ($rows as $row) {
            $method = (string) $row->payment_method;
            if (array_key_exists($method, $result) && $method !== 'count') {
                $result[$method] = (int) $row->total_amount;
            }
            $result['count'] += (int) $row->total_count;
        }

        return $result;
    }

    private function presentUserBrief(?User $user): ?array
    {
        if (! $user) {
            return null;
        }

        return [
            'id' => $user->id,
            'name' => $user->name,
            'email' => $user->email,
            'role' => $user->role,
        ];
    }

    private function isUniqueConstraintViolation(QueryException $e): bool
    {
        $sqlState = $e->errorInfo[0] ?? null;
        $driverCode = $e->errorInfo[1] ?? null;

        return $sqlState === '23505'
            || $sqlState === '23000'
            || $driverCode === 19;
    }
}
